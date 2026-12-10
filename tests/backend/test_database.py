"""Kiểm thử cho tầng lưu trữ SQLite (Module 1: Backend/database.py)."""
import sqlite3
from pathlib import Path
import tempfile
import time
from Backend.database import DEFAULT_PREFERENCES, Database


def test_user_creation_and_duplicate_rejection():
    with tempfile.TemporaryDirectory() as tmp:
        db = Database(Path(tmp) / "app.db")
        user = db.create_user("  BaoNV ", "hashed_pw_1", "Nguyễn Văn Bảo")
        assert user["id"] == 1
        assert user["username"] == "baonv"
        assert user["display_name"] == "Nguyễn Văn Bảo"
        assert "password_hash" not in user

        # Kiểm tra user_preferences mặc định được tạo tự động
        prefs = db.get_preferences(user["id"])
        for key, value in DEFAULT_PREFERENCES.items():
            assert prefs[key] == value

        # Kiểm tra tìm user phục vụ đăng nhập và đọc công khai
        auth_row = db.get_user_by_username("BAONV")
        assert auth_row is not None and auth_row["password_hash"] == "hashed_pw_1"
        public_row = db.get_user_by_id(user["id"])
        assert public_row is not None and "password_hash" not in public_row

        # Chặn trùng username (kể cả khác hoa/thường)
        try:
            db.create_user("baonv", "hashed_pw_2")
            raise AssertionError("Phải báo lỗi khi trùng username.")
        except ValueError:
            pass


def test_auth_session_lifecycle_and_expiration():
    with tempfile.TemporaryDirectory() as tmp:
        db = Database(Path(tmp) / "app.db")
        user = db.create_user("alice", "hash_a")
        session = db.create_session("tok_hash_1", user["id"], ttl_seconds=60)
        assert session["user_id"] == user["id"]

        # Phiên còn hạn phải trả về đúng user
        found = db.get_session_user("tok_hash_1", now=session["created_at"] + 10)
        assert found is not None and found["username"] == "alice"

        # Phiên hết hạn phải trả None và tự động xóa khỏi DB
        expired = db.get_session_user("tok_hash_1", now=session["expires_at"] + 1)
        assert expired is None
        assert db.delete_session("tok_hash_1") is False

        # Tạo phiên mới và xóa thủ công khi đăng xuất
        db.create_session("tok_hash_2", user["id"], ttl_seconds=60)
        assert db.delete_session("tok_hash_2") is True
        assert db.get_session_user("tok_hash_2") is None


def test_preferences_update_and_validation():
    with tempfile.TemporaryDirectory() as tmp:
        db = Database(Path(tmp) / "app.db")
        user = db.create_user("bob", "hash_b")

        updated = db.update_preferences(user["id"], handedness="left", scroll_gain=2400.0)
        assert updated["handedness"] == "left"
        assert updated["scroll_gain"] == 2400.0
        assert updated["pinch_on"] == DEFAULT_PREFERENCES["pinch_on"]

        try:
            db.update_preferences(user["id"], unknown_field=123)
            raise AssertionError("Phải chặn khóa cấu hình không hợp lệ.")
        except ValueError:
            pass


def test_document_notes_upsert_and_listing():
    with tempfile.TemporaryDirectory() as tmp:
        db = Database(Path(tmp) / "app.db")
        user = db.create_user("chi", "hash_c")

        pages_v1 = {"1": [{"color": "#ff0000", "width": 3, "points": [[10, 20], [30, 40]]}]}
        saved_v1 = db.save_document_notes(
            user["id"], "doc-hash-1", pages_v1, document_name="Bai_giang_1.pdf", last_page=2
        )
        assert saved_v1["pages"] == pages_v1
        assert saved_v1["last_page"] == 2

        time.sleep(0.01)
        pages_v2 = {"1": pages_v1["1"], "3": [{"color": "#00ff00", "width": 2, "points": [[5, 5]]}]}
        saved_v2 = db.save_document_notes(
            user["id"], "doc-hash-1", pages_v2, document_name="Bai_giang_1.pdf", last_page=3
        )
        assert saved_v2["pages"] == pages_v2
        assert saved_v2["last_page"] == 3

        db.save_document_notes(user["id"], "doc-hash-2", {"1": []}, document_name="De_BTL.pdf", last_page=1)
        docs = db.list_user_documents(user["id"])
        assert [d["document_id"] for d in docs] == ["doc-hash-2", "doc-hash-1"]


def test_legacy_migration_summaries_and_study_dao():
    with tempfile.TemporaryDirectory() as tmp:
        db_path = Path(tmp) / "legacy.db"
        # Tạo DB schema cũ trước khi mở Database() để kiểm tra migrate tự động.
        conn = sqlite3.connect(db_path)
        conn.executescript(
            """
            CREATE TABLE users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                display_name TEXT NOT NULL,
                created_at REAL NOT NULL
            );
            CREATE TABLE user_preferences (
                user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                handedness TEXT NOT NULL DEFAULT 'auto',
                scroll_gain REAL NOT NULL DEFAULT 3000.0,
                scroll_deadzone REAL NOT NULL DEFAULT 0.0012,
                swipe_min_dx REAL NOT NULL DEFAULT 0.90,
                pinch_on REAL NOT NULL DEFAULT 0.28,
                updated_at REAL NOT NULL
            );
            INSERT INTO users (id, username, password_hash, display_name, created_at)
            VALUES (1, 'legacy', 'hash', 'Legacy User', 100.0);
            INSERT INTO user_preferences (user_id, handedness, scroll_gain, scroll_deadzone, swipe_min_dx, pinch_on, updated_at)
            VALUES (1, 'left', 2500.0, 0.0015, 0.85, 0.25, 101.0);
            """
        )
        conn.commit()
        conn.close()

        db = Database(db_path)
        prefs = db.get_preferences(1)
        assert prefs["handedness"] == "left"
        assert prefs["preset"] == "balanced"
        assert prefs["sound_enabled"] is True
        assert prefs["theme"] == "dark"
        assert prefs["summary_dock"] == "right"
        assert prefs["calibration_profile"] is None

        # Tóm tắt AI theo tài liệu + xóa cascade khi xóa tài liệu khỏi kho
        db.upsert_user_document(1, "doc-s1", "Lecture.pdf", "user_1/doc-s1.pdf", 1234, page_count=5, last_page=2)
        db.upsert_document_summary(1, "doc-s1", 2, ["Ý 1", "Ý 2"], summary="• Ý 1\n• Ý 2", provider="local", latency_ms=4.5)
        sums = db.get_document_summaries(1, "doc-s1")
        assert "2" in sums and sums["2"]["bullets"] == ["Ý 1", "Ý 2"]
        db.delete_user_document(1, "doc-s1")
        assert db.get_document_summaries(1, "doc-s1") == {}

        # Phiên thực nghiệm & sự kiện
        session = db.create_study_session("P01", "gesture_calibrated", user_id=1, notes="test run")
        added = db.add_study_events(session["id"], [
            {"event_type": "gesture", "task_name": "T2_swipe", "latency_ms": 22.5, "fps": 29.5},
            {"event_type": "observed_error", "task_name": "T3_highlight", "detail": "nhận nhầm"},
        ])
        assert added == 2
        done = db.finish_study_session(
            session["id"],
            completed_tasks=5,
            total_tasks=6,
            sus_score=85.0,
            sus_answers=[5, 2, 5, 1, 5, 2, 5, 1, 4, 2],
            active_duration_sec=42.5,
        )
        assert done["completed_tasks"] == 5 and done["sus_score"] == 85.0
        assert done["sus_answers"] == [5, 2, 5, 1, 5, 2, 5, 1, 4, 2]
        assert done["active_duration_sec"] == 42.5
        assert len(db.list_study_events(session["id"])) == 2
        assert db.delete_study_session(session["id"]) is True


def main():
    tests = [
        test_user_creation_and_duplicate_rejection,
        test_auth_session_lifecycle_and_expiration,
        test_preferences_update_and_validation,
        test_document_notes_upsert_and_listing,
        test_legacy_migration_summaries_and_study_dao,
    ]
    for test_fn in tests:
        test_fn()
        print(f"PASS: {test_fn.__name__}")
    print(f"OK: {len(tests)}/{len(tests)} database tests passed.")


if __name__ == "__main__":
    main()
