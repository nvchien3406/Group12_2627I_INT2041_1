"""Free cloud Speech-to-Text (Groq Whisper / Gemini Flash) + Vietnamese multimodal command parser."""
from __future__ import annotations

import base64
import os
from pathlib import Path
import re
import time
from typing import Awaitable, Callable
import httpx

MAX_AUDIO_BYTES = 6 * 1024 * 1024

WAKE_WORDS = (
    "này hệ thống",
    "hey hệ thống",
    "ê hệ thống",
    "ơi hệ thống",
    "hệ thống ơi",
    "hệ thống",
    "hê thống",
    "hệ thông",
    "hể thống",
)

CANCEL_EXACT = (
    "hủy lệnh",
    "hủy bỏ",
    "hủy nói",
    "bỏ lệnh",
    "dừng nghe",
    "thôi không cần",
    "thôi bỏ qua",
    "không có gì",
    "hủy",
    "thôi",
)

CANCEL_TRAILING = (
    "hủy lệnh",
    "hủy bỏ",
    "bỏ lệnh",
    "dừng nghe",
    "thôi không cần",
    "thôi bỏ qua",
    "không có gì",
)

RESTART_MARKERS = (
    "nói lại từ đầu",
    "đọc lại từ đầu",
    "làm lại từ đầu",
    "bỏ câu vừa rồi",
    "à nhầm nói lại",
    "nhầm nói lại",
    "sai rồi nói lại",
    "sửa lại lệnh",
    "nói lại đi",
    "nói lại",
    "nhầm rồi",
    "sai rồi",
    "à nhầm",
    "à không",
    "khoan đã",
)

_RESTART_RE = re.compile(
    r"(?<!\w)(?:" + "|".join(re.escape(m) for m in RESTART_MARKERS) + r")(?!\w)",
    flags=re.IGNORECASE,
)

_UNITS = {
    "không": 0,
    "linh": 0,
    "lẻ": 0,
    "một": 1,
    "mốt": 1,
    "hai": 2,
    "ba": 3,
    "bốn": 4,
    "tư": 4,
    "năm": 5,
    "lăm": 5,
    "nhăm": 5,
    "sáu": 6,
    "bảy": 7,
    "bẩy": 7,
    "tám": 8,
    "chín": 9,
}

_NUMBER_WORDS = set(_UNITS.keys()) | {"mười", "mươi", "trăm"}


class VoiceValidationError(ValueError):
    """Dữ liệu âm thanh hoặc tham số không hợp lệ (HTTP 400)."""


class VoiceUnavailableError(RuntimeError):
    """Chưa cấu hình API key hoặc dịch vụ tạm thời không sẵn sàng (HTTP 503)."""


class VoiceProviderError(RuntimeError):
    """Lỗi phản hồi từ Groq/Gemini API (HTTP 502)."""


def load_local_env(root: Path) -> None:
    """Nạp biến môi trường từ file .env nếu có (không ghi đè biến đã đặt sẵn)."""
    env_path = Path(root) / ".env"
    if not env_path.is_file():
        return
    try:
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip()
            if len(val) >= 2 and val[0] == val[-1] and val[0] in ('"', "'"):
                val = val[1:-1]
            if key and val:
                os.environ.setdefault(key, val)
    except OSError:
        pass


def _normalize_text(text: str) -> str:
    lowered = text.lower().strip()
    cleaned = re.sub(r"[.,!?;:\"'`~()\[\]{}\-–—/\\]+", " ", lowered)
    return re.sub(r"\s+", " ", cleaned).strip()


def _parse_vn_tokens(tokens: list[str]) -> int | None:
    if not tokens:
        return None
    total = 0
    current = 0
    has_digit = False
    i = 0
    while i < len(tokens):
        w = tokens[i]
        if w == "trăm":
            digit = current if current in range(1, 10) else 1
            total += digit * 100
            current = 0
            has_digit = True
        elif w == "mười":
            total += 10
            current = 0
            has_digit = True
        elif w == "mươi":
            digit = current if current in range(2, 10) else 1
            total += digit * 10
            current = 0
            has_digit = True
        elif w in ("linh", "lẻ"):
            i += 1
            continue
        elif w in _UNITS:
            val = _UNITS[w]
            # Hỗ trợ dạng nói tắt như "hai mốt" (= 21), "ba tư" (= 34), "hai lăm" (= 25)
            if i + 1 < len(tokens) and tokens[i + 1] in _UNITS and tokens[i + 1] not in ("không", "linh", "lẻ") and 2 <= val <= 9 and total % 100 == 0:
                total += val * 10 + _UNITS[tokens[i + 1]]
                current = 0
                has_digit = True
                i += 2
                continue
            current = val
            has_digit = True
        i += 1
    if not has_digit:
        return None
    result = total + current
    return result if result >= 1 else None


def parse_vn_number(text: str) -> int | None:
    """Chuyển chữ số hoặc số đếm tiếng Việt (1..999) thành int."""
    if not text:
        return None
    digit_match = re.search(r"\b(\d{1,4})\b", text)
    if digit_match:
        num = int(digit_match.group(1))
        return num if num >= 1 else None

    tokens = _normalize_text(text).split()
    best_span: list[str] = []
    cur_span: list[str] = []
    for tok in tokens:
        if tok in _NUMBER_WORDS:
            cur_span.append(tok)
        elif cur_span:
            if len(cur_span) > len(best_span):
                best_span = cur_span
            cur_span = []
    if len(cur_span) > len(best_span):
        best_span = cur_span
    return _parse_vn_tokens(best_span)


def _strip_wake_word(raw_text: str) -> tuple[bool, str]:
    stripped = raw_text.strip()
    lower = stripped.lower()
    for wake in WAKE_WORDS:
        pattern = r"^[\s\"'.,!?;:\-–—]*" + re.escape(wake) + r"(?:$|[\s:,!?;.\-–—]+(.*)$)"
        match = re.match(pattern, lower, flags=re.IGNORECASE | re.DOTALL)
        if match:
            # Find exact position after wake word in original string to preserve casing/diacritics
            orig_match = re.match(
                r"^[\s\"'.,!?;:\-–—]*" + re.escape(wake) + r"[\s:,!?;.\-–—]*(.*)$",
                stripped,
                flags=re.IGNORECASE | re.DOTALL,
            )
            rest = orig_match.group(1).strip() if orig_match else ""
            return True, rest
    return False, stripped


def _contains_phrase(cmd: str, phrases: tuple[str, ...]) -> bool:
    padded = f" {cmd} "
    return any(f" {p} " in padded for p in phrases)


def _find_last_restart_marker(text: str) -> tuple[bool, str]:
    matches = list(_RESTART_RE.finditer(text or ""))
    if not matches:
        return False, text
    tail = (text or "")[matches[-1].end():].strip(" \t\r\n.,!?;:-–—\"'")
    return True, tail


_VN_NUM_WORDS_RE = r"(?:không|một|mốt|hai|ba|tư|bốn|năm|lăm|sáu|bảy|bẩy|tám|chín|mười|mươi|trăm|linh|lẻ)"
_DELETE_NOTE_RE = re.compile(
    r"(?:^|\s)(?:xóa|bỏ|gỡ|hủy)\s+(?:ghi\s+chú|note)(?:\s*[:\-–—.,]?\s*(.*))?$",
    re.IGNORECASE,
)
_DELETE_PAGE_CURRENT_RE = re.compile(
    r"(?:^|\s)(?:(?:ở|tại|trên|của|trong)\s+)?trang\s+(?:này|hiện\s+tại)(?=\s|$)",
    re.IGNORECASE,
)
_DELETE_PAGE_DIGITS_RE = re.compile(
    r"(?:^|\s)(?:(?:ở|tại|trên|của|trong)\s+)?trang\s+(\d{1,4})(?=\s|$)",
    re.IGNORECASE,
)
_DELETE_PAGE_WORDS_RE = re.compile(
    rf"(?:^|\s)(?:(?:ở|tại|trên|của|trong)\s+)?trang\s+((?:{_VN_NUM_WORDS_RE})(?:\s+{_VN_NUM_WORDS_RE})*)(?=\s|$)",
    re.IGNORECASE,
)
_DELETE_INDEX_RE = re.compile(
    rf"^(?:(?:cái|mục)\s+)?(?:số|thứ)\s+(nhất|\d{{1,3}}|(?:{_VN_NUM_WORDS_RE})(?:\s+{_VN_NUM_WORDS_RE})*)(?:\s+(?:giùm|hộ|đi|nhé|nha))?$"
)
_DELETE_NUM_ONLY_RE = re.compile(
    rf"^(\d{{1,3}}|(?:{_VN_NUM_WORDS_RE})(?:\s+{_VN_NUM_WORDS_RE})*)(?:\s+(?:giùm|hộ|đi|nhé|nha))?$"
)
_DELETE_KW_INTRO_RE = re.compile(
    r"^(?:có\s+(?:nội\s+dung|chữ|từ(?:\s+khóa)?|tiêu\s+đề)|chứa(?:\s+chữ|\s+từ)?|nội\s+dung|về|từ\s+khóa|mang\s+tên|tên\s+là|là)\s+",
    re.IGNORECASE,
)


def _parse_delete_note(raw: str, orig_cmd: str, cmd: str) -> dict | None:
    if "tóm tắt" in cmd:
        return None
    m = _DELETE_NOTE_RE.search(orig_cmd.strip())
    if not m:
        return None
    tail_work = (m.group(1) or "").strip()
    page: int | None = None

    if _DELETE_PAGE_CURRENT_RE.search(tail_work):
        tail_work = _DELETE_PAGE_CURRENT_RE.sub(" ", tail_work).strip()
    elif (pm := _DELETE_PAGE_DIGITS_RE.search(tail_work)):
        page = int(pm.group(1))
        tail_work = (tail_work[:pm.start()] + " " + tail_work[pm.end():]).strip()
    elif (pm := _DELETE_PAGE_WORDS_RE.search(tail_work)):
        parsed_p = parse_vn_number(pm.group(1))
        if parsed_p is not None:
            page = parsed_p
            tail_work = (tail_work[:pm.start()] + " " + tail_work[pm.end():]).strip()

    tail_work = re.sub(r"\s+", " ", tail_work).strip()
    tail_norm = _normalize_text(tail_work)
    tail_norm = re.sub(r"^(?:ở|tại|trên|của|trong)\s+", "", tail_norm).strip()

    out: dict = {"matched": True, "action": "delete_note", "transcript": raw, "command_text": cmd}
    if page is not None:
        out["page"] = page

    if not tail_norm or tail_norm in ("này", "hiện tại", "nào"):
        out["target"] = "prompt"
        return out
    if tail_norm in ("cuối", "cuối cùng", "mới nhất", "gần nhất", "vừa tạo", "vừa thêm", "sau cùng", "cái cuối", "cái mới nhất"):
        out["target"] = "last"
        return out
    if tail_norm in ("đầu", "đầu tiên", "cũ nhất", "sớm nhất", "cái đầu", "cái đầu tiên"):
        out["target"] = "first"
        return out

    idx_m = _DELETE_INDEX_RE.match(tail_norm) or _DELETE_NUM_ONLY_RE.match(tail_norm)
    if idx_m:
        raw_num = idx_m.group(1).strip()
        note_idx = 1 if raw_num == "nhất" else parse_vn_number(raw_num)
        if note_idx is not None:
            out["target"] = "index"
            out["note_index"] = note_idx
            return out

    kw = re.sub(r"^(?:ở|tại|trên|của|trong)\s+", "", tail_work, flags=re.IGNORECASE).strip()
    kw = _DELETE_KW_INTRO_RE.sub("", kw).strip()
    kw = re.sub(r"[.,!?;:]+$", "", kw).strip()
    if kw:
        out["target"] = "keyword"
        out["keyword"] = kw[:80]
        return out

    out["target"] = "prompt"
    return out


def _match_voice_command(raw: str, orig_cmd: str, cmd: str, locked: bool) -> dict:
    is_unlock = _contains_phrase(cmd, ("mở khóa", "mở tay", "bật tay", "tiếp tục"))
    if locked:
        if is_unlock:
            return {"matched": True, "action": "unlock", "transcript": raw, "command_text": cmd}
        return {"matched": False, "action": None, "reason": "locked", "transcript": raw, "command_text": cmd}

    # Check navigation / search control commands that could overlap sticky/find prefixes first
    if _contains_phrase(cmd, ("ghi chú tiếp", "xem ghi chú", "trang có ghi chú", "tới trang có ghi chú")):
        return {"matched": True, "action": "next_annotated_page", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("kết quả tiếp", "kết quả sau", "tìm tiếp")):
        return {"matched": True, "action": "find_next", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("kết quả trước", "tìm trước", "tìm lại trước")):
        return {"matched": True, "action": "find_prev", "transcript": raw, "command_text": cmd}

    # 1. Sticky note (Multimodal "Put-That-There"): kiểm tra trước các từ khóa đơn
    note_match = re.match(r"^(?:ghi\s+chú|nhớ|note)(?:\s*[:\-–—.,]?\s+|\s+)(.+)$", orig_cmd.strip(), flags=re.IGNORECASE | re.DOTALL)
    if note_match:
        note_text = note_match.group(1).strip()
        if note_text:
            return {
                "matched": True,
                "action": "sticky_note",
                "text": note_text[:240],
                "transcript": raw,
                "command_text": cmd,
            }

    # 2. Full-text PDF search ("tìm <từ khóa>") checked before mode/color/page rules
    find_match = re.match(r"^(?:tìm\s+kiếm|tìm|tra)(?:\s*[:\-–—.,]?\s+|\s+)(.+)$", orig_cmd.strip(), flags=re.IGNORECASE | re.DOTALL)
    if find_match:
        query_text = re.sub(r"[.?!]+$", "", find_match.group(1)).strip()
        if query_text:
            return {
                "matched": True,
                "action": "find_text",
                "query": query_text[:120],
                "transcript": raw,
                "command_text": cmd,
            }

    # 3..38 Ordered discrete commands (specific phrases before short tokens)
    if _contains_phrase(cmd, ("xóa hết tóm tắt", "xóa tất cả tóm tắt", "xóa toàn bộ tóm tắt", "bỏ hết tóm tắt", "bỏ tất cả tóm tắt")):
        return {"matched": True, "action": "clear_all_summaries", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("xóa tóm tắt", "bỏ tóm tắt", "hủy tóm tắt")):
        if _contains_phrase(cmd, ("trang này", "hiện tại")):
            return {"matched": True, "action": "delete_summary_page", "page": None, "transcript": raw, "command_text": cmd}
        if _contains_phrase(cmd, ("trang",)):
            page = parse_vn_number(cmd)
            if page is not None:
                return {"matched": True, "action": "delete_summary_page", "page": page, "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("tóm tắt sang phải", "tóm tắt bên phải", "tóm tắt bên tay phải", "để tóm tắt sang phải", "chuyển tóm tắt sang phải", "đưa tóm tắt sang phải", "để sang bên phải", "để sang phải", "sang bên phải", "bên tay phải", "khung phải")):
        return {"matched": True, "action": "summary_dock_right", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("tóm tắt lên trên", "tóm tắt ở trên", "để tóm tắt lên trên", "chuyển tóm tắt lên trên", "tóm tắt về giữa", "tóm tắt ở giữa", "về giữa", "tóm tắt xuống dưới", "tóm tắt ở dưới", "tách khung tóm tắt", "khung riêng tóm tắt", "khung tóm tắt riêng", "tách tóm tắt", "mở rộng tóm tắt")):
        return {"matched": True, "action": "summary_dock_top", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("xem tóm tắt tiếp", "tóm tắt tiếp theo", "tóm tắt tiếp", "chuyển tóm tắt tiếp", "mở tóm tắt tiếp", "tóm tắt kế")):
        return {"matched": True, "action": "next_summary", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("xem tóm tắt trước", "tóm tắt trước", "chuyển tóm tắt trước", "mở tóm tắt trước", "lùi tóm tắt")):
        return {"matched": True, "action": "prev_summary", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("xem tất cả tóm tắt", "xem toàn bộ tóm tắt", "hiện tất cả tóm tắt", "mở tất cả tóm tắt", "hiển thị tất cả tóm tắt", "xem hết tóm tắt")):
        return {"matched": True, "action": "select_summary_page", "page": "all", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("xem tóm tắt", "mở tóm tắt", "chọn tóm tắt", "đọc tóm tắt", "hiển thị tóm tắt", "hiện tóm tắt", "bật tóm tắt", "chuyển tóm tắt", "chọn trang tóm tắt", "xem trang tóm tắt", "mở trang tóm tắt")):
        if _contains_phrase(cmd, ("tất cả", "toàn bộ")):
            return {"matched": True, "action": "select_summary_page", "page": "all", "transcript": raw, "command_text": cmd}
        if _contains_phrase(cmd, ("trang này", "hiện tại")):
            return {"matched": True, "action": "select_summary_page", "page": "current", "transcript": raw, "command_text": cmd}
        if _contains_phrase(cmd, ("đầu tiên", "trang đầu", "tóm tắt đầu", "cái đầu")):
            return {"matched": True, "action": "select_summary_page", "page": "first", "transcript": raw, "command_text": cmd}
        if _contains_phrase(cmd, ("cuối cùng", "trang cuối", "tóm tắt cuối", "cái cuối")):
            return {"matched": True, "action": "select_summary_page", "page": "last", "transcript": raw, "command_text": cmd}
        sel_page = parse_vn_number(cmd)
        if sel_page is not None:
            return {"matched": True, "action": "select_summary_page", "page": sel_page, "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("đóng tóm tắt", "tắt tóm tắt", "ẩn tóm tắt", "thu gọn tóm tắt", "tắt bảng tóm tắt", "đóng bảng tóm tắt", "bỏ tóm tắt")):
        return {"matched": True, "action": "close_summary", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("mở tóm tắt", "hiện tóm tắt", "xem tóm tắt", "bật tóm tắt", "hiển thị tóm tắt", "mở bảng tóm tắt", "xem các tóm tắt", "mở khung tóm tắt")):
        return {"matched": True, "action": "open_summary", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("ghim tóm tắt", "lưu tóm tắt")):
        page = parse_vn_number(cmd) if _contains_phrase(cmd, ("trang",)) else None
        out = {"matched": True, "action": "pin_summary", "transcript": raw, "command_text": cmd}
        if page is not None:
            out["page"] = page
        return out
    if _contains_phrase(cmd, ("tóm tắt trang này", "tóm tắt trang", "tóm tắt slide", "tóm tắt")):
        page = parse_vn_number(cmd) if _contains_phrase(cmd, ("trang",)) else None
        out = {"matched": True, "action": "summarize_page", "transcript": raw, "command_text": cmd}
        if page is not None:
            out["page"] = page
        return out
    if _contains_phrase(cmd, ("xóa hết ghi chú", "xóa tất cả ghi chú", "xóa toàn bộ ghi chú", "xóa ghi chú trang này", "xóa hết trang này", "xóa trang này")):
        out = {"matched": True, "action": "clear_page_notes", "transcript": raw, "command_text": cmd}
        if _contains_phrase(cmd, ("trang",)) and not _contains_phrase(cmd, ("trang này", "hiện tại")):
            clear_page = parse_vn_number(cmd)
            if clear_page is not None:
                out["page"] = clear_page
        return out
    delete_note = _parse_delete_note(raw, orig_cmd, cmd)
    if delete_note is not None:
        return delete_note
    if _contains_phrase(cmd, ("ẩn thanh công cụ", "đóng thanh công cụ", "tắt thanh công cụ", "thu gọn thanh công cụ")):
        return {"matched": True, "action": "dock_close", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("mở thanh công cụ", "hiện thanh công cụ", "bật thanh công cụ", "mở công cụ")):
        return {"matched": True, "action": "dock_open", "transcript": raw, "command_text": cmd}

    if (
        re.search(
            r"(?:^|\s)(?:thoát|tắt|dừng|rời|đóng|hủy|bỏ|ngừng)(?:\s+\S+){0,3}\s+(?:(?:trình|chình)\s+chiếu|toàn\s+màn\s+hình|full\s+màn\s+hình)(?=\s|$)",
            cmd,
        )
        or _contains_phrase(cmd, ("thoát trình chiếu", "thoát chình chiếu", "tắt trình chiếu", "tắt chình chiếu", "thoát toàn màn hình", "tắt toàn màn hình", "thu gọn"))
    ):
        return {"matched": True, "action": "presentation_off", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("bật trình chiếu", "bật chình chiếu", "vào trình chiếu", "chế độ trình chiếu", "trình chiếu", "chình chiếu", "toàn màn hình", "full màn hình")):
        return {"matched": True, "action": "presentation_on", "transcript": raw, "command_text": cmd}

    if _contains_phrase(cmd, ("phóng to camera", "thu hồi camera", "tắt camera nổi", "tắt camera pip", "tắt pip", "đưa camera về cột phải")):
        return {"matched": True, "action": "camera_pip_off", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("thu nhỏ camera", "bật camera nổi", "camera nổi", "camera góc nhỏ", "camera pip", "bật pip")):
        return {"matched": True, "action": "camera_pip_on", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("ẩn bảng bên", "đóng bảng bên", "tắt bảng bên", "ẩn cột phải")):
        return {"matched": True, "action": "inspector_hide", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("hiện bảng bên", "mở bảng bên", "bật bảng bên", "hiện cột phải")):
        return {"matched": True, "action": "inspector_show", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("mở cấu hình cử chỉ", "cấu hình cử chỉ", "cài đặt cử chỉ", "tab cử chỉ", "chỉnh cử chỉ")):
        return {"matched": True, "action": "inspector_tab", "tab": "prefs", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("mở tab camera", "tab camera", "chuyển sang camera")):
        return {"matched": True, "action": "inspector_tab", "tab": "camera", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("bật camera", "mở camera", "khởi động camera", "bật cam")):
        return {"matched": True, "action": "camera_start", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("tắt camera", "đóng camera", "dừng camera", "tắt cam")):
        return {"matched": True, "action": "camera_stop", "transcript": raw, "command_text": cmd}

    if _contains_phrase(cmd, ("chọn tay trái", "tay thuận trái", "tay thuận tay trái", "dùng tay trái", "tay trái")):
        return {"matched": True, "action": "set_handedness", "handedness": "left", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("chọn tay phải", "tay thuận phải", "tay thuận tay phải", "dùng tay phải", "tay phải")):
        return {"matched": True, "action": "set_handedness", "handedness": "right", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("tay thuận tự động", "chọn tay tự động", "tay tự động")):
        return {"matched": True, "action": "set_handedness", "handedness": "auto", "transcript": raw, "command_text": cmd}

    if _contains_phrase(cmd, ("tắt tiếng", "tắt âm thanh", "tắt âm", "tắt chuông", "im lặng", "chế độ im lặng")):
        return {"matched": True, "action": "set_sound_mute", "muted": True, "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("bật tiếng", "bật âm thanh", "bật âm", "mở tiếng", "mở âm thanh", "bỏ im lặng")):
        return {"matched": True, "action": "set_sound_mute", "muted": False, "transcript": raw, "command_text": cmd}

    if _contains_phrase(cmd, ("tắt mic", "tắt micro", "đóng mic", "tắt giọng nói", "ngừng micro")):
        return {"matched": True, "action": "voice_stop", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("tắt từ khóa hệ thống", "tắt từ hệ thống", "bỏ từ hệ thống", "tắt từ khóa")):
        return {"matched": True, "action": "set_wake_word", "enabled": False, "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("bật từ khóa hệ thống", "bật từ hệ thống", "bắt buộc từ hệ thống", "bật từ khóa")):
        return {"matched": True, "action": "set_wake_word", "enabled": True, "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("giọng nói tự động", "công cụ giọng nói tự động")):
        return {"matched": True, "action": "set_voice_provider", "provider": "auto", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("giọng nói siêu nhanh", "chọn deepgram", "giọng nói deepgram", "deepgram")):
        return {"matched": True, "action": "set_voice_provider", "provider": "deepgram", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("giọng nói trình duyệt", "lệnh nhanh trình duyệt")):
        return {"matched": True, "action": "set_voice_provider", "provider": "browser", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("giọng nói trực tuyến", "chọn giọng nói trực tuyến")):
        return {"matched": True, "action": "set_voice_provider", "provider": "groq", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("giọng nói ai", "giọng nói dự phòng")):
        return {"matched": True, "action": "set_voice_provider", "provider": "gemini", "transcript": raw, "command_text": cmd}

    if _contains_phrase(cmd, ("hủy hiệu chỉnh", "đóng hiệu chỉnh", "tắt hiệu chỉnh", "dừng hiệu chỉnh")):
        return {"matched": True, "action": "calibrate_cancel", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("đặt lại hiệu chỉnh", "hiệu chỉnh mặc định", "xóa hiệu chỉnh", "khôi phục hiệu chỉnh")):
        return {"matched": True, "action": "calibrate_reset", "transcript": raw, "command_text": cmd}

    if _contains_phrase(cmd, ("mở trang chủ", "về trang chủ", "trang chủ")):
        return {"matched": True, "action": "go_view", "view": "overview", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("mở không gian đọc", "mở đọc pdf", "về đọc pdf", "không gian đọc")):
        return {"matched": True, "action": "go_view", "view": "workspace", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("mở kho tài liệu", "xem kho tài liệu", "vào kho tài liệu", "kho tài liệu")):
        return {"matched": True, "action": "go_view", "view": "library", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("mở chỗ đọc ghi chú", "mở trang ghi chú", "đọc ghi chú", "mở kho ghi chú", "kho ghi chú")):
        return {"matched": True, "action": "go_view", "view": "notes", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("mở hướng dẫn", "xem hướng dẫn", "hướng dẫn sử dụng")):
        return {"matched": True, "action": "go_view", "view": "guide", "transcript": raw, "command_text": cmd}

    if _contains_phrase(cmd, ("giao diện sáng", "chế độ sáng", "nền sáng")):
        return {"matched": True, "action": "set_theme", "theme": "light", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("giao diện tối", "chế độ tối", "nền tối")):
        return {"matched": True, "action": "set_theme", "theme": "dark", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("đổi giao diện", "chuyển giao diện")):
        return {"matched": True, "action": "set_theme", "theme": "toggle", "transcript": raw, "command_text": cmd}

    if is_unlock:
        return {"matched": True, "action": "unlock", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("khóa tay", "tạm dừng", "khóa")):
        return {"matched": True, "action": "lock", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("chế độ đọc", "thoát ghi chú", "thoát highlight", "về đọc", "sang đọc")) or cmd == "đọc" or cmd.startswith("đọc "):
        return {"matched": True, "action": "mode_read", "transcript": raw, "command_text": cmd}

    if _contains_phrase(cmd, ("màu vàng",)):
        return {"matched": True, "action": "set_color", "color": "#ffe600", "color_name": "vàng", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("màu xanh dương", "màu xanh lam", "màu xanh nước biển", "màu xanh da trời", "màu xanh biển")):
        return {"matched": True, "action": "set_color", "color": "#38bdf8", "color_name": "xanh dương", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("màu xanh lá", "màu xanh")):
        return {"matched": True, "action": "set_color", "color": "#69f0ae", "color_name": "xanh", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("màu đỏ",)):
        return {"matched": True, "action": "set_color", "color": "#ff5252", "color_name": "đỏ", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("màu cam",)):
        return {"matched": True, "action": "set_color", "color": "#fb923c", "color_name": "cam", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("màu tím",)):
        return {"matched": True, "action": "set_color", "color": "#c084fc", "color_name": "tím", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("màu hồng",)):
        return {"matched": True, "action": "set_color", "color": "#f472b6", "color_name": "hồng", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("màu đen",)):
        return {"matched": True, "action": "set_color", "color": "#11181c", "color_name": "đen", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("màu trắng",)):
        return {"matched": True, "action": "set_color", "color": "#ffffff", "color_name": "trắng", "transcript": raw, "command_text": cmd}

    if _contains_phrase(cmd, ("highlight lớn", "highlight to", "nét highlight lớn", "tô sáng lớn", "cỡ nét 22", "nét 22")):
        return {"matched": True, "action": "set_width", "width": 22, "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("highlight chuẩn", "nét highlight chuẩn", "tô sáng chuẩn", "cỡ nét 16", "nét 16")):
        return {"matched": True, "action": "set_width", "width": 16, "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("highlight vừa", "nét highlight vừa", "tô sáng vừa", "cỡ nét 12", "nét 12")):
        return {"matched": True, "action": "set_width", "width": 12, "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("nét rất đậm", "cỡ nét rất đậm", "rất đậm", "cỡ nét 6", "nét 6")):
        return {"matched": True, "action": "set_width", "width": 6, "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("nét đậm", "cỡ nét đậm", "cỡ nét 4", "nét 4")):
        return {"matched": True, "action": "set_width", "width": 4, "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("nét vừa", "cỡ nét vừa", "cỡ nét 2", "nét 2")):
        return {"matched": True, "action": "set_width", "width": 2, "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("nét mảnh", "cỡ nét mảnh", "nét nhỏ", "cỡ nét 1", "nét 1")):
        return {"matched": True, "action": "set_width", "width": 1, "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("tăng cỡ nét", "nét to hơn", "nét dày hơn", "tăng nét")):
        return {"matched": True, "action": "set_width", "step": 1, "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("giảm cỡ nét", "nét nhỏ hơn", "nét mảnh hơn", "giảm nét")):
        return {"matched": True, "action": "set_width", "step": -1, "transcript": raw, "command_text": cmd}

    if _contains_phrase(cmd, ("bút vàng", "bút nhớ", "công cụ highlight", "công cụ hai lai", "công cụ hài lai", "công cụ hai live")):
        return {"matched": True, "action": "tool_highlight", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("chế độ highlight", "chế độ ghi chú", "chế độ hài lai", "bật highlight", "highlight", "hai lai", "hài lai", "hai live", "bôi vàng", "tô vàng", "đánh dấu")):
        return {"matched": True, "action": "mode_highlight", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("bút viết", "bút vẽ", "chọn bút", "bút mực", "bút")):
        return {"matched": True, "action": "tool_pen", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("tẩy nét", "xóa nét", "cục tẩy", "chọn tẩy", "tẩy")):
        return {"matched": True, "action": "tool_eraser", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("hoàn tác", "hủy nét", "quay lại nét", "lùi lại", "undo")):
        return {"matched": True, "action": "undo", "transcript": raw, "command_text": cmd}

    if _contains_phrase(cmd, ("lưu thay đổi", "lưu tài liệu", "lưu ghi chú", "lưu bài", "lưu lại")):
        return {"matched": True, "action": "save_changes", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("đổi file pdf", "đổi tài liệu", "chọn file pdf", "chọn file mới", "mở file mới", "tải pdf lên")):
        return {"matched": True, "action": "open_pdf_picker", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("tải pdf", "xuất pdf", "xuất file", "lưu pdf", "tải file")):
        return {"matched": True, "action": "export_pdf", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("tài liệu tiếp theo", "tài liệu tiếp", "file tiếp theo", "file tiếp")):
        return {"matched": True, "action": "next_document", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("tài liệu trước", "file trước")):
        return {"matched": True, "action": "prev_document", "transcript": raw, "command_text": cmd}

    if _contains_phrase(cmd, ("vừa toàn bộ trang", "hiển thị vừa trang", "vừa trang", "xem cả trang")):
        return {"matched": True, "action": "view_page", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("vừa chiều rộng", "hiển thị vừa chiều rộng", "vừa rộng", "rộng màn hình")):
        return {"matched": True, "action": "view_width", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("zoom mặc định", "thu phóng mặc định", "khung mặc định", "hiển thị tự động", "tự động", "mặc định")):
        return {"matched": True, "action": "view_reset", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("trang đầu tiên", "trang đầu", "về đầu", "đầu tài liệu")):
        return {"matched": True, "action": "first_page", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("trang cuối cùng", "trang cuối", "về cuối", "cuối tài liệu")):
        return {"matched": True, "action": "last_page", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("trang", "tới trang", "sang trang", "chuyển trang", "mở trang", "qua trang", "đến trang", "về trang")):
        page = parse_vn_number(cmd)
        if page is not None:
            return {"matched": True, "action": "goto_page", "page": page, "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("trang tiếp", "trang sau", "tiếp theo", "qua trang")):
        return {"matched": True, "action": "next_page", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("trang trước", "lùi trang", "trang cũ")):
        return {"matched": True, "action": "prev_page", "transcript": raw, "command_text": cmd}

    zoom_m = re.search(r"(?:^|\s)(?:thu\s+phóng|phóng\s+to|zoom)\s+(\d{2,3})\s*(?:%|phần\s+trăm)?(?=\s|$)", cmd)
    if zoom_m:
        pct = max(25, min(300, int(zoom_m.group(1))))
        return {"matched": True, "action": "set_zoom", "percent": pct, "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("phóng to", "zoom to", "to lên")):
        return {"matched": True, "action": "zoom_in", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("thu nhỏ", "zoom nhỏ", "nhỏ lại")):
        return {"matched": True, "action": "zoom_out", "transcript": raw, "command_text": cmd}
    if _contains_phrase(cmd, ("hiệu chỉnh 5 giây", "hiệu chỉnh tay", "hiệu chỉnh", "làm quen tay")):
        return {"matched": True, "action": "calibrate", "transcript": raw, "command_text": cmd}

    return {"matched": False, "action": None, "reason": "unknown_command", "transcript": raw, "command_text": cmd}


def parse_voice_command(transcript: str, require_wake_word: bool = True, locked: bool = False) -> dict:
    """Phân tích câu nói tiếng Việt thành lệnh điều khiển chuẩn hóa + chống Midas Touch."""
    raw = (transcript or "").strip()
    if not raw:
        return {"matched": False, "action": None, "reason": "empty", "transcript": "", "command_text": ""}

    norm_raw = _normalize_text(raw)
    has_wake_init, rest_init = _strip_wake_word(raw)
    norm_rest = _normalize_text(rest_init)

    # Hủy lệnh được ưu tiên cả khi chưa nhắc lại wake-word hoặc đang khóa (chỉ hủy phiên nghe, không sửa tài liệu)
    if (
        norm_raw in CANCEL_EXACT
        or (has_wake_init and norm_rest in CANCEL_EXACT)
        or any(norm_raw == p or norm_raw.endswith(f" {p}") for p in CANCEL_TRAILING)
    ):
        return {"matched": True, "action": "voice_cancel", "transcript": raw, "command_text": norm_raw}

    has_restart, after_restart = _find_last_restart_marker(raw)
    corrected = False
    if has_restart:
        if not after_restart:
            return {"matched": True, "action": "voice_retry", "transcript": raw, "command_text": norm_raw}
        has_wake_after, orig_cmd = _strip_wake_word(after_restart)
        effective_has_wake = has_wake_after or has_wake_init
        if require_wake_word and not effective_has_wake:
            return {
                "matched": False,
                "action": None,
                "reason": "missing_wake_word",
                "transcript": raw,
                "command_text": "",
            }
        corrected = True
    else:
        if require_wake_word and not has_wake_init:
            return {
                "matched": False,
                "action": None,
                "reason": "missing_wake_word",
                "transcript": raw,
                "command_text": "",
            }
        orig_cmd = rest_init

    cmd = _normalize_text(orig_cmd)
    if not cmd:
        return {
            "matched": False,
            "action": None,
            "reason": "empty_command",
            "transcript": raw,
            "command_text": "",
        }

    result = _match_voice_command(raw, orig_cmd, cmd, locked)
    if corrected and result.get("matched"):
        result["corrected"] = True
    return result


def _clean_mime(mime_type: str | None) -> tuple[str, str]:
    base = (mime_type or "audio/webm").split(";")[0].strip().lower() or "audio/webm"
    ext_map = {
        "audio/webm": ".webm",
        "video/webm": ".webm",
        "audio/ogg": ".ogg",
        "audio/wav": ".wav",
        "audio/wave": ".wav",
        "audio/x-wav": ".wav",
        "audio/mp4": ".m4a",
        "audio/m4a": ".m4a",
        "audio/mpeg": ".mp3",
        "audio/mp3": ".mp3",
    }
    return base, ext_map.get(base, ".webm")


class VoiceService:
    """Dịch vụ STT độ trễ thấp (Deepgram Nova-2 / Groq Whisper / Gemini Flash) + Tóm tắt AI với connection pooling."""

    DEEPGRAM_URL = "https://api.deepgram.com/v1/listen?model=nova-2&language=vi&smart_format=true&punctuate=false"
    GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
    GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions"
    GEMINI_MODELS = (
        "gemini-2.5-flash-lite",
        "gemini-2.5-flash",
        "gemini-2.0-flash",
        "gemini-flash-latest",
    )
    GEMINI_URL_TEMPLATE = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    GEMINI_URL = GEMINI_URL_TEMPLATE.format(model=GEMINI_MODELS[0])

    def __init__(
        self,
        transcriber: Callable[[str, bytes, str], Awaitable[str]] | None = None,
        summarizer: Callable[[str, str, int], Awaitable[list[str]]] | None = None,
    ):
        self.transcriber = transcriber
        self.summarizer = summarizer
        self._http_client: httpx.AsyncClient | None = None

    def _client(self) -> httpx.AsyncClient:
        if self._http_client is None or self._http_client.is_closed:
            self._http_client = httpx.AsyncClient(
                timeout=httpx.Timeout(12.0, connect=4.0),
                limits=httpx.Limits(max_connections=8, max_keepalive_connections=4),
            )
        return self._http_client

    async def aclose(self) -> None:
        client = self._http_client
        self._http_client = None
        if client is not None and not client.is_closed:
            try:
                await client.aclose()
            except Exception:
                pass

    async def _post(self, url: str, **kwargs) -> httpx.Response:
        for attempt in range(2):
            client = self._client()
            try:
                return await client.post(url, **kwargs)
            except RuntimeError:
                self._http_client = None
                if attempt == 1:
                    raise
        raise RuntimeError("HTTP client unavailable")

    @staticmethod
    def _deepgram_key() -> str:
        return os.environ.get("DEEPGRAM_API_KEY", "").strip()

    @staticmethod
    def _groq_key() -> str:
        return os.environ.get("GROQ_API_KEY", "").strip()

    @staticmethod
    def _gemini_key() -> str:
        return os.environ.get("GEMINI_API_KEY", "").strip()

    @classmethod
    def _gemini_models(cls) -> list[str]:
        custom = os.environ.get("GEMINI_MODEL", "").strip()
        models = [custom] if custom else []
        for model in cls.GEMINI_MODELS:
            if model and model not in models:
                models.append(model)
        return models

    async def _post_gemini(self, payload: dict, context: str = "Gemini") -> dict:
        key = self._gemini_key()
        last_error = f"{context} lỗi: không tìm thấy model Gemini khả dụng."
        for model in self._gemini_models():
            url = self.GEMINI_URL_TEMPLATE.format(model=model)
            try:
                resp = await self._post(
                    url,
                    headers={"x-goog-api-key": key, "Content-Type": "application/json"},
                    json=payload,
                )
            except httpx.HTTPError as exc:
                last_error = f"{context} ({model}) lỗi kết nối: {exc}"
                continue
            if resp.status_code < 400:
                return resp.json()
            last_error = f"{context} lỗi ({resp.status_code} · {model}): {resp.text[:160]}"
            if resp.status_code in (400, 404, 429, 500, 502, 503, 504):
                continue
            raise VoiceProviderError(last_error)
        raise VoiceProviderError(last_error)

    def config(self) -> dict:
        deepgram_ready = bool(self._deepgram_key())
        groq_ready = bool(self._groq_key())
        gemini_ready = bool(self._gemini_key())
        pref = os.environ.get("VOICE_PROVIDER", "auto").strip().lower()
        if pref not in ("auto", "deepgram", "groq", "gemini", "browser"):
            pref = "auto"

        if pref == "auto":
            default_provider = "deepgram" if deepgram_ready else ("groq" if groq_ready else "browser")
        else:
            default_provider = pref
        summarize_provider = "gemini" if gemini_ready else ("groq" if groq_ready else "local")

        providers = [
            {"id": "deepgram", "label": "Deepgram Nova-2 (Siêu nhanh · Tiếng Việt xa)", "ready": deepgram_ready},
            {"id": "groq", "label": "Groq Whisper (Free)", "ready": groq_ready},
            {"id": "gemini", "label": "Gemini Audio (Free · dự phòng)", "ready": gemini_ready},
            {"id": "browser", "label": "Trình duyệt (Nhanh · Realtime)", "ready": True},
        ]
        return {
            "providers": providers,
            "default_provider": default_provider,
            "summarize_provider": summarize_provider,
            "deepgram_ready": deepgram_ready,
            "groq_ready": groq_ready,
            "gemini_ready": gemini_ready,
            "browser_fallback": True,
        }

    def _resolve_provider(self, requested: str) -> str:
        req = (requested or "auto").strip().lower()
        deepgram_ready = bool(self._deepgram_key())
        groq_ready = bool(self._groq_key())
        gemini_ready = bool(self._gemini_key())
        if req == "auto":
            if deepgram_ready:
                return "deepgram"
            if groq_ready:
                return "groq"
            if gemini_ready:
                return "gemini"
            raise VoiceUnavailableError(
                "Chưa có DEEPGRAM_API_KEY, GROQ_API_KEY hoặc GEMINI_API_KEY trong .env. Hãy chọn chế độ Trình duyệt hoặc điền key miễn phí."
            )
        if req == "deepgram":
            if not deepgram_ready and self.transcriber is None:
                raise VoiceUnavailableError("Thiếu DEEPGRAM_API_KEY trong file .env để dùng Deepgram Nova-2.")
            return "deepgram"
        if req == "groq":
            if not groq_ready and self.transcriber is None:
                raise VoiceUnavailableError("Thiếu GROQ_API_KEY trong file .env để dùng Groq Whisper.")
            return "groq"
        if req == "gemini":
            if not gemini_ready and self.transcriber is None:
                raise VoiceUnavailableError("Thiếu GEMINI_API_KEY trong file .env để dùng Gemini Flash.")
            return "gemini"
        raise VoiceValidationError(f"Nhà cung cấp giọng nói không hợp lệ: {requested}")

    async def transcribe_deepgram(self, audio_bytes: bytes, mime_type: str) -> str:
        key = self._deepgram_key()
        clean_mime, _ = _clean_mime(mime_type)
        resp = await self._post(
            self.DEEPGRAM_URL,
            headers={"Authorization": f"Token {key}", "Content-Type": clean_mime},
            content=audio_bytes,
        )
        if resp.status_code >= 400:
            raise VoiceProviderError(f"Deepgram API lỗi ({resp.status_code}): {resp.text[:160]}")
        data = resp.json()
        channels = (data.get("results") or {}).get("channels") or []
        if not channels:
            return ""
        alts = channels[0].get("alternatives") or []
        return str((alts[0] if alts else {}).get("transcript", "")).strip()

    async def transcribe_groq(self, audio_bytes: bytes, mime_type: str) -> str:
        key = self._groq_key()
        clean_mime, ext = _clean_mime(mime_type)
        prompt = (
            "Hệ thống đọc, Hệ thống highlight, Hệ thống bút, Hệ thống tẩy, Hệ thống hoàn tác, "
            "Hệ thống sang trang, Hệ thống trang tiếp, Hệ thống trang trước, Hệ thống trình chiếu, Hệ thống khóa, "
            "Hệ thống mở khóa, Hệ thống ghi chú, Hệ thống xóa ghi chú số 1, Hệ thống xóa ghi chú cuối, "
            "Hệ thống tóm tắt, Hệ thống xem tóm tắt trang, Hệ thống tóm tắt tiếp, Hệ thống xóa tóm tắt trang, "
            "Hệ thống mở tóm tắt, Hệ thống tách khung tóm tắt, Hệ thống để tóm tắt sang phải, nói lại từ đầu, hủy lệnh."
        )
        resp = await self._post(
            self.GROQ_URL,
            headers={"Authorization": f"Bearer {key}"},
            data={
                "model": "whisper-large-v3-turbo",
                "language": "vi",
                "response_format": "json",
                "prompt": prompt,
            },
            files={"file": (f"voice{ext}", audio_bytes, clean_mime)},
        )
        if resp.status_code >= 400:
            raise VoiceProviderError(f"Groq API lỗi ({resp.status_code}): {resp.text[:160]}")
        data = resp.json()
        return str(data.get("text", "")).strip()

    async def transcribe_gemini(self, audio_bytes: bytes, mime_type: str) -> str:
        clean_mime, _ = _clean_mime(mime_type)
        encoded = base64.b64encode(audio_bytes).decode("ascii")
        payload = {
            "contents": [
                {
                    "parts": [
                        {"inline_data": {"mime_type": clean_mime, "data": encoded}},
                        {
                            "text": (
                                "Hãy chép lại chính xác nguyên văn tiếng Việt trong đoạn âm thanh này. "
                                "Chỉ trả về đúng nội dung lời nói, không giải thích thêm."
                            )
                        },
                    ]
                }
            ],
            "generationConfig": {"temperature": 0.0},
        }
        data = await self._post_gemini(payload, "Gemini STT")
        candidates = data.get("candidates") or []
        if not candidates:
            return ""
        parts = candidates[0].get("content", {}).get("parts") or []
        return " ".join(str(p.get("text", "")) for p in parts).strip()

    async def process_audio(
        self,
        audio_bytes: bytes,
        mime_type: str = "audio/webm",
        provider: str = "auto",
        require_wake_word: bool = True,
        locked: bool = False,
    ) -> dict:
        if not audio_bytes:
            raise VoiceValidationError("Đoạn ghi âm trống.")
        if len(audio_bytes) > MAX_AUDIO_BYTES:
            raise VoiceValidationError("Đoạn ghi âm vượt quá giới hạn 6 MB.")

        resolved = self._resolve_provider(provider)
        started = time.perf_counter()
        if self.transcriber is not None:
            transcript = await self.transcriber(resolved, audio_bytes, mime_type)
        elif resolved == "deepgram":
            transcript = await self.transcribe_deepgram(audio_bytes, mime_type)
        elif resolved == "groq":
            transcript = await self.transcribe_groq(audio_bytes, mime_type)
        else:
            transcript = await self.transcribe_gemini(audio_bytes, mime_type)
        stt_ms = round((time.perf_counter() - started) * 1000.0, 1)

        parsed = parse_voice_command(
            transcript,
            require_wake_word=require_wake_word,
            locked=locked,
        )
        return {
            "ok": True,
            "provider": resolved,
            "stt_ms": stt_ms,
            **parsed,
        }

    @staticmethod
    def _clean_bullets(raw_text: str) -> list[str]:
        bullet_lines = []
        plain_lines = []
        for raw in (raw_text or "").splitlines():
            stripped = raw.replace("**", "").replace("__", "").replace("`", "").strip()
            if not stripped:
                continue
            m = re.match(r"^(?:[-*•●]+\s*|\d+[.)]\s+)(.+)$", stripped)
            if m:
                clean = m.group(1).strip()
                if len(clean) >= 6:
                    bullet_lines.append(clean[:180])
            else:
                if stripped.endswith(":"):
                    continue
                if len(stripped) >= 6:
                    plain_lines.append(stripped[:180])
        chosen = bullet_lines or plain_lines
        return chosen[:3]

    @staticmethod
    def _local_extractive_summary(text: str) -> list[str]:
        normalized = re.sub(r"\s+", " ", text or "").strip()
        if not normalized:
            return []
        candidates = [s.strip() for s in re.split(r"(?<=[.!?;])\s+|\n+", text.strip()) if len(s.strip()) >= 12]
        if not candidates:
            return [normalized[:180]]
        seen = set()
        scored = []
        for idx, sent in enumerate(candidates):
            s_clean = re.sub(r"\s+", " ", sent).strip()
            key = s_clean.lower()[:40]
            if key in seen:
                continue
            seen.add(key)
            words = s_clean.split()
            uniq_ratio = len(set(w.lower() for w in words)) / max(len(words), 1)
            pos_bonus = 1.0 / (1.0 + 0.12 * idx)
            len_score = min(len(s_clean), 140) / 140.0
            scored.append((idx, pos_bonus + uniq_ratio + 0.6 * len_score, s_clean))
        top = sorted(scored, key=lambda x: x[1], reverse=True)[:3]
        top_ordered = sorted(top, key=lambda x: x[0])
        bullets = []
        total_chars = 0
        for _, _, sent in top_ordered:
            clipped = sent if len(sent) <= 130 else sent[:127].rstrip() + "..."
            if total_chars + len(clipped) > 260 and bullets:
                break
            bullets.append(clipped)
            total_chars += len(clipped)
        return bullets

    async def summarize_gemini(self, text: str) -> list[str]:
        prompt = (
            "Hãy tóm tắt nội dung trang tài liệu sau bằng tiếng Việt thành đúng 2 đến 3 dòng ngắn gọn, "
            "mỗi dòng bắt đầu bằng '- ' và dưới 25 từ. Không viết câu mở đầu, không dùng ký tự markdown **:\n\n"
            + text[:8000]
        )
        payload = {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {"temperature": 0.2, "maxOutputTokens": 768},
        }
        data = await self._post_gemini(payload, "Gemini summarize")
        candidates = data.get("candidates") or []
        raw = ""
        if candidates:
            parts = candidates[0].get("content", {}).get("parts") or []
            raw = "\n".join(str(p.get("text", "")) for p in parts)
        return self._clean_bullets(raw) or self._local_extractive_summary(text)

    async def summarize_groq(self, text: str) -> list[str]:
        key = self._groq_key()
        payload = {
            "model": "llama-3.1-8b-instant",
            "temperature": 0.2,
            "max_tokens": 256,
            "messages": [
                {
                    "role": "system",
                    "content": "Tóm tắt nội dung học thuật bằng tiếng Việt thành 2-3 gạch đầu dòng cực kỳ ngắn gọn (dưới 25 từ/ý).",
                },
                {"role": "user", "content": text[:8000]},
            ],
        }
        resp = await self._post(
            self.GROQ_CHAT_URL,
            headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
            json=payload,
        )
        if resp.status_code >= 400:
            raise VoiceProviderError(f"Groq summarize lỗi ({resp.status_code}): {resp.text[:160]}")
        data = resp.json()
        raw = ((data.get("choices") or [{}])[0].get("message") or {}).get("content", "")
        return self._clean_bullets(raw) or self._local_extractive_summary(text)

    async def summarize_text(self, text: str, page: int = 1, provider: str = "auto") -> dict:
        cleaned = (text or "").strip()
        if not cleaned:
            raise VoiceValidationError("Trang PDF chưa có nội dung chữ để tóm tắt (có thể là ảnh scan).")

        started = time.perf_counter()
        req = (provider or "auto").strip().lower()
        used = "local"
        fallback_reason = None
        bullets: list[str] = []

        if self.summarizer is not None:
            target = "gemini" if (req in ("auto", "gemini", "browser") and self._gemini_key()) else (
                "groq" if (req in ("auto", "groq", "browser") and self._groq_key()) else req
            )
            used = target if target in ("gemini", "groq") else "local"
            bullets = await self.summarizer(used, cleaned[:8000], page)
        else:
            candidates = []
            if req == "groq":
                if self._groq_key():
                    candidates.append("groq")
                if self._gemini_key():
                    candidates.append("gemini")
            elif req == "gemini":
                if self._gemini_key():
                    candidates.append("gemini")
                if self._groq_key():
                    candidates.append("groq")
            else:
                if self._gemini_key():
                    candidates.append("gemini")
                if self._groq_key():
                    candidates.append("groq")

            for cand in candidates:
                try:
                    bullets = await (self.summarize_gemini(cleaned) if cand == "gemini" else self.summarize_groq(cleaned))
                    used = cand
                    break
                except (VoiceProviderError, httpx.HTTPError, ValueError) as exc:
                    fallback_reason = str(exc)

            if not bullets:
                used = "local"
                if not candidates and not fallback_reason:
                    fallback_reason = "no_cloud_key"
                bullets = self._local_extractive_summary(cleaned)

        latency_ms = round((time.perf_counter() - started) * 1000.0, 1)
        summary = "\n".join(f"• {b}" for b in bullets)
        out = {
            "ok": True,
            "page": page,
            "provider": used,
            "summary": summary,
            "bullets": bullets,
            "latency_ms": latency_ms,
        }
        if fallback_reason:
            out["fallback_reason"] = fallback_reason
        return out
