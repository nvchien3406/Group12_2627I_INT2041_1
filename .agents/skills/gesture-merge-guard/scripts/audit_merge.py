"""Automated 9-gate zero-loss merge guard for Gesture Slide HCI."""
from __future__ import annotations

import argparse
import ast
import json
from pathlib import Path
import py_compile
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[4]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

# Intentional historical symbol replacements (e.g. legacy HUD helper replaced in eac2637)
DEFAULT_ALLOWED_REMOVED_PY = {
    ("AI/touchpad/hud.py", "_draw_top_bar"),
}

PKG_IMPORT_MAP = {
    "cv2": "opencv-contrib-python",
    "fastapi": "fastapi",
    "httpx": "httpx",
    "mediapipe": "mediapipe",
    "numpy": "numpy",
    "pydantic": "fastapi",
    "starlette": "fastapi",
    "uvicorn": "uvicorn",
}

SECRET_PATTERNS = [
    ("Gemini API Key", re.compile(r"AIza[0-9A-Za-z_-]{20,}")),
    ("Groq API Key", re.compile(r"gsk_[0-9A-Za-z]{20,}")),
    ("OpenAI-style Key", re.compile(r"\bsk-[A-Za-z0-9]{20,}\b")),
]


def git(*args: str, check: bool = True) -> str:
    res = subprocess.run(
        ["git", *args],
        cwd=ROOT,
        text=True,
        encoding="utf-8",
        errors="replace",
        capture_output=True,
    )
    if check and res.returncode != 0:
        raise RuntimeError(f"git {' '.join(args)} failed: {res.stderr.strip()}")
    return res.stdout


def git_show(ref: str, rel_path: str) -> str:
    return git("show", f"{ref}:{rel_path}")


def read_worktree(rel_path: str) -> str:
    return (ROOT / rel_path).read_text(encoding="utf-8")


def gate_header(num: int, title: str) -> None:
    print(f"\n[Gate {num}/9] {title}")


def gate_fail(msg: str) -> None:
    print(f"  FAIL: {msg}")


def gate_ok(msg: str) -> None:
    print(f"  PASS: {msg}")


def resolve_default_refs() -> list[str]:
    parents = git("rev-list", "--parents", "-n", "1", "HEAD").strip().split()
    if len(parents) > 2:
        return parents[1:]
    raise SystemExit(
        "HEAD is not a multi-parent merge commit. Pass explicit source refs via --refs <ref1> <ref2> ..."
    )


def gate_1_conflicts_and_syntax() -> bool:
    gate_header(1, "Conflict markers & Python/JS syntax checks")
    conflict_re = re.compile(r"^(<{7}(?:\s|$)|={7}$|>{7}(?:\s|$))", re.M)
    bad_markers: list[str] = []
    tracked = [f for f in git("ls-files").splitlines() if f]
    extras = [
        str(p.relative_to(ROOT)).replace("\\", "/")
        for p in (ROOT / ".agents").rglob("*")
        if p.is_file()
    ]
    seen = set()
    for rel in tracked + extras:
        if rel in seen or "/vendor/" in rel or rel.endswith((".png", ".jpg", ".pdf", ".task", ".wasm", ".ttf", ".woff2", ".bin")):
            continue
        seen.add(rel)
        if rel == ".agents/skills/gesture-merge-guard/scripts/audit_merge.py":
            continue
        p = ROOT / rel
        if not p.is_file():
            continue
        try:
            text = p.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        if conflict_re.search(text):
            bad_markers.append(rel)

    if bad_markers:
        gate_fail(f"Git conflict markers found in: {bad_markers}")
        return False

    py_files = [ROOT / "run.py", *sorted((ROOT / "AI").rglob("*.py")), *sorted((ROOT / "Backend").rglob("*.py"))]
    for pyf in py_files:
        try:
            py_compile.compile(str(pyf), doraise=True)
        except py_compile.PyCompileError as exc:
            gate_fail(f"py_compile error in {pyf.relative_to(ROOT)}: {exc}")
            return False

    js_files = sorted((ROOT / "Frontend").glob("*.js"))
    for jsf in js_files:
        res = subprocess.run(["node", "--check", str(jsf)], cwd=ROOT, capture_output=True, text=True)
        if res.returncode != 0:
            gate_fail(f"node --check failed in {jsf.name}: {res.stderr.strip()}")
            return False

    gate_ok(f"0 conflict markers; {len(py_files)} Python files & {len(js_files)} JS files syntax OK")
    return True


def gate_2_file_inventory(refs: list[str], allow_missing_files: set[str]) -> bool:
    gate_header(2, "Zero-loss file inventory against source refs")
    ok = True
    for ref in refs:
        ref_files = {f for f in git("ls-tree", "-r", "--name-only", ref).splitlines() if f}
        missing = sorted(f for f in ref_files if not (ROOT / f).exists() and f not in allow_missing_files)
        if missing:
            gate_fail(f"Files present in {ref} missing from workspace: {missing}")
            ok = False
    if ok:
        gate_ok(f"All files from {len(refs)} source refs present in workspace")
    return ok


def extract_routes(main_py_text: str) -> set[tuple[str, str]]:
    return set(re.findall(r'@app\.(get|post|put|patch|delete|websocket)\(\s*["\']([^"\']+)["\']', main_py_text))


def gate_3_fastapi_routes(refs: list[str]) -> bool:
    gate_header(3, "FastAPI endpoint route superset parity")
    head_routes = extract_routes(read_worktree("Backend/main.py"))
    ok = True
    for ref in refs:
        ref_routes = extract_routes(git_show(ref, "Backend/main.py"))
        missing = sorted(ref_routes - head_routes)
        if missing:
            gate_fail(f"Routes from {ref} missing in Backend/main.py: {missing}")
            ok = False
    if ok:
        gate_ok(f"{len(head_routes)} routes active; all source branch routes preserved")
    return ok


def gate_4_dom_ids(refs: list[str]) -> bool:
    gate_header(4, "HTML DOM ID parity & app.js selector binding check")
    html = read_worktree("Frontend/index.html")
    head_ids = set(re.findall(r'id="([^"]+)"', html))
    ok = True
    for ref in refs:
        ref_html = git_show(ref, "Frontend/index.html")
        ref_ids = set(re.findall(r'id="([^"]+)"', ref_html))
        missing = sorted(ref_ids - head_ids)
        if missing:
            gate_fail(f"DOM IDs from {ref} missing in Frontend/index.html: {missing}")
            ok = False

    app_js = read_worktree("Frontend/app.js")
    js_ids = set(re.findall(r'\$\(\s*["\']([^"\']+)["\']\s*\)', app_js))
    orphan_js = sorted(js_ids - head_ids)
    if orphan_js:
        gate_fail(f"app.js $() lookups missing from Frontend/index.html: {orphan_js}")
        ok = False

    if ok:
        gate_ok(f"{len(head_ids)} HTML IDs & {len(js_ids)} app.js bindings verified")
    return ok


def gate_5_css_classes(refs: list[str]) -> bool:
    gate_header(5, "CSS class selector parity in Frontend/styles.css")
    head_css = set(re.findall(r"\.([A-Za-z_][A-Za-z0-9_-]*)", read_worktree("Frontend/styles.css")))
    ok = True
    for ref in refs:
        ref_css = set(re.findall(r"\.([A-Za-z_][A-Za-z0-9_-]*)", git_show(ref, "Frontend/styles.css")))
        missing = sorted(ref_css - head_css)
        if missing:
            gate_fail(f"CSS classes from {ref} missing in Frontend/styles.css: {missing}")
            ok = False
    if ok:
        gate_ok(f"{len(head_css)} CSS classes preserved across all source refs")
    return ok


def gate_6_frontend_esm_and_cache(refs: list[str]) -> bool:
    gate_header(6, "Frontend ES import/export, controller methods & uniform ?v= cache token")
    html = read_worktree("Frontend/index.html")
    css_m = re.search(r"/static/styles\.css\?v=([A-Za-z0-9._-]+)", html)
    app_m = re.search(r"/static/app\.js\?v=([A-Za-z0-9._-]+)", html)
    if not css_m or not app_m or css_m.group(1) != app_m.group(1):
        gate_fail(f"Inconsistent version query in index.html: styles={css_m and css_m.group(1)}, app={app_m and app_m.group(1)}")
        return False
    version = app_m.group(1)
    ok = True

    js_files = sorted((ROOT / "Frontend").glob("*.js"))
    for jsf in js_files:
        text = jsf.read_text(encoding="utf-8")
        # 1. Check uniform ?v=<version> on all relative ./ imports
        for m in re.finditer(r"""\bfrom\s+(['"])(\./[^'"?]+\.js)(?:\?v=([A-Za-z0-9._-]+))?\1""", text):
            if m.group(3) != version:
                gate_fail(f"{jsf.name}: relative import '{m.group(2)}' has ?v={m.group(3)!r}, expected '?v={version}'")
                ok = False
        # 2. Check named imports exist as exports in target file
        for m in re.finditer(r"""import\s*\{([^}]+)\}\s*from\s*['"](\./[^'"?]+)(?:\?[^'"]*)?['"]""", text):
            names = [n.strip().split(" as ")[0].strip() for n in m.group(1).split(",") if n.strip()]
            target = (jsf.parent / m.group(2)).read_text(encoding="utf-8")
            for sym in names:
                if not re.search(rf"\bexport\s+(?:async\s+)?(?:function|class|const|let|var)\s+{re.escape(sym)}\b", target):
                    gate_fail(f"{jsf.name}: imported symbol '{sym}' not exported by {m.group(2)}")
                    ok = False

    # 3. Check top-level JS functions/classes across all source refs aren't lost
    def extract_js_defs(js_text: str) -> set[str]:
        return set(re.findall(r"(?:export\s+)?(?:async\s+)?(?:function|class)\s+([A-Za-z_][A-Za-z0-9_]*)", js_text))

    for ref in refs:
        ref_js = [f for f in git("ls-tree", "-r", "--name-only", ref).splitlines() if f.startswith("Frontend/") and f.endswith(".js") and "/vendor/" not in f]
        for f in ref_js:
            missing_defs = sorted(extract_js_defs(git_show(ref, f)) - extract_js_defs(read_worktree(f)))
            if missing_defs:
                gate_fail(f"{f}: top-level JS symbols from {ref} missing: {missing_defs}")
                ok = False

    # 4. Check method calls on controller instances in Frontend/app.js
    app_js = read_worktree("Frontend/app.js")
    controllers = {
        "viewer": "Frontend/pdf_viewer.js",
        "camera": "Frontend/camera_client.js",
        "notes": "Frontend/note_controller.js",
        "annotations": "Frontend/annotation_store.js",
        "summaries": "Frontend/summary_store.js",
        "voice": "Frontend/voice_controller.js",
        "account": "Frontend/account_client.js",
        "touchpadScroll": "Frontend/scroll_renderer.js",
    }
    for var_name, target_rel in controllers.items():
        target_src = read_worktree(target_rel)
        calls = sorted(set(re.findall(rf"\b{var_name}\.([A-Za-z_][A-Za-z0-9_]*)\s*\(", app_js)))
        missing_methods = [
            c for c in calls
            if not re.search(rf"(?:async\s+)?{re.escape(c)}\s*\(", target_src)
            and not re.search(rf"this\.{re.escape(c)}\s*=", target_src)
        ]
        if missing_methods:
            gate_fail(f"app.js calls missing methods on {var_name} ({target_rel}): {missing_methods}")
            ok = False

    if ok:
        gate_ok(f"All {len(js_files)} Frontend JS modules aligned at ?v={version}, exports & methods valid")
    return ok


def gate_7_python_symbols_and_deps(refs: list[str], allow_removed_py: set[tuple[str, str]]) -> bool:
    gate_header(7, "Python def/class superset parity & requirements.txt dependency coverage")
    ok = True

    def py_defs(text: str) -> set[str]:
        return set(re.findall(r"^\s*(?:async\s+)?(?:def|class)\s+([A-Za-z_][A-Za-z0-9_]*)", text, re.M))

    for ref in refs:
        ref_pys = [f for f in git("ls-tree", "-r", "--name-only", ref).splitlines() if f.endswith(".py") and (f.startswith("AI/") or f.startswith("Backend/") or f == "run.py")]
        for f in ref_pys:
            missing = sorted(
                sym for sym in (py_defs(git_show(ref, f)) - py_defs(read_worktree(f)))
                if (f, sym) not in allow_removed_py
            )
            if missing:
                gate_fail(f"{f}: Python symbols from {ref} missing: {missing}")
                ok = False

    # Verify all third-party imports in AI/, Backend/, run.py appear in requirements.txt
    stdlib = sys.stdlib_module_names
    imported_pkgs: set[str] = set()
    targets = [ROOT / "run.py", *sorted((ROOT / "AI").rglob("*.py")), *sorted((ROOT / "Backend").rglob("*.py"))]
    for p in targets:
        tree = ast.parse(p.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    top = alias.name.split(".")[0]
                    if top not in stdlib and top not in ("AI", "Backend"):
                        imported_pkgs.add(PKG_IMPORT_MAP.get(top, top))
            elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                top = node.module.split(".")[0]
                if top not in stdlib and top not in ("AI", "Backend"):
                    imported_pkgs.add(PKG_IMPORT_MAP.get(top, top))

    req_text = read_worktree("requirements.txt").lower()
    req_names = {
        re.split(r"[<>=!~;\s]", line.strip().lower())[0]
        for line in req_text.splitlines()
        if line.strip() and not line.strip().startswith("#")
    }
    missing_reqs = sorted(pkg for pkg in imported_pkgs if pkg.lower() not in req_names)
    if missing_reqs:
        gate_fail(f"Third-party packages missing from requirements.txt: {missing_reqs}")
        ok = False

    if ok:
        gate_ok(f"All AI/Backend Python symbols preserved; dependencies covered: {sorted(imported_pkgs)}")
    return ok


def gate_8_secrets_and_artifacts() -> bool:
    gate_header(8, "Secret leak & ignored runtime artifact check")
    tracked = [f for f in git("ls-files").splitlines() if f]
    forbidden_tracked = [
        f for f in tracked
        if f == ".env" or f.startswith("data/") or f.endswith((".db", ".db-wal", ".db-shm"))
    ]
    if forbidden_tracked:
        gate_fail(f"Forbidden runtime/secret files tracked in git: {forbidden_tracked}")
        return False

    for ignore_target in (".env", "data/test.db"):
        chk = subprocess.run(["git", "check-ignore", "-q", ignore_target], cwd=ROOT)
        if chk.returncode != 0:
            gate_fail(f"'{ignore_target}' is not ignored by .gitignore")
            return False

    leaks: list[str] = []
    for rel in tracked:
        p = ROOT / rel
        if not p.is_file() or rel.endswith((".png", ".jpg", ".pdf", ".task", ".wasm", ".bin")):
            continue
        try:
            text = p.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        for label, pat in SECRET_PATTERNS:
            if pat.search(text):
                leaks.append(f"{rel} ({label})")

    if leaks:
        gate_fail(f"Potential hardcoded secrets in tracked files: {leaks}")
        return False

    gate_ok("No tracked secrets/DB artifacts; .env and data/ properly ignored")
    return True


def gate_9_semantic_contracts() -> bool:
    gate_header(9, "Cross-branch live semantic contracts")
    ok = True

    # 9a. NotesService schema parity with AnnotationStore (highlight, text, max stroke width 48)
    from Backend.database import Database
    from Backend.notes import NotesService, MAX_STROKE_WIDTH
    if MAX_STROKE_WIDTH < 48.0:
        gate_fail(f"Backend/notes.py MAX_STROKE_WIDTH={MAX_STROKE_WIDTH} < Frontend 48.0")
        ok = False
    with tempfile.TemporaryDirectory() as tmp:
        ns = NotesService(Database(Path(tmp) / "contract.db"))
        cleaned = ns.validate_pages({
            "1": [
                {"tool": "highlight", "color": "#ffe600", "width": 48, "alpha": 0.38, "points": [[10, 20], [80, 20]]},
                {"tool": "text", "text": "Contract note", "color": "#fff59d", "width": 14, "alpha": 0.96, "points": [[50, 50]]},
            ]
        })
        if cleaned["1"][0].get("tool") != "highlight" or cleaned["1"][1].get("text") != "Contract note":
            gate_fail(f"NotesService stripped highlight/text metadata: {cleaned}")
            ok = False

    # 9b. MetaControlFSM disjoint poses on real pose samples
    import numpy as np
    from AI.gestures.meta_fsm import MetaControlFSM
    samples = json.loads(read_worktree("tests/ai/meta_pose_samples.json"))
    for name, item in samples.items():
        lm = np.asarray(item["landmarks"], dtype=float)
        aspect = float(item.get("aspect", 1.0))
        flags = {
            "fist": MetaControlFSM.is_fist_pose(lm, aspect),
            "thumbs_up": MetaControlFSM.is_thumbs_up_pose(lm, aspect),
            "voice_call": MetaControlFSM.is_voice_call_pose(lm, aspect),
        }
        if sum(1 for v in flags.values() if v) > 1 or flags["voice_call"]:
            gate_fail(f"Meta pose ambiguity in sample '{name}': {flags}")
            ok = False

    # 9c. CameraRuntime preference vs calibration precedence
    from Backend.camera.runtime import CameraRuntime
    rt = CameraRuntime()
    rt.apply_preferences({"pinch_on": 0.20, "handedness": "left"})
    rt.apply_calibration_profile({"gain_multiplier": 1.25, "calibrated": True})
    if abs(rt.note_engine.pinch_on - 0.20) > 1e-6 or abs(rt.touchpad_physics.gain_multiplier - 1.25) > 1e-6:
        gate_fail(f"Calibration overwrote pinch_on preference: pinch_on={rt.note_engine.pinch_on}, gain={rt.touchpad_physics.gain_multiplier}")
        ok = False
    rt.reset_calibration()
    if abs(rt.note_engine.pinch_on - 0.20) > 1e-6 or abs(rt.touchpad_physics.gain_multiplier - 1.0) > 1e-6:
        gate_fail(f"reset_calibration lost custom pinch_on preference: pinch_on={rt.note_engine.pinch_on}")
        ok = False

    # 9d. Cache-Control headers from FastAPI middleware
    from fastapi.testclient import TestClient
    from Backend.main import create_app
    with tempfile.TemporaryDirectory() as tmp:
        app = create_app(db=Database(Path(tmp) / "http_contract.db"))
        with TestClient(app) as client:
            r_home = client.get("/")
            r_js = client.get("/static/app.js")
            r_health = client.get("/api/health")
            if r_home.headers.get("cache-control") != "no-store":
                gate_fail(f"GET / Cache-Control expected 'no-store', got {r_home.headers.get('cache-control')!r}")
                ok = False
            if r_js.headers.get("cache-control") != "no-cache":
                gate_fail(f"GET /static/app.js Cache-Control expected 'no-cache', got {r_js.headers.get('cache-control')!r}")
                ok = False
            if r_health.headers.get("cache-control") != "no-store":
                gate_fail(f"GET /api/health Cache-Control expected 'no-store', got {r_health.headers.get('cache-control')!r}")
                ok = False

    if ok:
        gate_ok("Notes schema, MetaFSM disjointness, Pref/Cal precedence, and HTTP Cache-Control contracts verified")
    return ok


def main() -> None:
    parser = argparse.ArgumentParser(description="9-gate zero-loss merge audit for Gesture Slide HCI")
    parser.add_argument("--refs", nargs="*", default=None, help="Source branch refs or SHAs to verify against workspace")
    parser.add_argument("--allow-missing-file", action="append", default=[], help="Relative path intentionally removed during merge")
    parser.add_argument("--allow-removed-py", action="append", default=[], help="path:symbol intentionally removed/replaced")
    args = parser.parse_args()

    refs = args.refs if args.refs else resolve_default_refs()
    allow_files = set(args.allow_missing_file)
    allow_py = set(DEFAULT_ALLOWED_REMOVED_PY)
    for item in args.allow_removed_py:
        if ":" in item:
            p, s = item.split(":", 1)
            allow_py.add((p.strip(), s.strip()))

    print(f"Auditing workspace against refs: {refs}")
    results = [
        gate_1_conflicts_and_syntax(),
        gate_2_file_inventory(refs, allow_files),
        gate_3_fastapi_routes(refs),
        gate_4_dom_ids(refs),
        gate_5_css_classes(refs),
        gate_6_frontend_esm_and_cache(refs),
        gate_7_python_symbols_and_deps(refs, allow_py),
        gate_8_secrets_and_artifacts(),
        gate_9_semantic_contracts(),
    ]
    passed = sum(1 for r in results if r)
    print(f"\n=== MERGE GUARD SUMMARY: {passed}/{len(results)} gates passed ===")
    if passed != len(results):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
