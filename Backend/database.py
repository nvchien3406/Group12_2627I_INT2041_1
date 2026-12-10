from contextlib import contextmanager
from pathlib import Path
import sqlite3
import threading
import time
import json

DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "data" / "gesture_app.db"

DEFAULT_PREFERENCES = {
    "handedness": "right",
    "scroll_gain": 3000.0,
    "scroll_deadzone": 0.0012,
    "swipe_min_dx": 0.90,
    "pinch_on": 0.28,
    "preset": "balanced",
    "sound_enabled": True,
    "theme": "dark",
    "summary_dock": "right",
    "calibration_profile": None,
}

_PREFERENCE_COLUMNS = tuple(DEFAULT_PREFERENCES.keys())

_USER_PREFERENCES_MIGRATIONS = (
    ("preset", "TEXT NOT NULL DEFAULT 'balanced'"),
    ("sound_enabled", "INTEGER NOT NULL DEFAULT 1"),
    ("theme", "TEXT NOT NULL DEFAULT 'dark'"),
    ("summary_dock", "TEXT NOT NULL DEFAULT 'right'"),
    ("calibration_json", "TEXT NOT NULL DEFAULT ''"),
)

_STUDY_SESSION_MIGRATIONS = (
    ("sus_answers_json", "TEXT NOT NULL DEFAULT ''"),
    ("active_duration_sec", "REAL"),
    ("fatigue_score", "INTEGER"),
    ("consent_confirmed", "INTEGER NOT NULL DEFAULT 1"),
)


class Database:
    """Quản lý kết nối SQLite và các thao tác CRUD/DAO cho toàn bộ Backend."""

    def __init__(self, db_path: Path | str | None = None):
        self.db_path = Path(db_path) if db_path is not None else DEFAULT_DB_PATH
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        # Dùng RLock để đồng bộ nhiều thread FastAPI/worker khi ghi SQLite.
        self._lock = threading.RLock()
        self.init_db()

    @contextmanager
    def _connect(self):
        with self._lock:
            conn = sqlite3.connect(self.db_path, timeout=10.0, check_same_thread=False)
            conn.row_factory = sqlite3.Row
            try:
                conn.execute("PRAGMA foreign_keys = ON")
                yield conn
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            finally:
                conn.close()

    def init_db(self) -> None:
        """Khởi tạo các bảng cốt lõi, bảng mở rộng và tự động migrate schema cũ."""
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username TEXT NOT NULL UNIQUE,
                    password_hash TEXT NOT NULL,
                    display_name TEXT NOT NULL,
                    created_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS auth_sessions (
                    token_hash TEXT PRIMARY KEY,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    created_at REAL NOT NULL,
                    expires_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS user_preferences (
                    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                    handedness TEXT NOT NULL DEFAULT 'right',
                    scroll_gain REAL NOT NULL DEFAULT 3000.0,
                    scroll_deadzone REAL NOT NULL DEFAULT 0.0012,
                    swipe_min_dx REAL NOT NULL DEFAULT 0.90,
                    pinch_on REAL NOT NULL DEFAULT 0.28,
                    preset TEXT NOT NULL DEFAULT 'balanced',
                    sound_enabled INTEGER NOT NULL DEFAULT 1,
                    theme TEXT NOT NULL DEFAULT 'dark',
                    summary_dock TEXT NOT NULL DEFAULT 'right',
                    calibration_json TEXT NOT NULL DEFAULT '',
                    updated_at REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS document_notes (
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    document_id TEXT NOT NULL,
                    document_name TEXT NOT NULL DEFAULT '',
                    last_page INTEGER NOT NULL DEFAULT 1,
                    pages_json TEXT NOT NULL DEFAULT '{}',
                    updated_at REAL NOT NULL,
                    PRIMARY KEY (user_id, document_id)
                );

                CREATE TABLE IF NOT EXISTS user_documents (
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    document_id TEXT NOT NULL,
                    document_name TEXT NOT NULL,
                    file_path TEXT NOT NULL,
                    file_size INTEGER NOT NULL,
                    page_count INTEGER NOT NULL DEFAULT 0,
                    last_page INTEGER NOT NULL DEFAULT 1,
                    uploaded_at REAL NOT NULL,
                    last_opened_at REAL NOT NULL,
                    PRIMARY KEY (user_id, document_id)
                );

                CREATE TABLE IF NOT EXISTS document_summaries (
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    document_id TEXT NOT NULL,
                    page INTEGER NOT NULL,
                    bullets_json TEXT NOT NULL,
                    summary_text TEXT NOT NULL,
                    provider TEXT NOT NULL DEFAULT 'local',
                    latency_ms REAL NOT NULL DEFAULT 0,
                    updated_at REAL NOT NULL,
                    PRIMARY KEY (user_id, document_id, page)
                );

                CREATE TABLE IF NOT EXISTS study_sessions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    participant_id TEXT NOT NULL,
                    condition TEXT NOT NULL DEFAULT 'gesture_calibrated',
                    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                    started_at REAL NOT NULL,
                    ended_at REAL,
                    completed_tasks INTEGER NOT NULL DEFAULT 0,
                    total_tasks INTEGER NOT NULL DEFAULT 0,
                    sus_score REAL,
                    sus_answers_json TEXT NOT NULL DEFAULT '',
                    active_duration_sec REAL,
                    fatigue_score INTEGER,
                    consent_confirmed INTEGER NOT NULL DEFAULT 1,
                    notes TEXT NOT NULL DEFAULT ''
                );

                CREATE TABLE IF NOT EXISTS study_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id INTEGER NOT NULL REFERENCES study_sessions(id) ON DELETE CASCADE,
                    ts REAL NOT NULL,
                    elapsed_ms REAL NOT NULL DEFAULT 0,
                    event_type TEXT NOT NULL,
                    task_name TEXT NOT NULL DEFAULT '',
                    latency_ms REAL,
                    fps REAL,
                    processing_ms REAL,
                    gain_multiplier REAL,
                    detail TEXT NOT NULL DEFAULT ''
                );

                CREATE INDEX IF NOT EXISTS idx_study_events_session
                ON study_events(session_id, id);
                """
            )
            existing_cols = {
                row["name"]
                for row in conn.execute("PRAGMA table_info(user_preferences)").fetchall()
            }
            for col_name, col_def in _USER_PREFERENCES_MIGRATIONS:
                if col_name not in existing_cols:
                    conn.execute(f"ALTER TABLE user_preferences ADD COLUMN {col_name} {col_def}")
            study_cols = {
                row["name"]
                for row in conn.execute("PRAGMA table_info(study_sessions)").fetchall()
            }
            for col_name, col_def in _STUDY_SESSION_MIGRATIONS:
                if col_name not in study_cols:
                    conn.execute(f"ALTER TABLE study_sessions ADD COLUMN {col_name} {col_def}")

    def create_user(self, username: str, password_hash: str, display_name: str | None = None) -> dict:
        """Tạo tài khoản mới kèm cấu hình cử chỉ mặc định trong cùng một transaction."""
        clean_username = username.strip().lower()
        if not clean_username:
            raise ValueError("Tên đăng nhập không được để trống.")
        if not password_hash:
            raise ValueError("Mật khẩu băm không được để trống.")
        clean_display = (display_name or "").strip() or clean_username
        now = time.time()

        try:
            with self._connect() as conn:
                cur = conn.execute(
                    """
                    INSERT INTO users (username, password_hash, display_name, created_at)
                    VALUES (?, ?, ?, ?)
                    """,
                    (clean_username, password_hash, clean_display, now),
                )
                user_id = cur.lastrowid
                conn.execute(
                    """
                    INSERT INTO user_preferences (
                        user_id, handedness, scroll_gain, scroll_deadzone,
                        swipe_min_dx, pinch_on, preset, sound_enabled,
                        theme, summary_dock, calibration_json, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        user_id,
                        DEFAULT_PREFERENCES["handedness"],
                        DEFAULT_PREFERENCES["scroll_gain"],
                        DEFAULT_PREFERENCES["scroll_deadzone"],
                        DEFAULT_PREFERENCES["swipe_min_dx"],
                        DEFAULT_PREFERENCES["pinch_on"],
                        DEFAULT_PREFERENCES["preset"],
                        int(DEFAULT_PREFERENCES["sound_enabled"]),
                        DEFAULT_PREFERENCES["theme"],
                        DEFAULT_PREFERENCES["summary_dock"],
                        "",
                        now,
                    ),
                )
        except sqlite3.IntegrityError as exc:
            raise ValueError("Tên đăng nhập đã tồn tại.") from exc

        return {
            "id": user_id,
            "username": clean_username,
            "display_name": clean_display,
            "created_at": now,
        }

    def get_user_by_username(self, username: str) -> dict | None:
        """Tìm tài khoản theo username (kèm password_hash để xác thực đăng nhập)."""
        clean_username = username.strip().lower()
        if not clean_username:
            return None
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT id, username, password_hash, display_name, created_at
                FROM users
                WHERE username = ?
                """,
                (clean_username,),
            ).fetchone()
        return dict(row) if row is not None else None

    def get_user_by_id(self, user_id: int) -> dict | None:
        """Lấy thông tin công khai của tài khoản theo user_id (không kèm password_hash)."""
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT id, username, display_name, created_at
                FROM users
                WHERE id = ?
                """,
                (user_id,),
            ).fetchone()
        return dict(row) if row is not None else None

    def create_session(self, token_hash: str, user_id: int, ttl_seconds: float = 7 * 86400) -> dict:
        """Lưu phiên đăng nhập mới vào bảng auth_sessions."""
        if not token_hash:
            raise ValueError("token_hash không được để trống.")
        now = time.time()
        expires_at = now + float(ttl_seconds)
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at)
                VALUES (?, ?, ?, ?)
                """,
                (token_hash, user_id, now, expires_at),
            )
        return {
            "token_hash": token_hash,
            "user_id": user_id,
            "created_at": now,
            "expires_at": expires_at,
        }

    def get_session_user(self, token_hash: str, now: float | None = None) -> dict | None:
        """Tìm user từ token_hash; tự động xóa phiên nếu đã hết hạn."""
        if not token_hash:
            return None
        current_time = time.time() if now is None else float(now)
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT u.id, u.username, u.display_name, u.created_at, s.expires_at
                FROM auth_sessions s
                JOIN users u ON u.id = s.user_id
                WHERE s.token_hash = ?
                """,
                (token_hash,),
            ).fetchone()
            if row is None:
                return None
            if row["expires_at"] <= current_time:
                conn.execute("DELETE FROM auth_sessions WHERE token_hash = ?", (token_hash,))
                return None
            return {
                "id": row["id"],
                "username": row["username"],
                "display_name": row["display_name"],
                "created_at": row["created_at"],
            }

    def delete_session(self, token_hash: str) -> bool:
        """Xóa phiên đăng nhập khi người dùng đăng xuất."""
        if not token_hash:
            return False
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM auth_sessions WHERE token_hash = ?", (token_hash,))
            return cur.rowcount > 0

    @staticmethod
    def _decode_preferences_row(row: sqlite3.Row) -> dict:
        cal_raw = row["calibration_json"] or ""
        calibration_profile = None
        if cal_raw:
            try:
                parsed = json.loads(cal_raw)
                if isinstance(parsed, dict):
                    calibration_profile = parsed
            except (TypeError, ValueError):
                calibration_profile = None
        return {
            "user_id": row["user_id"],
            "handedness": row["handedness"],
            "scroll_gain": row["scroll_gain"],
            "scroll_deadzone": row["scroll_deadzone"],
            "swipe_min_dx": row["swipe_min_dx"],
            "pinch_on": row["pinch_on"],
            "preset": row["preset"] or DEFAULT_PREFERENCES["preset"],
            "sound_enabled": bool(row["sound_enabled"]),
            "theme": row["theme"] or DEFAULT_PREFERENCES["theme"],
            "summary_dock": row["summary_dock"] or DEFAULT_PREFERENCES["summary_dock"],
            "calibration_profile": calibration_profile,
            "updated_at": row["updated_at"],
        }

    def get_preferences(self, user_id: int) -> dict:
        """Đọc cấu hình cá nhân hóa của user_id; trả bản mặc định nếu chưa có dòng riêng."""
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT user_id, handedness, scroll_gain, scroll_deadzone,
                       swipe_min_dx, pinch_on, preset, sound_enabled,
                       theme, summary_dock, calibration_json, updated_at
                FROM user_preferences
                WHERE user_id = ?
                """,
                (user_id,),
            ).fetchone()
        if row is None:
            return {"user_id": user_id, **DEFAULT_PREFERENCES, "updated_at": None}
        return self._decode_preferences_row(row)

    def update_preferences(self, user_id: int, **updates) -> dict:
        """Cập nhật một hoặc nhiều tham số cấu hình cử chỉ/giao diện cho user_id."""
        unknown = [key for key in updates if key not in _PREFERENCE_COLUMNS]
        if unknown:
            raise ValueError(f"Tham số cấu hình không hợp lệ: {', '.join(unknown)}")
        if not updates:
            return self.get_preferences(user_id)

        now = time.time()
        current = self.get_preferences(user_id)
        merged = {col: updates.get(col, current[col]) for col in _PREFERENCE_COLUMNS}
        cal_profile = merged["calibration_profile"]
        cal_json = json.dumps(cal_profile, ensure_ascii=False) if isinstance(cal_profile, dict) else ""

        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO user_preferences (
                    user_id, handedness, scroll_gain, scroll_deadzone,
                    swipe_min_dx, pinch_on, preset, sound_enabled,
                    theme, summary_dock, calibration_json, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    handedness = excluded.handedness,
                    scroll_gain = excluded.scroll_gain,
                    scroll_deadzone = excluded.scroll_deadzone,
                    swipe_min_dx = excluded.swipe_min_dx,
                    pinch_on = excluded.pinch_on,
                    preset = excluded.preset,
                    sound_enabled = excluded.sound_enabled,
                    theme = excluded.theme,
                    summary_dock = excluded.summary_dock,
                    calibration_json = excluded.calibration_json,
                    updated_at = excluded.updated_at
                """,
                (
                    user_id,
                    merged["handedness"],
                    merged["scroll_gain"],
                    merged["scroll_deadzone"],
                    merged["swipe_min_dx"],
                    merged["pinch_on"],
                    merged["preset"],
                    int(bool(merged["sound_enabled"])),
                    merged["theme"],
                    merged["summary_dock"],
                    cal_json,
                    now,
                ),
            )
        return self.get_preferences(user_id)

    def save_document_notes(
        self,
        user_id: int,
        document_id: str,
        pages: dict,
        document_name: str = "",
        last_page: int = 1,
    ) -> dict:
        """Lưu mới hoặc cập nhật ghi chú PDF (upsert theo cặp user_id + document_id)."""
        clean_doc_id = document_id.strip()
        if not clean_doc_id:
            raise ValueError("document_id không được để trống.")
        if not isinstance(pages, dict):
            raise ValueError("pages phải là một đối tượng JSON/dict.")
        clean_page = max(1, int(last_page))
        pages_json = json.dumps(pages, ensure_ascii=False)
        now = time.time()

        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO document_notes (
                    user_id, document_id, document_name, last_page, pages_json, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id, document_id) DO UPDATE SET
                    document_name = excluded.document_name,
                    last_page = excluded.last_page,
                    pages_json = excluded.pages_json,
                    updated_at = excluded.updated_at
                """,
                (user_id, clean_doc_id, document_name.strip(), clean_page, pages_json, now),
            )
        return self.get_document_notes(user_id, clean_doc_id)

    def get_document_notes(self, user_id: int, document_id: str) -> dict | None:
        """Đọc ghi chú PDF đã lưu của một tài liệu theo user_id và document_id."""
        clean_doc_id = document_id.strip()
        if not clean_doc_id:
            return None
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT user_id, document_id, document_name, last_page, pages_json, updated_at
                FROM document_notes
                WHERE user_id = ? AND document_id = ?
                """,
                (user_id, clean_doc_id),
            ).fetchone()
        if row is None:
            return None
        return {
            "user_id": row["user_id"],
            "document_id": row["document_id"],
            "document_name": row["document_name"],
            "last_page": row["last_page"],
            "pages": json.loads(row["pages_json"]),
            "updated_at": row["updated_at"],
        }

    def list_user_documents(self, user_id: int) -> list[dict]:
        """Liệt kê các tài liệu đã lưu ghi chú của tài khoản (mới nhất lên đầu)."""
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT document_id, document_name, last_page, updated_at
                FROM document_notes
                WHERE user_id = ?
                ORDER BY updated_at DESC
                """,
                (user_id,),
            ).fetchall()
        return [dict(row) for row in rows]

    def delete_document_notes(self, user_id: int, document_id: str) -> bool:
        """Xóa toàn bộ ghi chú của một tài liệu theo user_id và document_id."""
        clean_doc_id = document_id.strip()
        if not clean_doc_id:
            return False
        with self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM document_notes WHERE user_id = ? AND document_id = ?",
                (user_id, clean_doc_id),
            )
            return cur.rowcount > 0

    def upsert_user_document(
        self,
        user_id: int,
        document_id: str,
        document_name: str,
        file_path: str,
        file_size: int,
        page_count: int = 0,
        last_page: int = 1,
    ) -> dict:
        """Lưu mới hoặc cập nhật tệp PDF trong kho tài liệu của người dùng."""
        clean_doc_id = document_id.strip()
        if not clean_doc_id:
            raise ValueError("document_id không được để trống.")
        clean_name = (document_name or "").strip() or "document.pdf"
        clean_path = file_path.strip()
        if not clean_path:
            raise ValueError("file_path không được để trống.")
        clean_size = max(1, int(file_size))
        clean_pages = max(0, int(page_count))
        clean_last_page = max(1, int(last_page))
        now = time.time()

        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO user_documents (
                    user_id, document_id, document_name, file_path,
                    file_size, page_count, last_page, uploaded_at, last_opened_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id, document_id) DO UPDATE SET
                    document_name = excluded.document_name,
                    file_path = excluded.file_path,
                    file_size = excluded.file_size,
                    page_count = CASE
                        WHEN excluded.page_count > 0 THEN excluded.page_count
                        ELSE user_documents.page_count
                    END,
                    last_page = CASE
                        WHEN excluded.last_page > 1 THEN excluded.last_page
                        ELSE user_documents.last_page
                    END,
                    last_opened_at = excluded.last_opened_at
                """,
                (
                    user_id,
                    clean_doc_id,
                    clean_name,
                    clean_path,
                    clean_size,
                    clean_pages,
                    clean_last_page,
                    now,
                    now,
                ),
            )
        return self.get_user_document(user_id, clean_doc_id)

    def get_user_document(self, user_id: int, document_id: str) -> dict | None:
        """Đọc thông tin tệp PDF đã lưu trong kho của user_id."""
        clean_doc_id = document_id.strip()
        if not clean_doc_id:
            return None
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT user_id, document_id, document_name, file_path,
                       file_size, page_count, last_page, uploaded_at, last_opened_at
                FROM user_documents
                WHERE user_id = ? AND document_id = ?
                """,
                (user_id, clean_doc_id),
            ).fetchone()
        return dict(row) if row is not None else None

    def update_document_progress(
        self,
        user_id: int,
        document_id: str,
        last_page: int,
        page_count: int | None = None,
    ) -> dict | None:
        """Cập nhật trang đang đọc dở và thời gian mở gần nhất cho tệp trong kho."""
        clean_doc_id = document_id.strip()
        if not clean_doc_id:
            return None
        clean_page = max(1, int(last_page))
        now = time.time()
        with self._connect() as conn:
            if page_count is not None and int(page_count) > 0:
                cur = conn.execute(
                    """
                    UPDATE user_documents
                    SET last_page = ?, page_count = ?, last_opened_at = ?
                    WHERE user_id = ? AND document_id = ?
                    """,
                    (clean_page, int(page_count), now, user_id, clean_doc_id),
                )
            else:
                cur = conn.execute(
                    """
                    UPDATE user_documents
                    SET last_page = ?, last_opened_at = ?
                    WHERE user_id = ? AND document_id = ?
                    """,
                    (clean_page, now, user_id, clean_doc_id),
                )
            if cur.rowcount == 0:
                return None
        return self.get_user_document(user_id, clean_doc_id)

    def delete_user_document(self, user_id: int, document_id: str) -> dict | None:
        """Xóa tệp khỏi user_documents đồng thời xóa ghi chú document_notes đi kèm."""
        clean_doc_id = document_id.strip()
        if not clean_doc_id:
            return None
        with self._connect() as conn:
            doc_row = conn.execute(
                "SELECT file_path FROM user_documents WHERE user_id = ? AND document_id = ?",
                (user_id, clean_doc_id),
            ).fetchone()
            doc_cur = conn.execute(
                "DELETE FROM user_documents WHERE user_id = ? AND document_id = ?",
                (user_id, clean_doc_id),
            )
            notes_cur = conn.execute(
                "DELETE FROM document_notes WHERE user_id = ? AND document_id = ?",
                (user_id, clean_doc_id),
            )
            summaries_cur = conn.execute(
                "DELETE FROM document_summaries WHERE user_id = ? AND document_id = ?",
                (user_id, clean_doc_id),
            )
            if doc_cur.rowcount == 0 and notes_cur.rowcount == 0 and summaries_cur.rowcount == 0:
                return None
        return {
            "document_id": clean_doc_id,
            "file_path": doc_row["file_path"] if doc_row is not None else None,
            "deleted_file_record": doc_cur.rowcount > 0,
            "deleted_notes": notes_cur.rowcount > 0,
            "deleted_summaries": summaries_cur.rowcount > 0,
        }

    def list_user_library(self, user_id: int) -> list[dict]:
        """Hợp nhất kho tệp PDF đã tải lên và các bản ghi chú theo tài khoản."""
        with self._connect() as conn:
            doc_rows = conn.execute(
                """
                SELECT document_id, document_name, file_size, page_count,
                       last_page, uploaded_at, last_opened_at
                FROM user_documents
                WHERE user_id = ?
                """,
                (user_id,),
            ).fetchall()
            note_rows = conn.execute(
                """
                SELECT document_id, document_name, last_page, pages_json, updated_at
                FROM document_notes
                WHERE user_id = ?
                """,
                (user_id,),
            ).fetchall()

        docs_map = {row["document_id"]: dict(row) for row in doc_rows}
        notes_map = {row["document_id"]: dict(row) for row in note_rows}

        library: list[dict] = []
        for doc_id in set(docs_map) | set(notes_map):
            doc = docs_map.get(doc_id)
            note = notes_map.get(doc_id)
            has_notes = bool(note and note["pages_json"] not in ("", "{}"))
            if doc is not None:
                use_note_page = note is not None and note["updated_at"] > doc["last_opened_at"]
                library.append(
                    {
                        "document_id": doc_id,
                        "document_name": doc["document_name"] or (note["document_name"] if note else ""),
                        "file_size": doc["file_size"],
                        "page_count": doc["page_count"],
                        "last_page": note["last_page"] if use_note_page else doc["last_page"],
                        "has_file": True,
                        "has_notes": has_notes,
                        "uploaded_at": doc["uploaded_at"],
                        "updated_at": max(doc["last_opened_at"], note["updated_at"] if note else 0.0),
                    }
                )
            elif note is not None:
                library.append(
                    {
                        "document_id": doc_id,
                        "document_name": note["document_name"],
                        "file_size": 0,
                        "page_count": 0,
                        "last_page": note["last_page"],
                        "has_file": False,
                        "has_notes": has_notes,
                        "uploaded_at": None,
                        "updated_at": note["updated_at"],
                    }
                )

        library.sort(key=lambda item: item["updated_at"], reverse=True)
        return library

    # --- Tóm tắt AI theo tài khoản & tài liệu ---

    def get_document_summaries(self, user_id: int, document_id: str) -> dict[str, dict]:
        """Đọc tất cả bản tóm tắt theo từng trang của một tài liệu thuộc user_id."""
        clean_doc_id = document_id.strip()
        if not clean_doc_id:
            return {}
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT page, bullets_json, summary_text, provider, latency_ms, updated_at
                FROM document_summaries
                WHERE user_id = ? AND document_id = ?
                ORDER BY page ASC
                """,
                (user_id, clean_doc_id),
            ).fetchall()
        pages: dict[str, dict] = {}
        for row in rows:
            try:
                bullets = json.loads(row["bullets_json"])
            except (TypeError, ValueError):
                bullets = []
            pages[str(row["page"])] = {
                "page": row["page"],
                "bullets": bullets,
                "summary": row["summary_text"],
                "provider": row["provider"],
                "latencyMs": row["latency_ms"],
                "updatedAt": int(round(row["updated_at"] * 1000)),
            }
        return pages

    def upsert_document_summary(
        self,
        user_id: int,
        document_id: str,
        page: int,
        bullets: list[str],
        summary: str = "",
        provider: str = "local",
        latency_ms: float = 0.0,
    ) -> dict:
        """Lưu mới hoặc cập nhật bản tóm tắt AI cho một trang tài liệu."""
        clean_doc_id = document_id.strip()
        if not clean_doc_id:
            raise ValueError("document_id không được để trống.")
        clean_page = max(1, int(page))
        now = time.time()
        bullets_json = json.dumps(bullets, ensure_ascii=False)
        clean_summary = summary.strip() or "\n".join(f"• {b}" for b in bullets)
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO document_summaries (
                    user_id, document_id, page, bullets_json, summary_text,
                    provider, latency_ms, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id, document_id, page) DO UPDATE SET
                    bullets_json = excluded.bullets_json,
                    summary_text = excluded.summary_text,
                    provider = excluded.provider,
                    latency_ms = excluded.latency_ms,
                    updated_at = excluded.updated_at
                """,
                (
                    user_id,
                    clean_doc_id,
                    clean_page,
                    bullets_json,
                    clean_summary,
                    provider,
                    float(latency_ms),
                    now,
                ),
            )
        return {
            "page": clean_page,
            "bullets": bullets,
            "summary": clean_summary,
            "provider": provider,
            "latencyMs": float(latency_ms),
            "updatedAt": int(round(now * 1000)),
        }

    def delete_document_summary_page(self, user_id: int, document_id: str, page: int) -> bool:
        """Xóa bản tóm tắt của một trang cụ thể."""
        clean_doc_id = document_id.strip()
        if not clean_doc_id:
            return False
        with self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM document_summaries WHERE user_id = ? AND document_id = ? AND page = ?",
                (user_id, clean_doc_id, int(page)),
            )
            return cur.rowcount > 0

    def delete_document_summaries(self, user_id: int, document_id: str) -> int:
        """Xóa toàn bộ bản tóm tắt của một tài liệu thuộc user_id."""
        clean_doc_id = document_id.strip()
        if not clean_doc_id:
            return 0
        with self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM document_summaries WHERE user_id = ? AND document_id = ?",
                (user_id, clean_doc_id),
            )
            return cur.rowcount

    # --- Nhật ký phiên thực nghiệm & đánh giá người dùng (Usability Study) ---

    def create_study_session(
        self,
        participant_id: str,
        condition: str = "gesture_calibrated",
        user_id: int | None = None,
        notes: str = "",
        consent_confirmed: bool = True,
    ) -> dict:
        """Tạo phiên ghi thực nghiệm mới."""
        clean_pid = participant_id.strip()
        if not clean_pid:
            raise ValueError("participant_id không được để trống.")
        now = time.time()
        with self._connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO study_sessions (
                    participant_id, condition, user_id, started_at, consent_confirmed, notes
                ) VALUES (?, ?, ?, ?, ?, ?)
                """,
                (clean_pid, condition, user_id, now, 1 if consent_confirmed else 0, notes.strip()),
            )
            study_id = cur.lastrowid
        return self.get_study_session(study_id)

    @staticmethod
    def _decode_study_session_row(row: sqlite3.Row) -> dict:
        sus_raw = row["sus_answers_json"] or ""
        sus_answers = None
        if sus_raw:
            try:
                parsed = json.loads(sus_raw)
                if isinstance(parsed, list):
                    sus_answers = parsed
            except (TypeError, ValueError):
                sus_answers = None
        return {
            "id": row["id"],
            "participant_id": row["participant_id"],
            "condition": row["condition"],
            "user_id": row["user_id"],
            "started_at": row["started_at"],
            "ended_at": row["ended_at"],
            "completed_tasks": row["completed_tasks"],
            "total_tasks": row["total_tasks"],
            "sus_score": row["sus_score"],
            "sus_answers": sus_answers,
            "active_duration_sec": row["active_duration_sec"],
            "fatigue_score": row["fatigue_score"],
            "consent_confirmed": bool(row["consent_confirmed"]),
            "notes": row["notes"],
        }

    def get_study_session(self, study_id: int) -> dict | None:
        """Đọc thông tin một phiên thực nghiệm."""
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT id, participant_id, condition, user_id, started_at,
                       ended_at, completed_tasks, total_tasks, sus_score,
                       sus_answers_json, active_duration_sec, fatigue_score,
                       consent_confirmed, notes
                FROM study_sessions
                WHERE id = ?
                """,
                (int(study_id),),
            ).fetchone()
        return self._decode_study_session_row(row) if row is not None else None

    def list_study_sessions(self, limit: int = 100) -> list[dict]:
        """Liệt kê các phiên thực nghiệm mới nhất lên đầu."""
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, participant_id, condition, user_id, started_at,
                       ended_at, completed_tasks, total_tasks, sus_score,
                       sus_answers_json, active_duration_sec, fatigue_score,
                       consent_confirmed, notes
                FROM study_sessions
                ORDER BY started_at DESC, id DESC
                LIMIT ?
                """,
                (max(1, int(limit)),),
            ).fetchall()
        return [self._decode_study_session_row(row) for row in rows]

    def add_study_events(self, study_id: int, events: list[dict]) -> int:
        """Ghi theo lô các sự kiện tương tác/độ trễ cho một phiên thực nghiệm."""
        if not events:
            return 0
        now = time.time()
        rows_to_insert = [
            (
                int(study_id),
                float(ev.get("ts") or now),
                float(ev.get("elapsed_ms") or 0.0),
                str(ev["event_type"]),
                str(ev.get("task_name") or ""),
                float(ev["latency_ms"]) if ev.get("latency_ms") is not None else None,
                float(ev["fps"]) if ev.get("fps") is not None else None,
                float(ev["processing_ms"]) if ev.get("processing_ms") is not None else None,
                float(ev["gain_multiplier"]) if ev.get("gain_multiplier") is not None else None,
                str(ev.get("detail") or ""),
            )
            for ev in events
        ]
        with self._connect() as conn:
            conn.executemany(
                """
                INSERT INTO study_events (
                    session_id, ts, elapsed_ms, event_type, task_name,
                    latency_ms, fps, processing_ms, gain_multiplier, detail
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                rows_to_insert,
            )
        return len(rows_to_insert)

    def list_study_events(self, study_id: int) -> list[dict]:
        """Đọc toàn bộ sự kiện theo thứ tự thời gian của một phiên thực nghiệm."""
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, session_id, ts, elapsed_ms, event_type, task_name,
                       latency_ms, fps, processing_ms, gain_multiplier, detail
                FROM study_events
                WHERE session_id = ?
                ORDER BY id ASC
                """,
                (int(study_id),),
            ).fetchall()
        return [dict(row) for row in rows]

    def finish_study_session(
        self,
        study_id: int,
        completed_tasks: int | None = None,
        total_tasks: int | None = None,
        sus_score: float | None = None,
        sus_answers: list[int] | None = None,
        active_duration_sec: float | None = None,
        fatigue_score: int | None = None,
        notes: str | None = None,
    ) -> dict | None:
        """Chốt thời điểm kết thúc và chỉ số hoàn thành/SUS/mỏi tay của phiên thực nghiệm."""
        current = self.get_study_session(study_id)
        if current is None:
            return None
        now = time.time()
        final_completed = (
            max(0, int(completed_tasks))
            if completed_tasks is not None
            else current["completed_tasks"]
        )
        final_total = (
            max(0, int(total_tasks))
            if total_tasks is not None
            else current["total_tasks"]
        )
        final_sus = float(sus_score) if sus_score is not None else current["sus_score"]
        final_answers = sus_answers if sus_answers is not None else current["sus_answers"]
        final_answers_json = json.dumps(final_answers) if isinstance(final_answers, list) else ""
        final_active_sec = (
            float(active_duration_sec)
            if active_duration_sec is not None
            else current["active_duration_sec"]
        )
        final_fatigue = int(fatigue_score) if fatigue_score is not None else current["fatigue_score"]
        final_notes = notes.strip() if notes is not None else current["notes"]
        with self._connect() as conn:
            conn.execute(
                """
                UPDATE study_sessions
                SET ended_at = COALESCE(ended_at, ?),
                    completed_tasks = ?,
                    total_tasks = ?,
                    sus_score = ?,
                    sus_answers_json = ?,
                    active_duration_sec = ?,
                    fatigue_score = ?,
                    notes = ?
                WHERE id = ?
                """,
                (
                    now,
                    final_completed,
                    final_total,
                    final_sus,
                    final_answers_json,
                    final_active_sec,
                    final_fatigue,
                    final_notes,
                    int(study_id),
                ),
            )
        return self.get_study_session(study_id)

    def delete_study_session(self, study_id: int) -> bool:
        """Xóa một phiên thực nghiệm (tự động xóa các study_events đi kèm)."""
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM study_sessions WHERE id = ?", (int(study_id),))
            return cur.rowcount > 0
