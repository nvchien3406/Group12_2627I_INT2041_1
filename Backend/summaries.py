"""Dịch vụ lưu trữ và xác thực bản tóm tắt AI theo từng tài khoản và tài liệu PDF."""
import math
import re
from fastapi import HTTPException
from .database import Database

DOC_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")
VALID_PROVIDERS = ("local", "gemini", "groq")
MAX_BULLETS = 6
MAX_BULLET_LEN = 500
MAX_SUMMARY_LEN = 3000
MAX_PAGE = 50000


class SummariesService:
    """Xác thực dữ liệu tóm tắt AI và đồng bộ theo user_id + document_id trong SQLite."""

    def __init__(self, db: Database):
        self.db = db

    @staticmethod
    def validate_document_id(document_id: str) -> str:
        clean_id = (document_id or "").strip()
        if not DOC_ID_RE.fullmatch(clean_id):
            raise HTTPException(400, "document_id không hợp lệ.")
        return clean_id

    @staticmethod
    def validate_page(page: int) -> int:
        if isinstance(page, bool) or not isinstance(page, int) or not (1 <= page <= MAX_PAGE):
            raise HTTPException(400, f"Số trang phải nằm trong khoảng [1, {MAX_PAGE}].")
        return page

    @staticmethod
    def validate_bullets(bullets: object) -> list[str]:
        if not isinstance(bullets, list):
            raise HTTPException(400, "bullets phải là danh sách chuỗi.")
        clean = [str(item or "").strip()[:MAX_BULLET_LEN] for item in bullets]
        clean = [item for item in clean if item][:MAX_BULLETS]
        if not clean:
            raise HTTPException(400, "Bản tóm tắt phải có ít nhất 1 ý chính.")
        return clean

    def get_summaries(self, user_id: int, document_id: str) -> dict:
        clean_id = self.validate_document_id(document_id)
        pages = self.db.get_document_summaries(user_id, clean_id)
        return {"document_id": clean_id, "pages": pages, "count": len(pages)}

    def save_page_summary(
        self,
        user_id: int,
        document_id: str,
        page: int,
        bullets: list[str],
        summary: str = "",
        provider: str = "local",
        latency_ms: float = 0.0,
    ) -> dict:
        clean_id = self.validate_document_id(document_id)
        clean_page = self.validate_page(page)
        clean_bullets = self.validate_bullets(bullets)
        clean_provider = str(provider or "local").strip().lower()
        if clean_provider not in VALID_PROVIDERS:
            clean_provider = "local"
        if isinstance(latency_ms, bool) or not isinstance(latency_ms, (int, float)) or not math.isfinite(float(latency_ms)) or float(latency_ms) < 0:
            raise HTTPException(400, "latency_ms phải là số thực >= 0.")
        clean_summary = str(summary or "").strip()[:MAX_SUMMARY_LEN]
        entry = self.db.upsert_document_summary(
            user_id=user_id,
            document_id=clean_id,
            page=clean_page,
            bullets=clean_bullets,
            summary=clean_summary,
            provider=clean_provider,
            latency_ms=round(float(latency_ms), 2),
        )
        return {"ok": True, "document_id": clean_id, "entry": entry}

    def delete_page_summary(self, user_id: int, document_id: str, page: int) -> dict:
        clean_id = self.validate_document_id(document_id)
        clean_page = self.validate_page(page)
        deleted = self.db.delete_document_summary_page(user_id, clean_id, clean_page)
        return {"deleted": deleted, "document_id": clean_id, "page": clean_page}

    def clear_summaries(self, user_id: int, document_id: str) -> dict:
        clean_id = self.validate_document_id(document_id)
        count = self.db.delete_document_summaries(user_id, clean_id)
        return {"deleted_count": count, "document_id": clean_id}
