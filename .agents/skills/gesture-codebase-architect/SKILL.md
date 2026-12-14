---
name: gesture-codebase-architect
description: >-
  Enforces 4-layer architectural boundaries, acyclic imports, DOM/view wiring
  integrity, and modular growth rules for Gesture Slide HCI. Use before or after
  adding views, controllers, AI engines, or Backend modules to keep the codebase
  clean and maintainable.
---

# Gesture Slide Codebase Architecture & Flow Guard

Use this skill whenever designing new modules, refactoring Frontend shells/controllers, or auditing codebase health across `AI/`, `Backend/`, and `Frontend/`.

## 4-Layer Architecture & Dependency Rules

1. **`AI/` (Pure CV / Signal / FSM Engines — Zero Web Framework Imports):**
   - Contains `AI/hand_tracker.py`, `AI/note_engine.py`, `AI/calibration.py`, `AI/gestures/*`, `AI/touchpad/*`, `AI/filters/*`.
   - **Rule:** Never import `Backend.*` or `fastapi.*`.
2. **`Backend/` (FastAPI API, SQLite Persistence & Camera/Voice Services):**
   - `Backend/database.py`, `auth.py`, `preferences.py`, `documents.py`, `notes.py`, `voice.py`, `service.py`, `camera/runtime.py`, `main.py`.
   - **Rule:** `Backend/camera/runtime.py` integrates `AI/*`; `Backend/main.py` wires HTTP/WebSocket routes with local origin + CSRF checks and `Cache-Control` headers.
3. **`Frontend/` Core Controllers & Stores (Headless / Single-Domain):**
   - `pdf_viewer.js`, `camera_client.js`, `scroll_renderer.js`, `annotation_store.js`, `note_controller.js`, `voice_controller.js`, `summary_store.js`, `account_client.js`.
   - **Rule:** Never import `app.js` or `ui_shell.js`.
4. **`Frontend/ui_shell.js` & `Frontend/app.js` (Presentation Shell + Orchestrator):**
   - `Frontend/ui_shell.js`: Pure multi-view navigation, Scroll-Story, Command Palette (`Ctrl+K`), Camera PiP, Library filters, Notes Hub & Voice Guide. Communicates strictly via injected callbacks (`UiShell(callbacks)`) — **never** imports domain controllers or calls `fetch()`.
   - `Frontend/app.js`: Single orchestrator connecting `ui_shell.js` and all 8 core controllers. Always activates `#viewWorkspace` before opening PDFs so `#pdfStage` never measures `0x0`.

## Automated Audit Command

Run the codebase architecture audit script after edits:

```powershell
.venv\Scripts\python.exe .agents\skills\gesture-codebase-architect\scripts\audit_codebase.py
```

Verify exit code `0` (`5/5 checks passed`).
