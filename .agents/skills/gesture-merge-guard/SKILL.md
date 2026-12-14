---
name: gesture-merge-guard
description: >-
  Guides multi-branch Git merge coordination, conflict resolution, and automated
  zero-loss verification for Gesture Slide HCI. Use whenever merging branches,
  handling Git conflicts, integrating teammate PRs/branches, or auditing the
  codebase after a merge to ensure zero lost features and clean runtime parity.
---

# Gesture Slide Merge Control & Zero-Loss Guard

Use this skill for **every** Git merge, branch integration, or post-merge regression audit across `main`, teammate feature branches, and hotfixes. Never finalize or push a merge based solely on `git merge` succeeding or tests partially passing — run all 5 phases below in order.

## 5-Phase Merge Protocol

### Phase 1: Branch & Conflict Surface Mapping
1. Fetch latest remote state (`git fetch --all --prune`) and inspect the commit DAG (`git log --all --oneline --graph --decorate -n 25`).
2. Never blindly merge legacy/obsolete prototype branches (e.g. `origin/app` Node.js prototype from `6b97763`) — confirm each source branch's base commit and intended scope first.
3. Compute overlapping modified files across every active branch pair before resolving conflicts:
   `git diff --name-only <base>..<branch>`
   Classify every overlapping file: `Frontend/app.js`, `Frontend/index.html`, `Frontend/styles.css`, `Backend/main.py`, `Backend/camera/runtime.py`, `AI/gestures/meta_fsm.py`, etc.

### Phase 2: Cross-Branch Semantic Contract Checklist
Whenever 2+ streams touch shared modules, explicitly audit these semantic integration points:
1. **ES Module Cache-Busting & HTTP Headers (`Frontend/` & `Backend/main.py`)**:
   - Every local relative import (`./*.js?v=...`) across **all** files in `Frontend/` (especially `Frontend/note_controller.js`, `Frontend/app.js`) MUST use the **exact same `?v=<token>` query string** as `Frontend/index.html` (`styles.css?v=...`, `app.js?v=...`). A stale un-versioned sub-import causes browsers with older cached modules to throw `SyntaxError` and crash `app.js` completely!
   - `Backend/main.py` middleware must send `Cache-Control: no-store` on `/` and `/api/*` and `Cache-Control: no-cache` on non-vendor `/static/*` assets.
2. **Preferences vs Calibration Precedence (`Backend/camera/runtime.py`, `Frontend/app.js`)**:
   - Server-stored user preferences (`pinch_on`, `scroll_gain`, `scroll_deadzone`, `swipe_min_dx`, `handedness`) must take precedence over stale guest `localStorage` calibration profiles (`gesture-calibration-v1`), and `reset_calibration()` must preserve custom logged-in preferences until reset/logout.
3. **Annotation Schema Parity (`Frontend/annotation_store.js` <-> `Backend/notes.py`)**:
   - `NotesService._validate_stroke` must validate and preserve `tool` (`pen`, `highlight`, `text`), `alpha`, `text`, and accept stroke widths up to `48` (`MAX_STROKE_WIDTH = 48.0`), matching `AnnotationStore.validStroke`.
4. **Meta-FSM Disjointness (`AI/gestures/meta_fsm.py` & `tests/ai/meta_pose_samples.json`)**:
   - `FIST`, `THUMBS_UP`, `VOICE_CALL`, `two_finger`, `pinch_closed`, and `open_palm` must remain strictly disjoint across recorded pose samples.
5. **Dependencies (`requirements.txt`)**:
   - Every third-party package imported in `AI/`, `Backend/`, or `run.py` must be listed in `requirements.txt`.

### Phase 3: Automated 9-Gate Merge Audit
Run the zero-loss merge audit script naming all source branches/commits being integrated (or let it auto-inspect parents of a merge commit):

```powershell
.venv\Scripts\python.exe .agents/skills/gesture-merge-guard/scripts/audit_merge.py --refs <branch_or_sha_1> <branch_or_sha_2> ...
```

Example for `main` integrating `fix/gesture-mode-switching`, `feat/danh-continuous-scroll-highlight`, and `bao`:

```powershell
.venv\Scripts\python.exe .agents/skills/gesture-merge-guard/scripts/audit_merge.py --refs origin/fix/gesture-mode-switching origin/feat/danh-continuous-scroll-highlight origin/bao
```

The script enforces **9 hard gates** (must exit `0`):
1. Zero Git conflict markers + Python (`py_compile`) + Node (`node --check`) syntax checks.
2. Zero lost files relative to all source refs.
3. FastAPI `@app.*` route superset parity.
4. HTML DOM `id` superset parity + every `$("...")` lookup in `app.js` exists in `index.html`.
5. CSS `.class` selector superset parity in `Frontend/styles.css`.
6. ES import/export integrity, controller method resolution, and uniform `?v=...` cache-busting token across all `Frontend/*.js`.
7. Python `def`/`class` superset parity + `requirements.txt` dependency coverage.
8. Secret & runtime artifact safety (`.env`, `data/`, `*.db*` untracked & ignored, zero raw API keys).
9. Live cross-branch semantic contracts (`NotesService`, `CameraRuntime` pref/cal precedence, `MetaControlFSM` disjointness, `Cache-Control` headers).

### Phase 4: Multi-Layer Verification & Live Server Smoke Check
1. Run the multi-layer verification harness (`pytest`, all `node --check`, all `tests/frontend/*.mjs`, synthetic E2E):
   ```powershell
   .venv\Scripts\python.exe .agents\skills\gesture-feature-verify\scripts\verify_all.py
   ```
2. Verify `run.py` boots cleanly without errors and serves `/` + all static ES modules (or run a quick browser/HTTP check).

### Phase 5: Clean Tree, Secret Check & Push
1. Check `git diff --check` and `git status -s` to ensure zero whitespace errors, leftover temp files, tracked DBs, or `.env` leaks.
2. Never overwrite or force-push teammates' feature branches (`origin/bao`, `origin/fix/*`). Commit and push cleanly to the target integration branch (`main`), then confirm `git pull origin main` is up to date.
