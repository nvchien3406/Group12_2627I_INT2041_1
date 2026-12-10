import hashlib
import hmac
import secrets
from fastapi import HTTPException
from .database import Database

SCRYPT_N = 2 ** 14
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_DKLEN = 32
SALT_BYTES = 16

TOKEN_BYTES = 32

SESSION_TTL_SHORT = 12 * 3600
SESSION_TTL_REMEMBER = 7 * 86400

def hash_password(password: str) -> str:
    salt = secrets.token_bytes(SALT_BYTES)
    digest = hashlib.scrypt(password.encode("utf-8"), salt = salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=SCRYPT_DKLEN)
    return f"scrypt${salt.hex()}${digest.hex()}"

def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, salt_hex, hash_hex = stored_hash.split("$")
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(hash_hex)
    except ValueError:
        return False
    if scheme != "scrypt":
        return False
    actual = hashlib.scrypt(password.encode("utf-8"), salt = salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=SCRYPT_DKLEN)
    return hmac.compare_digest(actual, expected)


def generate_session_token() -> str:
    return secrets.token_urlsafe(TOKEN_BYTES)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf_8")).hexdigest()

class AuthService:
    def __init__(self, db: Database):
        self.db = db

    def register(self, username: str, password: str, display_name: str | None = None) -> dict:
        clean_username = username.strip().lower()
        if len(clean_username) < 3:
            raise HTTPException(400, "Tên đăng nhập phải có ít nhất 3 ký tự.")
        if " " in clean_username:
            raise HTTPException(400, "Tên đăng nhập không được chứa khoảng trắng.")
        if len(password) < 6:
            raise HTTPException(400, "Mật khẩu phải có ít nhất 6 ký tự.")

        pw_hash = hash_password(password)
        try:
            return self.db.create_user(clean_username, pw_hash, display_name)
        except ValueError as exc:
            raise HTTPException(409, str(exc)) from exc

    def login(self, username: str, password: str, remember_me: bool = False) -> dict:
        user_row = self.db.get_user_by_username(username)
        if user_row is None or not verify_password(password, user_row["password_hash"]):
            raise HTTPException(401, "Tên đăng nhập hoặc mật khẩu không đúng.")

        token = generate_session_token()
        token_hash = hash_token(token)
        ttl = SESSION_TTL_REMEMBER if remember_me else SESSION_TTL_SHORT
        self.db.create_session(token_hash, user_row["id"], ttl_seconds=ttl)

        return {
            "user": {
                "id": user_row["id"],
                "username": user_row["username"],
                "display_name": user_row["display_name"],
                "created_at": user_row["created_at"],
            },
            "token": token,
            "remember_me": remember_me,
            "ttl_seconds": ttl,
        }

    def get_current_user(self, token: str | None) -> dict | None:
        if not token:
            return None
        return self.db.get_session_user(hash_token(token))

    def require_user(self, token: str | None) -> dict:
        user = self.get_current_user(token)
        if user is None:
            raise HTTPException(401, "Bạn cần đăng nhập để sử dụng chức năng này.")
        return user

    def logout(self, token: str | None) -> bool:
        if not token:
            return False
        return self.db.delete_session(hash_token(token))