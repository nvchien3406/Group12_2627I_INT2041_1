"""Kho tài liệu cá nhân: lưu, đọc và xóa tệp PDF gốc theo từng tài khoản."""
import hashlib
import os
from pathlib import Path
import re
from uuid import uuid4
from fastapi import HTTPException
from .database import Database

MAX_PDF_BYTES = 50 * 1024 * 1024
MAX_DOC_NAME_LEN = 255
DOC_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")


class DocumentService:
    """Quản lý lưu trữ tệp PDF theo user_id trên đĩa và metadata trong SQLite."""

    def __init__(self, db: Database, uploads_dir: Path | str | None = None):
        self.db = db
        base_dir = Path(uploads_dir) if uploads_dir is not None else db.db_path.parent / "uploads"
        self.uploads_dir = base_dir.resolve()
        self.uploads_dir.mkdir(parents=True, exist_ok=True)

    @staticmethod
    def validate_document_id(document_id: str) -> str:
        clean_id = (document_id or "").strip()
        if not DOC_ID_RE.fullmatch(clean_id):
            raise HTTPException(400, "document_id không hợp lệ (chỉ gồm chữ, số, '.', '_', '-', tối đa 128 ký tự).")
        return clean_id

    @staticmethod
    def sanitize_filename(name: str | None) -> str:
        raw = (name or "").replace("\\", "/").strip()
        base = Path(raw).name if raw else ""
        cleaned = "".join(ch for ch in base if ch >= " " and ch != "\x7f").strip()
        if not cleaned or cleaned in (".", ".."):
            cleaned = "document.pdf"
        if not cleaned.lower().endswith(".pdf"):
            cleaned = f"{cleaned[: MAX_DOC_NAME_LEN - 4]}.pdf"
        if len(cleaned) > MAX_DOC_NAME_LEN:
            stem = cleaned[: MAX_DOC_NAME_LEN - 4]
            cleaned = f"{stem}.pdf"
        return cleaned

    def _resolve_storage_path(self, rel_path: str) -> Path:
        target = (self.uploads_dir / rel_path).resolve()
        if self.uploads_dir not in target.parents:
            raise HTTPException(400, "Đường dẫn tệp không hợp lệ.")
        return target

    @staticmethod
    def _to_public_item(row: dict, *, has_notes: bool = False) -> dict:
        return {
            "document_id": row["document_id"],
            "document_name": row["document_name"],
            "file_size": row["file_size"],
            "page_count": row["page_count"],
            "last_page": row["last_page"],
            "has_file": True,
            "has_notes": has_notes,
            "uploaded_at": row["uploaded_at"],
            "updated_at": row["last_opened_at"],
        }

    async def save_upload_stream(
        self,
        user_id: int,
        stream,
        document_name: str = "document.pdf",
        page_count: int = 0,
    ) -> dict:
        clean_name = self.sanitize_filename(document_name)
        clean_pages = max(0, int(page_count or 0))
        user_dir = self.uploads_dir / f"user_{int(user_id)}"
        user_dir.mkdir(parents=True, exist_ok=True)
        tmp_path = user_dir / f".tmp_{uuid4().hex}.pdf"

        hasher = hashlib.sha256()
        total_bytes = 0
        head = bytearray()
        checked_header = False

        try:
            with tmp_path.open("wb") as fh:
                async for chunk in stream:
                    if not chunk:
                        continue
                    total_bytes += len(chunk)
                    if total_bytes > MAX_PDF_BYTES:
                        raise HTTPException(413, "Tệp PDF vượt quá giới hạn 50 MB.")
                    if not checked_header:
                        need = 5 - len(head)
                        head.extend(chunk[:need])
                        if len(head) == 5:
                            if bytes(head) != b"%PDF-":
                                raise HTTPException(400, "Tệp tải lên không đúng định dạng PDF.")
                            checked_header = True
                    hasher.update(chunk)
                    fh.write(chunk)

            if total_bytes == 0 or not checked_header:
                raise HTTPException(400, "Tệp PDF rỗng hoặc không hợp lệ.")

            document_id = hasher.hexdigest()
            final_path = user_dir / f"{document_id}.pdf"
            os.replace(tmp_path, final_path)
        finally:
            tmp_path.unlink(missing_ok=True)

        rel_path = f"user_{int(user_id)}/{document_id}.pdf"
        saved = self.db.upsert_user_document(
            user_id=user_id,
            document_id=document_id,
            document_name=clean_name,
            file_path=rel_path,
            file_size=total_bytes,
            page_count=clean_pages,
        )
        note_row = self.db.get_document_notes(user_id, document_id)
        has_notes = bool(note_row and note_row.get("pages"))
        return self._to_public_item(saved, has_notes=has_notes)

    def list_documents(self, user_id: int) -> list[dict]:
        return self.db.list_user_library(user_id)

    def get_document_file(self, user_id: int, document_id: str) -> tuple[Path, str]:
        clean_id = self.validate_document_id(document_id)
        row = self.db.get_user_document(user_id, clean_id)
        if row is None:
            raise HTTPException(404, "Không tìm thấy tài liệu trong kho của bạn.")
        target = self._resolve_storage_path(row["file_path"])
        if not target.is_file():
            raise HTTPException(404, "Tệp PDF không còn tồn tại trên máy chủ.")
        return target, row["document_name"]

    def update_progress(
        self,
        user_id: int,
        document_id: str,
        last_page: int,
        page_count: int | None = None,
    ) -> dict:
        clean_id = self.validate_document_id(document_id)
        if isinstance(last_page, bool) or not isinstance(last_page, int) or last_page < 1:
            raise HTTPException(400, "last_page phải là số nguyên >= 1.")
        updated = self.db.update_document_progress(user_id, clean_id, last_page, page_count=page_count)
        if updated is None:
            raise HTTPException(404, "Không tìm thấy tài liệu trong kho để cập nhật tiến độ.")
        note_row = self.db.get_document_notes(user_id, clean_id)
        has_notes = bool(note_row and note_row.get("pages"))
        return self._to_public_item(updated, has_notes=has_notes)

    def delete_document(self, user_id: int, document_id: str) -> dict:
        clean_id = self.validate_document_id(document_id)
        deleted = self.db.delete_user_document(user_id, clean_id)
        if deleted and deleted.get("file_path"):
            target = self._resolve_storage_path(deleted["file_path"])
            target.unlink(missing_ok=True)
        return {"deleted": deleted is not None, "document_id": clean_id}
