from contextlib import asynccontextmanager, suppress
from pathlib import Path
from uuid import UUID
from typing import Literal
import asyncio
import mimetypes
import time
import httpx
from fastapi import FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from .service import CameraService
from .auth import AuthService
from .database import Database
from .documents import DocumentService
from .preferences import PreferencesService
from .notes import NotesService
from .summaries import SummariesService
from .study import StudyService
from .voice import (
    VoiceProviderError,
    VoiceService,
    VoiceUnavailableError,
    VoiceValidationError,
    load_local_env,
    parse_voice_command,
)

ROOT = Path(__file__).resolve().parent.parent
SESSION_COOKIE_NAME = "hmi_session"
FAVICON_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <defs>
    <linearGradient id="g-bg" x1="8" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#1A1217"/>
      <stop offset="100%" stop-color="#07080A"/>
    </linearGradient>
    <linearGradient id="g-ray" x1="16" y1="14" x2="50" y2="50" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FF7E67"/>
      <stop offset="55%" stop-color="#FF6363"/>
      <stop offset="100%" stop-color="#8B5CF6"/>
    </linearGradient>
  </defs>
  <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#g-bg)" stroke="rgba(255,255,255,0.18)" stroke-width="2"/>
  <path d="M21 15h17l9 9v24a4 4 0 0 1-4 4H21a4 4 0 0 1-4-4V19a4 4 0 0 1 4-4Z" stroke="rgba(255,255,255,0.88)" stroke-width="2.5" stroke-linejoin="round"/>
  <path d="M38 15v9h9" stroke="rgba(255,255,255,0.6)" stroke-width="2.5" stroke-linejoin="round"/>
  <path d="M23 36l6-6 4 4 8-8" stroke="url(#g-ray)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="42" cy="25" r="3" fill="#FF6363"/>
</svg>"""
mimetypes.add_type("application/javascript", ".mjs")  # Windows registry có thể thiếu MIME này.
mimetypes.add_type("application/wasm", ".wasm")


class StartRequest(BaseModel):
    client_id: UUID
    camera_index: int = Field(default=0, ge=0, le=4)
    handedness: Literal["right", "left", "auto"] | None = None


class HandednessRequest(BaseModel):
    handedness: Literal["right", "left", "auto"]


class InteractionRequest(BaseModel):
    mode: Literal["read", "note"]
    context: str = Field(min_length=1, max_length=128)
    revision: int = Field(ge=1)

class RegisterRequest(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=6, max_length=128)
    display_name: str | None = Field(default=None, max_length=64)

class LockRequest(BaseModel):
    locked: bool


class VoiceParseRequest(BaseModel):
    transcript: str = Field(max_length=500)
    require_wake_word: bool = True
    locked: bool = False


class VoiceSummarizeRequest(BaseModel):
    text: str = Field(min_length=1, max_length=12000)
    page: int = Field(default=1, ge=1)
    provider: str = "auto"


class CalibrationProfileRequest(BaseModel):
    pinch_on: float | None = Field(default=None, ge=0.10, le=0.60)
    pinch_off: float | None = Field(default=None, ge=0.15, le=0.80)
    extension_ratio_enter: float | None = Field(default=None, ge=1.02, le=1.50)
    extension_ratio_maintain: float | None = Field(default=None, ge=1.00, le=1.35)
    curl_ratio: float | None = Field(default=None, ge=1.00, le=1.50)
    reference_palm_height: float | None = Field(default=None, ge=0.05, le=0.40)
    gain_multiplier: float | None = Field(default=None, ge=0.40, le=2.00)
    calibrated: bool | None = None
    overshoot_events: int | None = Field(default=None, ge=0)
    flick_events: int | None = Field(default=None, ge=0)


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)
    remember_me: bool = False


class PreferencesUpdateRequest(BaseModel):
    handedness: str | None = None
    scroll_gain: float | None = None
    scroll_deadzone: float | None = None
    swipe_min_dx: float | None = None
    pinch_on: float | None = None
    preset: str | None = None
    sound_enabled: bool | None = None
    theme: str | None = None
    summary_dock: str | None = None
    calibration_profile: dict | None = None
    clear_calibration: bool = False


class SessionPreferencesRequest(BaseModel):
    handedness: str | None = None
    scroll_gain: float | None = None
    scroll_deadzone: float | None = None
    swipe_min_dx: float | None = None
    pinch_on: float | None = None
    preset: str | None = None


class SaveNotesRequest(BaseModel):
    document_name: str = Field(default="", max_length=255)
    last_page: int = Field(default=1, ge=1, le=10000)
    pages: dict[str, list[dict]] = Field(default_factory=dict)


class DocumentProgressRequest(BaseModel):
    last_page: int = Field(ge=1, le=50000)
    page_count: int | None = Field(default=None, ge=1, le=50000)


class SaveSummaryPageRequest(BaseModel):
    bullets: list[str]
    summary: str = Field(default="", max_length=3000)
    provider: str = Field(default="local", max_length=32)
    latency_ms: float = Field(default=0.0, ge=0.0)


class StudyStartRequest(BaseModel):
    participant_id: str = Field(min_length=1, max_length=64)
    condition: str = Field(default="gesture_calibrated", max_length=32)
    consent_confirmed: bool = True
    notes: str = Field(default="", max_length=240)


class StudyEventsBatchRequest(BaseModel):
    events: list[dict] = Field(min_length=1, max_length=200)


class StudyFinishRequest(BaseModel):
    completed_tasks: int | None = Field(default=None, ge=0, le=1000)
    total_tasks: int | None = Field(default=None, ge=0, le=1000)
    sus_score: float | None = Field(default=None, ge=0.0, le=100.0)
    sus_answers: list[int] | None = None
    active_duration_sec: float | None = Field(default=None, ge=0.0, le=86400.0)
    fatigue_score: int | None = Field(default=None, ge=1, le=5)
    notes: str | None = Field(default=None, max_length=240)


def create_app(service=None, voice_service=None, db=None):
    load_local_env(ROOT)
    camera = service or CameraService()
    voice = voice_service or VoiceService()
    database = db or Database()
    auth = AuthService(database)
    preferences = PreferencesService(database)
    notes = NotesService(database)
    documents = DocumentService(database)
    summaries = SummariesService(database)
    study = StudyService(database)

    @asynccontextmanager
    async def lifespan(app):
        watchdog = asyncio.create_task(camera.watchdog())
        try:
            yield
        finally:
            watchdog.cancel()
            with suppress(asyncio.CancelledError):
                await watchdog
            await camera.close()
            await voice.aclose()

    app = FastAPI(title="Gesture Slide HCI", lifespan=lifespan)
    app.state.camera = camera
    app.state.voice = voice
    app.state.db = database
    app.state.auth = auth
    app.state.preferences = preferences
    app.state.notes = notes
    app.state.documents = documents
    app.state.summaries = summaries
    app.state.study = study

    def current_user(request: Request) -> dict | None:
        return auth.get_current_user(request.cookies.get(SESSION_COOKIE_NAME))

    def required_user(request: Request) -> dict:
        return auth.require_user(request.cookies.get(SESSION_COOKIE_NAME))

    @app.middleware("http")
    async def local_api_only(request: Request, call_next):
        # Camera vật lý local: không cho một trang web khác gọi lệnh thay đổi trạng thái hoặc bật camera.
        host = request.url.hostname
        if host not in ("127.0.0.1", "localhost", "::1", "testserver"):
            return JSONResponse({"detail": "Chỉ sử dụng ứng dụng qua localhost."}, status_code=403)
        if request.url.path.startswith("/api/") and request.method in ("POST", "PUT", "PATCH", "DELETE"):
            origin = request.headers.get("origin")
            if origin and origin != f"{request.url.scheme}://{request.headers.get('host')}":
                return JSONResponse({"detail": "Origin không hợp lệ."}, status_code=403)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        if request.url.path.startswith("/api/") or request.url.path == "/":
            response.headers["Cache-Control"] = "no-store"
        elif request.url.path.startswith("/static/") and not request.url.path.startswith("/static/vendor/"):
            response.headers["Cache-Control"] = "no-cache"
        return response

    @app.get("/")
    def index():
        return FileResponse(ROOT / "Frontend" / "index.html")

    @app.get("/favicon.ico", include_in_schema=False)
    def favicon():
        return Response(
            content=FAVICON_SVG,
            media_type="image/svg+xml",
            headers={"Cache-Control": "public, max-age=86400"},
        )

    @app.get("/api/health")
    def health():
        return {"ok": True, "mode": "local-camera", "model_ready": (ROOT / "AI/models/hand_landmarker.task").is_file()}

    @app.post("/api/auth/register", status_code=201)
    def register(body: RegisterRequest):
        user = auth.register(body.username, body.password, body.display_name)
        return {"user": user}

    @app.post("/api/auth/login")
    def login(body: LoginRequest, response: Response):
        result = auth.login(body.username, body.password, remember_me=body.remember_me)
        max_age = int(result["ttl_seconds"]) if result["remember_me"] else None
        response.set_cookie(
            key=SESSION_COOKIE_NAME,
            value=result["token"],
            max_age=max_age,
            httponly=True,
            samesite="lax",
            path="/",
        )
        return {"user": result["user"], "remember_me": result["remember_me"]}

    @app.post("/api/auth/logout")
    async def logout(request: Request, response: Response):
        token = request.cookies.get(SESSION_COOKIE_NAME)
        user = auth.get_current_user(token)
        auth.logout(token)
        if user is not None:
            await camera.reset_preferences_for_user(user["id"])
        response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")
        return {"ok": True}

    @app.get("/api/auth/me")
    def me(request: Request):
        user = current_user(request)
        return {"authenticated": user is not None, "user": user}

    @app.get("/api/me/preferences")
    def get_preferences(request: Request):
        user = current_user(request)
        return preferences.get_for_user(user["id"] if user else None)

    @app.put("/api/me/preferences")
    async def update_preferences(body: PreferencesUpdateRequest, request: Request):
        user = required_user(request)
        raw_updates = body.model_dump(exclude_unset=True)
        updated = preferences.update_for_user(user["id"], raw_updates)
        await camera.apply_preferences_for_user(user["id"], updated)
        if raw_updates.get("clear_calibration") or (
            "calibration_profile" in raw_updates and raw_updates["calibration_profile"] is None
        ):
            await camera.apply_calibration_for_user(user["id"], None, clear=True)
        elif isinstance(raw_updates.get("calibration_profile"), dict):
            await camera.apply_calibration_for_user(user["id"], updated.get("calibration_profile"))
        return updated

    @app.post("/api/me/preferences/reset")
    async def reset_preferences(request: Request):
        user = required_user(request)
        reset_prefs = preferences.reset_for_user(user["id"])
        await camera.apply_preferences_for_user(user["id"], reset_prefs)
        await camera.apply_calibration_for_user(user["id"], None, clear=True)
        return reset_prefs

    @app.get("/api/me/documents")
    def list_documents(request: Request):
        user = required_user(request)
        return {"documents": documents.list_documents(user["id"])}

    @app.post("/api/me/documents", status_code=201)
    async def upload_document(
        request: Request,
        name: str = Query(default="document.pdf", max_length=255),
        page_count: int = Query(default=0, ge=0, le=50000),
    ):
        user = required_user(request)
        return await documents.save_upload_stream(
            user["id"],
            request.stream(),
            document_name=name,
            page_count=page_count,
        )

    @app.get("/api/me/documents/{document_id}/file")
    def download_document_file(document_id: str, request: Request):
        user = required_user(request)
        file_path, _ = documents.get_document_file(user["id"], document_id)
        return FileResponse(path=file_path, media_type="application/pdf")

    @app.patch("/api/me/documents/{document_id}")
    def update_document_progress(document_id: str, body: DocumentProgressRequest, request: Request):
        user = required_user(request)
        return documents.update_progress(
            user["id"],
            document_id,
            last_page=body.last_page,
            page_count=body.page_count,
        )

    @app.delete("/api/me/documents/{document_id}")
    def delete_document(document_id: str, request: Request):
        user = required_user(request)
        return documents.delete_document(user["id"], document_id)

    @app.get("/api/me/notes/{document_id}")
    def get_document_notes(document_id: str, request: Request):
        user = required_user(request)
        return notes.get_notes(user["id"], document_id)

    @app.put("/api/me/notes/{document_id}")
    def save_document_notes(document_id: str, body: SaveNotesRequest, request: Request):
        user = required_user(request)
        return notes.save_notes(
            user["id"],
            document_id,
            body.pages,
            document_name=body.document_name,
            last_page=body.last_page,
        )

    @app.delete("/api/me/notes/{document_id}")
    def delete_document_notes(document_id: str, request: Request):
        user = required_user(request)
        return notes.delete_notes(user["id"], document_id)

    @app.get("/api/me/summaries/{document_id}")
    def get_document_summaries(document_id: str, request: Request):
        user = required_user(request)
        return summaries.get_summaries(user["id"], document_id)

    @app.put("/api/me/summaries/{document_id}/{page}")
    def save_document_summary_page(document_id: str, page: int, body: SaveSummaryPageRequest, request: Request):
        user = required_user(request)
        return summaries.save_page_summary(
            user["id"],
            document_id,
            page,
            bullets=body.bullets,
            summary=body.summary,
            provider=body.provider,
            latency_ms=body.latency_ms,
        )

    @app.delete("/api/me/summaries/{document_id}/{page}")
    def delete_document_summary_page(document_id: str, page: int, request: Request):
        user = required_user(request)
        return summaries.delete_page_summary(user["id"], document_id, page)

    @app.delete("/api/me/summaries/{document_id}")
    def clear_document_summaries(document_id: str, request: Request):
        user = required_user(request)
        return summaries.clear_summaries(user["id"], document_id)

    @app.post("/api/study/sessions", status_code=201)
    def start_study_session(body: StudyStartRequest, request: Request):
        user = current_user(request)
        return study.start_session(
            body.participant_id,
            condition=body.condition,
            user_id=user["id"] if user else None,
            notes=body.notes,
            consent_confirmed=body.consent_confirmed,
        )

    @app.get("/api/study/sessions")
    def list_study_sessions():
        return {"sessions": study.list_sessions()}

    @app.post("/api/study/sessions/{study_id}/events")
    def append_study_events(study_id: int, body: StudyEventsBatchRequest):
        return study.record_events(study_id, body.events)

    @app.post("/api/study/sessions/{study_id}/finish")
    def finish_study_session(study_id: int, body: StudyFinishRequest):
        return study.finish_session(
            study_id,
            completed_tasks=body.completed_tasks,
            total_tasks=body.total_tasks,
            sus_score=body.sus_score,
            sus_answers=body.sus_answers,
            active_duration_sec=body.active_duration_sec,
            fatigue_score=body.fatigue_score,
            notes=body.notes,
        )

    @app.delete("/api/study/sessions/{study_id}")
    def delete_study_session(study_id: int):
        return study.delete_session(study_id)

    @app.get("/api/study/export.csv")
    def export_study_summary_csv():
        csv_text = study.export_summary_csv()
        return Response(
            content=csv_text,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="gesture_study_summary.csv"'},
        )

    @app.get("/api/study/sessions/{study_id}/export.csv")
    def export_study_session_csv(study_id: int):
        csv_text = study.export_session_events_csv(study_id)
        return Response(
            content=csv_text,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="gesture_study_session_{study_id}.csv"'},
        )

    @app.get("/api/voice/config")
    def voice_config():
        return voice.config()

    @app.post("/api/voice/parse")
    def voice_parse(body: VoiceParseRequest):
        return {
            "ok": True,
            "provider": "browser",
            "stt_ms": 0.0,
            **parse_voice_command(body.transcript, body.require_wake_word, body.locked),
        }

    @app.post("/api/voice/command")
    async def voice_command(
        request: Request,
        provider: str = "auto",
        require_wake_word: bool = True,
        locked: bool = False,
    ):
        audio_bytes = await request.body()
        mime_type = request.headers.get("content-type", "audio/webm")
        try:
            return await voice.process_audio(
                audio_bytes,
                mime_type=mime_type,
                provider=provider,
                require_wake_word=require_wake_word,
                locked=locked,
            )
        except VoiceValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except VoiceUnavailableError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except VoiceProviderError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=502, detail=f"Không kết nối được dịch vụ giọng nói: {exc}") from exc

    @app.post("/api/voice/summarize")
    async def voice_summarize(body: VoiceSummarizeRequest):
        try:
            return await voice.summarize_text(body.text, page=body.page, provider=body.provider)
        except VoiceValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/camera/start")
    async def start(body: StartRequest, request: Request):
        user = current_user(request)
        user_id = user["id"] if user else None
        user_prefs = preferences.get_for_user(user_id)
        return await camera.start(
            str(body.client_id),
            body.camera_index,
            preferences=user_prefs,
            user_id=user_id,
            handedness=body.handedness,
        )

    @app.post("/api/camera/{session_id}/handedness")
    async def session_handedness(session_id: str, body: HandednessRequest):
        return await camera.set_handedness(session_id, body.handedness)

    @app.get("/api/camera/{session_id}/status")
    def status(session_id: str):
        return camera.status(session_id)

    @app.post("/api/camera/{session_id}/interaction")
    async def interaction(session_id: str, body: InteractionRequest):
        return await camera.set_interaction(session_id, body.mode, body.context, body.revision)

    @app.post("/api/camera/{session_id}/lock")
    async def lock(session_id: str, body: LockRequest):
        return await camera.set_locked(session_id, body.locked)

    @app.post("/api/camera/{session_id}/preferences")
    async def session_preferences(session_id: str, body: SessionPreferencesRequest):
        clean = preferences.validate_updates(body.model_dump(exclude_none=True))
        return await camera.apply_session_preferences(session_id, clean)

    @app.post("/api/camera/{session_id}/calibration/start")
    async def calibration_start(session_id: str):
        return await camera.start_calibration(session_id)

    @app.post("/api/camera/{session_id}/calibration/cancel")
    async def calibration_cancel(session_id: str):
        return await camera.cancel_calibration(session_id)

    @app.post("/api/camera/{session_id}/calibration/profile")
    async def calibration_profile(session_id: str, body: CalibrationProfileRequest):
        payload = {k: v for k, v in body.model_dump().items() if v is not None}
        return await camera.apply_calibration_profile(session_id, payload)

    @app.post("/api/camera/{session_id}/calibration/reset")
    async def calibration_reset(session_id: str):
        return await camera.reset_calibration(session_id)

    @app.get("/api/camera/{session_id}/calibration")
    def calibration_get(session_id: str):
        return camera.get_calibration(session_id)

    @app.post("/api/camera/{session_id}/heartbeat")
    async def heartbeat(session_id: str):
        return camera.heartbeat(session_id)

    @app.post("/api/camera/{session_id}/stop")
    async def stop(session_id: str):
        return await camera.stop(session_id)

    @app.get("/api/camera/{session_id}/preview")
    async def preview(session_id: str, request: Request):
        camera.check(session_id)

        async def frames():
            sequence = 0
            while camera.session_id == session_id:
                if await request.is_disconnected():
                    break
                new_sequence, jpeg, state = await asyncio.to_thread(camera.runtime.wait_frame, sequence)
                # Kiểm tra lại sau await để không đưa frame phiên mới vào stream cũ.
                if camera.session_id != session_id or state in ("stopped", "error", "stopping"):
                    break
                if jpeg is not None and new_sequence > sequence:
                    sequence = new_sequence
                    yield (b"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: "
                           + str(len(jpeg)).encode() + b"\r\n\r\n" + jpeg + b"\r\n")
        return StreamingResponse(frames(), media_type="multipart/x-mixed-replace; boundary=frame")

    @app.websocket("/ws/gesture/{session_id}")
    async def gesture_ws(websocket: WebSocket, session_id: str):
        if camera.session_id != session_id:
            await websocket.close(code=4004, reason="Phiên không hợp lệ hoặc đã hết hạn.")
            return
        await websocket.accept()
        loop = asyncio.get_running_loop()
        queue, unsubscribe = camera.subscribe_gestures(loop)
        try:
            while camera.session_id == session_id:
                try:
                    event, created_at = await asyncio.wait_for(queue.get(), timeout=2.0)
                    if camera.session_id != session_id:
                        break
                    if time.monotonic() - created_at > 0.15:
                        continue
                    await websocket.send_json(event)
                except asyncio.TimeoutError:
                    if camera.session_id != session_id:
                        break
                    await websocket.send_json({"type": "ping", "session_id": session_id})
        except WebSocketDisconnect:
            pass
        except Exception:
            pass
        finally:
            unsubscribe()

    app.mount("/static", StaticFiles(directory=ROOT / "Frontend"), name="static")
    return app


app = create_app()
