from fastapi.testclient import TestClient
from Backend.main import create_app
from Backend.voice import VoiceService, parse_vn_number, parse_voice_command
from tests.backend.helpers import make_service


def test_parse_vietnamese_numbers_and_all_voice_actions():
    assert parse_vn_number("12") == 12
    assert parse_vn_number("mười hai") == 12
    assert parse_vn_number("hai mươi lăm") == 25
    assert parse_vn_number("hai mốt") == 21
    assert parse_vn_number("một trăm linh năm") == 105

    # Normal lecture speech OR old/missing wake-word prefixes are rejected safely
    for ignored_text in (
        "Các bạn đọc kỹ và ghi chú lại phần xóa dòng này",
        "Slide trang tiếp",
        "trang tiếp",
        "lái trang tiếp",
        "phân tích hệ thống trang 12",
    ):
        ignored = parse_voice_command(ignored_text, require_wake_word=True)
        assert not ignored["matched"] and ignored["reason"] == "missing_wake_word", (ignored_text, ignored)

    cases = [
        ("Hệ thống đọc", "mode_read"),
        ("Này hệ thống highlight", "mode_highlight"),
        ("Hệ thống khóa tay", "lock"),
        ("Hệ thống mở khóa", "unlock"),
        ("Hệ thống bút vàng", "tool_highlight"),
        ("Hệ thống chọn bút", "tool_pen"),
        ("Hệ thống tẩy nét", "tool_eraser"),
        ("Hệ thống hoàn tác", "undo"),
        ("Hệ thống hủy nét", "undo"),
        ("Hệ thống tải pdf", "export_pdf"),
        ("Hê thống trang tiếp", "next_page"),
        ("Hệ thống trang trước", "prev_page"),
        ("Hệ thống phóng to", "zoom_in"),
        ("Hệ thống thu nhỏ", "zoom_out"),
        ("Hệ thống trình chiếu", "presentation_on"),
        ("Hệ thống thoát trình chiếu", "presentation_off"),
        ("Hệ thống hiệu chỉnh", "calibrate"),
    ]
    for phrase, expected_action in cases:
        res = parse_voice_command(phrase, require_wake_word=True, locked=False)
        assert res["matched"] is True and res["action"] == expected_action, (phrase, res)

    goto_digit = parse_voice_command("Hệ thống chuyển tới trang 12")
    assert goto_digit["matched"] and goto_digit["action"] == "goto_page" and goto_digit["page"] == 12

    goto_word = parse_voice_command("Hệ thống trang hai mươi tư")
    assert goto_word["matched"] and goto_word["action"] == "goto_page" and goto_word["page"] == 24

    sticky = parse_voice_command("Hệ thống ghi chú: Phần này đọc kỹ để thi")
    assert sticky["matched"] and sticky["action"] == "sticky_note"
    assert sticky["text"] == "Phần này đọc kỹ để thi"

    # Safe non-collision inside sticky note body
    sticky_safe = parse_voice_command("Hệ thống ghi chú nhớ đọc lại chương 2")
    assert sticky_safe["matched"] and sticky_safe["action"] == "sticky_note"
    assert sticky_safe["text"] == "nhớ đọc lại chương 2"

    # Inline self-correction ("à nhầm", "nói lại") + standalone retry/cancel
    c_goto = parse_voice_command("Hệ thống trang 5 à nhầm nói lại trang 12")
    assert c_goto["matched"] and c_goto["action"] == "goto_page" and c_goto["page"] == 12 and c_goto.get("corrected") is True

    c_note = parse_voice_command("Hệ thống ghi chú chương 3 à nhầm ghi chú chương 4")
    assert c_note["matched"] and c_note["action"] == "sticky_note" and c_note["text"] == "chương 4" and c_note.get("corrected") is True

    c_rewake = parse_voice_command("Trang 5 nói lại hệ thống trang 12")
    assert c_rewake["matched"] and c_rewake["action"] == "goto_page" and c_rewake["page"] == 12 and c_rewake.get("corrected") is True

    assert parse_voice_command("nói lại")["action"] == "voice_retry"
    assert parse_voice_command("Hệ thống trang 5 nói lại từ đầu")["action"] == "voice_retry"
    assert parse_voice_command("hủy lệnh")["action"] == "voice_cancel"
    assert parse_voice_command("Hệ thống hủy")["action"] == "voice_cancel"
    assert parse_voice_command("Hệ thống trang 5 thôi không cần")["action"] == "voice_cancel"

    # Group 1, 2 & 3 commands + non-collision guards
    assert parse_voice_command("Hệ thống ghi chú tiếp")["action"] == "next_annotated_page"
    assert parse_voice_command("Hệ thống trang có ghi chú")["action"] == "next_annotated_page"
    assert parse_voice_command("Hệ thống tìm tiếp")["action"] == "find_next"
    assert parse_voice_command("Hệ thống kết quả trước")["action"] == "find_prev"
    find_cmd = parse_voice_command("Hệ thống tìm định lý Bayes")
    assert find_cmd["matched"] and find_cmd["action"] == "find_text" and find_cmd["query"] == "định lý Bayes"
    find_tricky = parse_voice_command("Hệ thống tìm trang thái đọc")
    assert find_tricky["matched"] and find_tricky["action"] == "find_text" and find_tricky["query"] == "trang thái đọc"
    assert parse_voice_command("Hệ thống trang đầu")["action"] == "first_page"
    assert parse_voice_command("Hệ thống trang cuối")["action"] == "last_page"
    assert parse_voice_command("Hệ thống vừa trang")["action"] == "view_page"
    assert parse_voice_command("Hệ thống vừa rộng")["action"] == "view_width"
    assert parse_voice_command("Hệ thống mặc định")["action"] == "view_reset"
    assert parse_voice_command("Hệ thống xóa trang này")["action"] == "clear_page_notes"
    clear_4 = parse_voice_command("Hệ thống xóa hết ghi chú trang 4")
    assert clear_4["action"] == "clear_page_notes" and clear_4["page"] == 4
    dn_idx = parse_voice_command("Hệ thống xóa ghi chú số 2")
    assert dn_idx["action"] == "delete_note" and dn_idx["target"] == "index" and dn_idx["note_index"] == 2 and "page" not in dn_idx
    dn_idx_p = parse_voice_command("Hệ thống xóa ghi chú số 1 trang 4")
    assert dn_idx_p["action"] == "delete_note" and dn_idx_p["target"] == "index" and dn_idx_p["note_index"] == 1 and dn_idx_p["page"] == 4
    dn_vn = parse_voice_command("Hệ thống xóa ghi chú hai trang mười hai")
    assert dn_vn["action"] == "delete_note" and dn_vn["target"] == "index" and dn_vn["note_index"] == 2 and dn_vn["page"] == 12
    dn_ord = parse_voice_command("Hệ thống xóa ghi chú thứ nhất trang 2")
    assert dn_ord["action"] == "delete_note" and dn_ord["target"] == "index" and dn_ord["note_index"] == 1 and dn_ord["page"] == 2
    assert parse_voice_command("Hệ thống xóa ghi chú cuối") == {
        **parse_voice_command("Hệ thống xóa ghi chú cuối"),
        "action": "delete_note",
        "target": "last",
    }
    dn_last_p = parse_voice_command("Hệ thống xóa ghi chú mới nhất trang 3")
    assert dn_last_p["action"] == "delete_note" and dn_last_p["target"] == "last" and dn_last_p["page"] == 3
    dn_first = parse_voice_command("Hệ thống xóa ghi chú đầu")
    assert dn_first["action"] == "delete_note" and dn_first["target"] == "first"
    dn_kw = parse_voice_command("Hệ thống xóa ghi chú đạo hàm")
    assert dn_kw["action"] == "delete_note" and dn_kw["target"] == "keyword" and dn_kw["keyword"] == "đạo hàm"
    dn_kw_p = parse_voice_command("Hệ thống xóa ghi chú về ma trận trang 6")
    assert dn_kw_p["action"] == "delete_note" and dn_kw_p["target"] == "keyword" and dn_kw_p["keyword"] == "ma trận" and dn_kw_p["page"] == 6
    dn_kw_num = parse_voice_command("Hệ thống xóa ghi chú ôn tập chương 2")
    assert dn_kw_num["action"] == "delete_note" and dn_kw_num["target"] == "keyword" and dn_kw_num["keyword"] == "ôn tập chương 2"
    dn_prompt = parse_voice_command("Hệ thống xóa ghi chú")
    assert dn_prompt["action"] == "delete_note" and dn_prompt["target"] == "prompt"
    dn_prompt_p = parse_voice_command("Hệ thống xóa ghi chú trang 4")
    assert dn_prompt_p["action"] == "delete_note" and dn_prompt_p["target"] == "prompt" and dn_prompt_p["page"] == 4
    assert parse_voice_command("Hệ thống xóa nét")["action"] == "tool_eraser"
    assert parse_voice_command("Hệ thống xóa tóm tắt trang 5")["action"] == "delete_summary_page"
    assert parse_voice_command("Hệ thống xóa tóm tắt trang 5")["page"] == 5
    assert parse_voice_command("Hệ thống bỏ tóm tắt trang 3")["action"] == "delete_summary_page"
    assert parse_voice_command("Hệ thống bỏ tóm tắt trang 3")["page"] == 3
    del_cur = parse_voice_command("Hệ thống xóa tóm tắt trang này")
    assert del_cur["action"] == "delete_summary_page" and del_cur["page"] is None
    assert parse_voice_command("Hệ thống xóa hết tóm tắt")["action"] == "clear_all_summaries"
    assert parse_voice_command("Hệ thống xem tóm tắt trang 5") == {
        **parse_voice_command("Hệ thống xem tóm tắt trang 5"),
        "action": "select_summary_page",
        "page": 5,
    }
    assert parse_voice_command("Hệ thống mở tóm tắt trang mười hai")["action"] == "select_summary_page"
    assert parse_voice_command("Hệ thống mở tóm tắt trang mười hai")["page"] == 12
    assert parse_voice_command("Hệ thống chọn tóm tắt đầu")["action"] == "select_summary_page"
    assert parse_voice_command("Hệ thống chọn tóm tắt đầu")["page"] == "first"
    assert parse_voice_command("Hệ thống xem tóm tắt cuối")["page"] == "last"
    assert parse_voice_command("Hệ thống đọc tóm tắt trang này")["page"] == "current"
    assert parse_voice_command("Hệ thống xem tất cả tóm tắt")["page"] == "all"
    assert parse_voice_command("Hệ thống tóm tắt tiếp")["action"] == "next_summary"
    assert parse_voice_command("Hệ thống xem tóm tắt trước")["action"] == "prev_summary"
    assert parse_voice_command("Hệ thống tách khung tóm tắt")["action"] == "summary_dock_top"
    assert parse_voice_command("Hệ thống bỏ tóm tắt")["action"] == "close_summary"
    assert parse_voice_command("Hệ thống đóng tóm tắt")["action"] == "close_summary"
    assert parse_voice_command("Hệ thống tắt tóm tắt")["action"] == "close_summary"
    assert parse_voice_command("Hệ thống mở tóm tắt")["action"] == "open_summary"
    assert parse_voice_command("Hệ thống để tóm tắt sang phải")["action"] == "summary_dock_right"
    assert parse_voice_command("Hệ thống tóm tắt bên phải")["action"] == "summary_dock_right"
    assert parse_voice_command("Hệ thống sang bên phải")["action"] == "summary_dock_right"
    assert parse_voice_command("Hệ thống tóm tắt lên trên")["action"] == "summary_dock_top"
    assert parse_voice_command("Hệ thống ghim tóm tắt")["action"] == "pin_summary"
    assert parse_voice_command("Hệ thống tóm tắt trang này")["action"] == "summarize_page"
    sum_4 = parse_voice_command("Hệ thống tóm tắt trang 4")
    assert sum_4["action"] == "summarize_page" and sum_4["page"] == 4
    assert parse_voice_command("Hệ thống sang trang 5")["action"] == "goto_page"
    assert parse_voice_command("Hệ thống sang trang 5")["page"] == 5
    assert parse_voice_command("Hệ thống qua trang 8")["action"] == "goto_page"
    assert parse_voice_command("Hệ thống qua trang 8")["page"] == 8
    assert parse_voice_command("Hệ thống đến trang 12")["action"] == "goto_page"
    assert parse_voice_command("Hệ thống đến trang 12")["page"] == 12
    assert parse_voice_command("Hệ thống qua trang")["action"] == "next_page"
    c_y = parse_voice_command("Hệ thống màu vàng")
    c_g = parse_voice_command("Hệ thống màu xanh")
    c_r = parse_voice_command("Hệ thống màu đỏ")
    assert c_y["action"] == "set_color" and c_y["color"] == "#ffe600"
    assert c_g["action"] == "set_color" and c_g["color"] == "#69f0ae"
    assert c_r["action"] == "set_color" and c_r["color"] == "#ff5252"

    # When locked, only unlock and voice_cancel are permitted
    assert parse_voice_command("Hệ thống trang tiếp", locked=True)["reason"] == "locked"
    assert parse_voice_command("Hệ thống ghi chú test", locked=True)["reason"] == "locked"
    assert parse_voice_command("Hệ thống mở khóa", locked=True)["action"] == "unlock"
    assert parse_voice_command("hủy lệnh", locked=True)["action"] == "voice_cancel"

    # Presentation off regression & full toolbar/view/tool voice coverage
    assert parse_voice_command("Hệ thống thoát khỏi chế độ trình chiếu")["action"] == "presentation_off"
    assert parse_voice_command("Hệ thống bật trình chiếu")["action"] == "presentation_on"
    assert parse_voice_command("Hệ thống màu xanh dương")["color"] == "#38bdf8"
    assert parse_voice_command("Hệ thống màu cam")["color"] == "#fb923c"
    assert parse_voice_command("Hệ thống màu tím")["color"] == "#c084fc"
    assert parse_voice_command("Hệ thống màu hồng")["color"] == "#f472b6"
    assert parse_voice_command("Hệ thống màu đen")["color"] == "#11181c"
    assert parse_voice_command("Hệ thống màu trắng")["color"] == "#ffffff"
    assert parse_voice_command("Hệ thống nét mảnh")["width"] == 1
    assert parse_voice_command("Hệ thống nét vừa")["width"] == 2
    assert parse_voice_command("Hệ thống nét đậm")["width"] == 4
    assert parse_voice_command("Hệ thống nét rất đậm")["width"] == 6
    assert parse_voice_command("Hệ thống highlight vừa")["width"] == 12
    assert parse_voice_command("Hệ thống highlight chuẩn")["width"] == 16
    assert parse_voice_command("Hệ thống highlight lớn")["width"] == 22
    assert parse_voice_command("Hệ thống tăng cỡ nét")["step"] == 1
    assert parse_voice_command("Hệ thống giảm cỡ nét")["step"] == -1
    assert parse_voice_command("Hệ thống lưu thay đổi")["action"] == "save_changes"
    assert parse_voice_command("Hệ thống mở thanh công cụ")["action"] == "dock_open"
    assert parse_voice_command("Hệ thống ẩn thanh công cụ")["action"] == "dock_close"
    assert parse_voice_command("Hệ thống bật camera")["action"] == "camera_start"
    assert parse_voice_command("Hệ thống tắt camera")["action"] == "camera_stop"
    assert parse_voice_command("Hệ thống bật camera nổi")["action"] == "camera_pip_on"
    assert parse_voice_command("Hệ thống tắt camera nổi")["action"] == "camera_pip_off"
    assert parse_voice_command("Hệ thống ẩn bảng bên")["action"] == "inspector_hide"
    assert parse_voice_command("Hệ thống hiện bảng bên")["action"] == "inspector_show"
    assert parse_voice_command("Hệ thống mở cấu hình cử chỉ") == {**parse_voice_command("Hệ thống mở cấu hình cử chỉ"), "action": "inspector_tab", "tab": "prefs"}
    assert parse_voice_command("Hệ thống mở tab camera") == {**parse_voice_command("Hệ thống mở tab camera"), "action": "inspector_tab", "tab": "camera"}
    assert parse_voice_command("Hệ thống chọn tay trái")["handedness"] == "left"
    assert parse_voice_command("Hệ thống chọn tay phải")["handedness"] == "right"
    assert parse_voice_command("Hệ thống tay thuận tự động")["handedness"] == "auto"
    assert parse_voice_command("Hệ thống tắt micro")["action"] == "voice_stop"
    assert parse_voice_command("Hệ thống giọng nói tự động")["provider"] == "auto"
    assert parse_voice_command("Hệ thống giọng nói trình duyệt")["provider"] == "browser"
    assert parse_voice_command("Hệ thống giọng nói trực tuyến")["provider"] == "groq"
    assert parse_voice_command("Hệ thống giọng nói ai")["provider"] == "gemini"
    assert parse_voice_command("Hệ thống tắt từ khóa hệ thống")["enabled"] is False
    assert parse_voice_command("Hệ thống bật từ khóa hệ thống")["enabled"] is True
    assert parse_voice_command("Hệ thống hủy hiệu chỉnh")["action"] == "calibrate_cancel"
    assert parse_voice_command("Hệ thống đặt lại hiệu chỉnh")["action"] == "calibrate_reset"
    assert parse_voice_command("Hệ thống thu phóng 125%")["percent"] == 125
    assert parse_voice_command("Hệ thống đổi file pdf")["action"] == "open_pdf_picker"
    assert parse_voice_command("Hệ thống tài liệu tiếp theo")["action"] == "next_document"
    assert parse_voice_command("Hệ thống tài liệu trước")["action"] == "prev_document"
    assert parse_voice_command("Hệ thống mở trang chủ")["view"] == "overview"
    assert parse_voice_command("Hệ thống mở không gian đọc")["view"] == "workspace"
    assert parse_voice_command("Hệ thống mở kho tài liệu")["view"] == "library"
    assert parse_voice_command("Hệ thống mở chỗ đọc ghi chú")["view"] == "notes"
    assert parse_voice_command("Hệ thống mở hướng dẫn")["view"] == "guide"
    assert parse_voice_command("Hệ thống giao diện sáng")["theme"] == "light"
    assert parse_voice_command("Hệ thống giao diện tối")["theme"] == "dark"
    assert parse_voice_command("Hệ thống đổi giao diện")["theme"] == "toggle"


def test_voice_api_endpoints_config_parse_and_audio(monkeypatch):
    monkeypatch.setattr("Backend.main.load_local_env", lambda _root: None)
    monkeypatch.delenv("DEEPGRAM_API_KEY", raising=False)
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test_dummy")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setenv("VOICE_PROVIDER", "auto")

    seen = []

    async def fake_transcriber(provider, audio_bytes, mime_type):
        seen.append((provider, len(audio_bytes), mime_type))
        return "Hệ thống ghi chú: Ôn kỹ chương 4"

    app = create_app(make_service(), VoiceService(transcriber=fake_transcriber))
    with TestClient(app) as client:
        cfg = client.get("/api/voice/config")
        assert cfg.status_code == 200
        cfg_data = cfg.json()
        assert cfg_data["groq_ready"] is True
        assert cfg_data["gemini_ready"] is False
        assert cfg_data["default_provider"] == "groq"

        parsed = client.post("/api/voice/parse", json={
            "transcript": "Hệ thống trang 7",
            "require_wake_word": True,
            "locked": False,
        })
        assert parsed.status_code == 200 and parsed.json()["action"] == "goto_page" and parsed.json()["page"] == 7

        # Audio upload via mock Groq / Gemini transcriber
        res_auto = client.post(
            "/api/voice/command?provider=auto&require_wake_word=true&locked=false",
            content=b"fake-webm-audio-bytes",
            headers={"Content-Type": "audio/webm"},
        )
        assert res_auto.status_code == 200
        body = res_auto.json()
        assert body["provider"] == "groq" and body["action"] == "sticky_note"
        assert body["text"] == "Ôn kỹ chương 4"
        assert isinstance(body["stt_ms"], float)

        res_gemini = client.post(
            "/api/voice/command?provider=gemini",
            content=b"fake-wav-audio-bytes",
            headers={"Content-Type": "audio/wav"},
        )
        assert res_gemini.status_code == 200 and res_gemini.json()["provider"] == "gemini"
        assert seen[0][0] == "groq" and seen[1][0] == "gemini"

        # Empty audio -> 400
        res_empty = client.post("/api/voice/command?provider=auto", content=b"")
        assert res_empty.status_code == 400

        # Missing keys when real HTTP VoiceService is used -> 503
        monkeypatch.delenv("GROQ_API_KEY", raising=False)
        app_nokey = create_app(make_service(), VoiceService())
        with TestClient(app_nokey) as c2:
            res_missing = c2.post("/api/voice/command?provider=auto", content=b"abc")
            assert res_missing.status_code == 503


def test_voice_summarize_endpoint_local_and_cloud_mock(monkeypatch):
    monkeypatch.setattr("Backend.main.load_local_env", lambda _root: None)
    monkeypatch.delenv("DEEPGRAM_API_KEY", raising=False)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    # 1. Local extractive fallback works seamlessly with zero keys
    app_local = create_app(make_service(), VoiceService())
    with TestClient(app_local) as client:
        res = client.post("/api/voice/summarize", json={
            "text": (
                "Tương tác người máy nghiên cứu cách con người giao tiếp với hệ thống tính toán. "
                "Mô hình bảy giai đoạn của Norman giúp giảm khoảng cách thực thi và khoảng cách đánh giá. "
                "Thiết kế tốt cần cung cấp phản hồi tức thời và nhất quán."
            ),
            "page": 3,
            "provider": "auto",
        })
        assert res.status_code == 200
        body = res.json()
        assert body["provider"] == "local" and body["page"] == 3
        assert len(body["bullets"]) >= 2

        bad = client.post("/api/voice/summarize", json={"text": "   ", "page": 1})
        assert bad.status_code == 400

    # 2. With only GEMINI_API_KEY set, STT auto-defaults to fast "browser" while summarization uses "gemini"
    monkeypatch.setenv("GEMINI_API_KEY", "AIza_mock_key")
    monkeypatch.setenv("VOICE_PROVIDER", "auto")

    async def fake_summarizer(provider, text, page):
        return ["Ý 1: Tổng quan HCI", f"Ý 2: Trang {page} nhấn mạnh phản hồi"]

    app_cloud = create_app(make_service(), VoiceService(summarizer=fake_summarizer))
    with TestClient(app_cloud) as client:
        cfg_gem = client.get("/api/voice/config").json()
        assert cfg_gem["gemini_ready"] is True
        assert cfg_gem["default_provider"] == "browser"
        assert cfg_gem["summarize_provider"] == "gemini"

        res_cloud = client.post("/api/voice/summarize", json={
            "text": "Nội dung học thuật về khả năng quan sát và phản hồi đa phương thức.",
            "page": 5,
            "provider": "gemini",
        })
        assert res_cloud.status_code == 200
        cloud_body = res_cloud.json()
        assert cloud_body["provider"] == "gemini"
        assert cloud_body["bullets"] == ["Ý 1: Tổng quan HCI", "Ý 2: Trang 5 nhấn mạnh phản hồi"]


def test_voice_deepgram_routing_mute_and_phonetics(monkeypatch):
    monkeypatch.setattr("Backend.main.load_local_env", lambda _root: None)
    monkeypatch.setenv("DEEPGRAM_API_KEY", "dg_test_dummy")
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setenv("VOICE_PROVIDER", "auto")

    mute_cmd = parse_voice_command("Hệ thống tắt âm thanh")
    assert mute_cmd["action"] == "set_sound_mute" and mute_cmd["muted"] is True
    unmute_cmd = parse_voice_command("Hệ thống bật âm thanh")
    assert unmute_cmd["action"] == "set_sound_mute" and unmute_cmd["muted"] is False
    dg_cmd = parse_voice_command("Hệ thống giọng nói siêu nhanh")
    assert dg_cmd["action"] == "set_voice_provider" and dg_cmd["provider"] == "deepgram"
    assert parse_voice_command("Hệ thông chình chiếu")["action"] == "presentation_on"
    assert parse_voice_command("Hệ thống hài lai")["action"] == "mode_highlight"

    async def fake_dg_transcriber(provider, audio_bytes, mime_type):
        return "Hệ thống bật trình chiếu"

    app = create_app(make_service(), VoiceService(transcriber=fake_dg_transcriber))
    with TestClient(app) as client:
        cfg = client.get("/api/voice/config").json()
        assert cfg["deepgram_ready"] is True
        assert cfg["default_provider"] == "deepgram"
        res = client.post(
            "/api/voice/command?provider=auto",
            content=b"fake-audio-for-deepgram",
            headers={"Content-Type": "audio/webm"},
        )
        assert res.status_code == 200
        data = res.json()
        assert data["provider"] == "deepgram" and data["action"] == "presentation_on"
