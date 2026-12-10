"""Module 4: Dịch vụ kiểm tra và lưu trữ ghi chú PDF theo tài khoản người dùng."""
import math
import re
from fastapi import HTTPException
from .database import Database

DOC_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")
HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")

MAX_DOCUMENT_NAME_LEN = 255
MAX_PAGES = 5000
MAX_STROKES_PER_PAGE = 2000
MAX_POINTS_PER_STROKE = 100000
MAX_TOTAL_POINTS = 250000
MAX_STROKE_WIDTH = 48.0
MAX_COORD_ABS = 100000.0


class NotesService:
    """Xác thực cấu trúc nét vẽ ghi chú PDF và đồng bộ với SQLite Database."""

    def __init__(self, db: Database):
        self.db = db

    @staticmethod
    def validate_document_id(document_id: str) -> str:
        clean_id = (document_id or "").strip()
        if not DOC_ID_RE.fullmatch(clean_id):
            raise HTTPException(400, "document_id không hợp lệ (chỉ gồm chữ, số, '.', '_', '-', tối đa 128 ký tự).")
        return clean_id

    @staticmethod
    def _validate_stroke(stroke: object, remaining_points: int) -> tuple[dict, int]:
        if not isinstance(stroke, dict):
            raise HTTPException(400, "Mỗi nét vẽ phải là một đối tượng JSON.")

        color = stroke.get("color")
        if not isinstance(color, str) or not HEX_COLOR_RE.fullmatch(color):
            raise HTTPException(400, "Màu nét vẽ phải có định dạng hex #RRGGBB.")

        raw_width = stroke.get("width")
        if isinstance(raw_width, bool) or not isinstance(raw_width, (int, float)):
            raise HTTPException(400, "Độ dày nét vẽ (width) phải là số thực hợp lệ.")
        width = float(raw_width)
        if not math.isfinite(width) or width <= 0 or width > MAX_STROKE_WIDTH:
            raise HTTPException(400, f"Độ dày nét vẽ phải nằm trong khoảng (0, {MAX_STROKE_WIDTH}].")

        raw_points = stroke.get("points")
        if not isinstance(raw_points, list) or not (1 <= len(raw_points) <= MAX_POINTS_PER_STROKE):
            raise HTTPException(400, f"Mỗi nét vẽ phải có từ 1 đến {MAX_POINTS_PER_STROKE} điểm.")
        if len(raw_points) > remaining_points:
            raise HTTPException(400, f"Tổng số điểm ghi chú vượt quá giới hạn {MAX_TOTAL_POINTS} điểm.")

        clean_points: list[list[float]] = []
        for point in raw_points:
            if not isinstance(point, (list, tuple)) or len(point) != 2:
                raise HTTPException(400, "Mỗi điểm nét vẽ phải có đúng 2 tọa độ [x, y].")
            rx, ry = point
            if isinstance(rx, bool) or isinstance(ry, bool) or not isinstance(rx, (int, float)) or not isinstance(ry, (int, float)):
                raise HTTPException(400, "Tọa độ nét vẽ phải là số thực.")
            x, y = float(rx), float(ry)
            if not (math.isfinite(x) and math.isfinite(y)) or abs(x) >= MAX_COORD_ABS or abs(y) >= MAX_COORD_ABS:
                raise HTTPException(400, "Tọa độ nét vẽ vượt quá giới hạn cho phép.")
            clean_points.append([x, y])

        clean_stroke: dict = {"color": color.lower(), "width": width, "points": clean_points}
        tool = stroke.get("tool")
        if tool is not None:
            if not isinstance(tool, str) or tool not in ("pen", "highlight", "text"):
                raise HTTPException(400, "Loại công cụ nét vẽ chỉ nhận: pen, highlight, text.")
            clean_stroke["tool"] = tool

        raw_alpha = stroke.get("alpha")
        if raw_alpha is not None:
            if isinstance(raw_alpha, bool) or not isinstance(raw_alpha, (int, float)):
                raise HTTPException(400, "Độ trong suốt nét vẽ (alpha) phải là số thực hợp lệ.")
            alpha = float(raw_alpha)
            if not math.isfinite(alpha) or alpha <= 0 or alpha > 1.0:
                raise HTTPException(400, "Độ trong suốt nét vẽ (alpha) phải nằm trong khoảng (0, 1].")
            clean_stroke["alpha"] = alpha

        raw_text = stroke.get("text")
        if raw_text is not None:
            if not isinstance(raw_text, str):
                raise HTTPException(400, "Nội dung ghi chú (text) phải là chuỗi.")
            clean_text = raw_text.strip()
            if len(clean_text) > 240:
                raise HTTPException(400, "Nội dung ghi chú (text) tối đa 240 ký tự.")
            if tool == "text" and not clean_text:
                raise HTTPException(400, "Ghi chú chữ không được rỗng.")
            clean_stroke["text"] = clean_text
        elif tool == "text":
            raise HTTPException(400, "Ghi chú chữ phải có nội dung text.")

        return clean_stroke, len(clean_points)

    @classmethod
    def validate_pages(cls, pages: object) -> dict[str, list[dict]]:
        if not isinstance(pages, dict):
            raise HTTPException(400, "Trường pages phải là một đối tượng JSON theo số trang.")
        if len(pages) > MAX_PAGES:
            raise HTTPException(400, f"Số trang ghi chú vượt quá giới hạn {MAX_PAGES}.")

        clean_pages: dict[str, list[dict]] = {}
        remaining_points = MAX_TOTAL_POINTS

        for raw_page, strokes in pages.items():
            page_str = str(raw_page).strip()
            if not page_str.isdigit() or int(page_str) < 1:
                raise HTTPException(400, f"Số trang không hợp lệ: {raw_page!r}.")
            canonical_page = str(int(page_str))

            if not isinstance(strokes, list):
                raise HTTPException(400, f"Danh sách nét vẽ ở trang {canonical_page} phải là một mảng.")
            if len(strokes) > MAX_STROKES_PER_PAGE:
                raise HTTPException(400, f"Trang {canonical_page} vượt quá giới hạn {MAX_STROKES_PER_PAGE} nét vẽ.")

            clean_strokes: list[dict] = []
            for stroke in strokes:
                clean_stroke, used_points = cls._validate_stroke(stroke, remaining_points)
                remaining_points -= used_points
                clean_strokes.append(clean_stroke)

            if clean_strokes:
                clean_pages[canonical_page] = clean_strokes

        return clean_pages

    def get_notes(self, user_id: int, document_id: str) -> dict:
        clean_id = self.validate_document_id(document_id)
        record = self.db.get_document_notes(user_id, clean_id)
        if record is None:
            return {
                "exists": False,
                "user_id": user_id,
                "document_id": clean_id,
                "document_name": "",
                "last_page": 1,
                "pages": {},
                "updated_at": None,
            }
        return {"exists": True, **record}

    def save_notes(
        self,
        user_id: int,
        document_id: str,
        pages: dict,
        document_name: str = "",
        last_page: int = 1,
    ) -> dict:
        clean_id = self.validate_document_id(document_id)
        if isinstance(last_page, bool) or not isinstance(last_page, int) or last_page < 1:
            raise HTTPException(400, "last_page phải là số nguyên >= 1.")
        clean_name = (document_name or "").strip()[:MAX_DOCUMENT_NAME_LEN]
        clean_pages = self.validate_pages(pages)
        saved = self.db.save_document_notes(
            user_id=user_id,
            document_id=clean_id,
            pages=clean_pages,
            document_name=clean_name,
            last_page=last_page,
        )
        return {"exists": True, **saved}

    def delete_notes(self, user_id: int, document_id: str) -> dict:
        clean_id = self.validate_document_id(document_id)
        deleted = self.db.delete_document_notes(user_id, clean_id)
        return {"deleted": deleted, "document_id": clean_id}

    def list_documents(self, user_id: int) -> list[dict]:
        return self.db.list_user_documents(user_id)
