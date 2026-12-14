---
name: gesture-feature-verify
description: >-
  Guides end-to-end flow management and automated verification for the Gesture Slide
  HCI system. Use when adding, modifying, or verifying AI gesture/touchpad modules,
  Backend runtime/WebSocket routes, or Frontend continuous-scroll PDF and highlight
  controllers.
---

# Gesture Slide Flow Management & Self-Verification

Use this skill after any change across the AI, Backend, or Frontend layers to keep
the interaction pipeline synchronized and verify all contracts automatically.

## 3-Layer Flow Checklist

1. **AI Layer (`AI/`)**
   - **Continuous Scroll & Coasting:** `AI/touchpad/physics.py` uses distance-invariant
     Hill CD-Gain acceleration and preserves `current_velocity` during `contact_point=None`
     grace holdovers (`holdover_seconds` in `AI/touchpad/fsm.py`), cleanly handing off to
     analytical FPS-invariant inertia on `LIFT_OFF` and supporting same-direction momentum stacking.
   - **Predictive Tracking & Scale Gating:** `AI/hand_tracker.py` maintains a 4D
     constant-velocity Kalman state and palm scale gate (`scale_min_ratio..scale_max_ratio`)
     without blending or dropping rapidly moving hands.
   - **Meta-FSM:** `AI/gestures/meta_fsm.py` keeps `FIST` (`LOCKED <-> active`) and
     `THUMBS_UP` (`READ <-> HIGHLIGHT`) geometrically disjoint from Pinch, 2-Finger, and
     Open-Palm gestures, emitting bounded `dwell_progress` and enforcing cooldown.
   - **Note / Highlight Stabilization:** `AI/note_engine.py` preserves `armed` safety
     guards and applies horizontal line-lock stabilization without trapping intentional loops.
   - **5s Self-Calibration & Adaptive Gain:** `AI/calibration.py` derives median-based
     clamped profiles across 3 steps and tracks overshoot / under-scroll bursts.

2. **Backend Layer (`Backend/`)**
   - `Backend/camera/runtime.py` enforces priority order inside `_process_input`:
     `Calibration` -> `MetaControlFSM` -> `Locked Gate` -> `Highlight (note)` / `Read (touchpad + swipe)`.
   - `set_interaction` calls `meta_fsm.sync_external_mode(mode)` to prevent UI/gesture
     ping-pong transitions.
   - `_run` renders `HUDVisualizer.draw_mode_hud` matching the active `LOCKED` / `note` / `read`
     or `calibration` state (never showing Touchpad HUD inside Highlight or Locked modes).
   - `Backend/main.py` and `Backend/service.py` expose `/lock` and `/calibration/*` endpoints
     guarded by `session_id` and local origin middleware.
   - `Backend/voice.py` and `/api/voice/{config,parse,command}` routes support free
     cloud STT (`groq` Whisper, `gemini` Flash) + local Wake-Word/Lock gate cleanly.

3. **Frontend Layer (`Frontend/`)**
   - `Frontend/pdf_viewer.js` provides virtualized continuous multi-page scroll (`IntersectionObserver`)
     with per-page `textLines` extraction (no `overscrollAccumulator` page jumping).
   - `Frontend/note_controller.js` supports multi-page overlays, default yellow Multiply
     highlight (`#ffe600`, `alpha=0.38`), magnetic text-line snapping, Put-That-There voice
     sticky notes, and eraser hover preview.
   - `Frontend/annotation_store.js` exports highlights via single-path `drawSvgPath` with
     `BlendMode.Multiply` and negated SVG Y coordinates, plus sticky notes.
   - `Frontend/voice_controller.js` implements RMS VAD + `MediaRecorder` for cloud voice APIs,
     Web Speech API fallback, Push-to-Talk (`V`), and Vietnamese command parsing.
   - `Frontend/camera_client.js` and `Frontend/app.js` handle `META` (updating `mode` immediately
     for hands-free switches) and `CALIBRATION` events cleanly without context race conditions.

## Verification Command

Run the automated multi-layer verification script:

```powershell
.venv\Scripts\python.exe .agents/skills/gesture-feature-verify/scripts/verify_all.py
```

Ensure every stage passes with exit code `0` before completing work.
