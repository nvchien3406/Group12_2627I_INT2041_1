"""Automated codebase architecture, dependency boundary, and wiring audit."""
from __future__ import annotations

import ast
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[4]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

LEGACY_SHELL_FORBIDDEN_IMPORTS = {
    "pdf_viewer.js",
    "camera_client.js",
    "note_controller.js",
    "voice_controller.js",
    "account_client.js",
    "app.js",
}


def check_fail(msg: str) -> None:
    print(f"  FAIL: {msg}")


def check_pass(msg: str) -> None:
    print(f"  PASS: {msg}")


def check_1_ai_isolation() -> bool:
    print("\n[Arch 1/5] AI/ isolation (no Backend or FastAPI coupling)")
    bad: list[str] = []
    for pyf in sorted((ROOT / "AI").rglob("*.py")):
        tree = ast.parse(pyf.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            mods: list[str] = []
            if isinstance(node, ast.Import):
                mods = [a.name for a in node.names]
            elif isinstance(node, ast.ImportFrom) and node.module:
                mods = [node.module]
            for mod in mods:
                top = mod.split(".")[0]
                if top in ("Backend", "fastapi", "starlette"):
                    bad.append(f"{pyf.relative_to(ROOT)} imports {mod}")
    if bad:
        check_fail("; ".join(bad))
        return False
    check_pass("AI/ layer has zero Backend/web imports")
    return True


def check_2_frontend_boundaries_and_cycles() -> bool:
    print("\n[Arch 2/5] Frontend layering & acyclic ES module graph")
    frontend = ROOT / "Frontend"
    js_files = sorted(frontend.glob("*.js"))
    graph: dict[str, list[str]] = {}
    ok = True

    for jsf in js_files:
        text = jsf.read_text(encoding="utf-8")
        deps: list[str] = []
        for m in re.finditer(r"""\bfrom\s+['"]\.\/([^'"?]+\.js)(?:\?[^'"]*)?['"]""", text):
            deps.append(m.group(1))
        graph[jsf.name] = deps

        if jsf.name == "ui_shell.js":
            bad_deps = [d for d in deps if d in LEGACY_SHELL_FORBIDDEN_IMPORTS]
            if bad_deps:
                check_fail(f"ui_shell.js must stay pure UI shell; forbidden imports: {bad_deps}")
                ok = False
            if re.search(r"\bfetch\s*\(", text):
                check_fail("ui_shell.js must not call fetch() directly; delegate via callbacks")
                ok = False

        if jsf.name != "app.js" and "app.js" in deps:
            check_fail(f"{jsf.name} imports app.js (upward dependency forbidden)")
            ok = False

        if jsf.name != "app.js" and "ui_shell.js" in deps:
            check_fail(f"{jsf.name} imports ui_shell.js (only app.js should orchestrate ui_shell.js)")
            ok = False

    # Cycle detection (DFS)
    visiting: set[str] = set()
    visited: set[str] = set()

    def dfs(node: str, path: list[str]) -> bool:
        if node in visiting:
            check_fail(f"Circular ES import detected: {' -> '.join(path + [node])}")
            return False
        if node in visited:
            return True
        visiting.add(node)
        for nxt in graph.get(node, []):
            if not dfs(nxt, path + [node]):
                return False
        visiting.remove(node)
        visited.add(node)
        return True

    for name in graph:
        if not dfs(name, []):
            ok = False

    # Orphan module check (reachable from app.js)
    reachable: set[str] = set()
    stack = ["app.js"]
    while stack:
        cur = stack.pop()
        if cur in reachable:
            continue
        reachable.add(cur)
        stack.extend(graph.get(cur, []))
    orphans = sorted(set(graph.keys()) - reachable)
    if orphans:
        check_fail(f"Unreferenced Frontend JS modules from app.js: {orphans}")
        ok = False

    if ok:
        check_pass(f"{len(js_files)} Frontend ES modules form clean acyclic graph anchored at app.js")
    return ok


def check_3_html_ids_and_views() -> bool:
    print("\n[Arch 3/5] HTML unique IDs & multi-view routing parity")
    html = (ROOT / "Frontend/index.html").read_text(encoding="utf-8")
    all_ids = re.findall(r'\bid="([^"]+)"', html)
    dups = sorted({x for x in all_ids if all_ids.count(x) > 1})
    if dups:
        check_fail(f"Duplicate HTML IDs in index.html: {dups}")
        return False

    panels = set(re.findall(r'data-view-panel="([^"]+)"', html))
    nav_targets = set(re.findall(r'data-(?:view|nav-view|go-view)="([^"]+)"', html))
    missing_views = sorted(nav_targets - panels)
    if missing_views:
        check_fail(f"Navigation links target non-existent views: {missing_views}")
        return False

    check_pass(f"{len(all_ids)} unique IDs; {len(panels)} view panels ({sorted(panels)}) wired cleanly")
    return True


def check_4_workspace_first_pdf_invariant() -> bool:
    print("\n[Arch 4/5] Workspace visibility invariant before PDF open")
    app_js = (ROOT / "Frontend/app.js").read_text(encoding="utf-8")
    for fn_sig in ("viewer.open(file)", "viewer.openBytes(bytes"):
        idx = app_js.find(fn_sig)
        if idx == -1:
            check_fail(f"Expected {fn_sig} call missing in Frontend/app.js")
            return False
        window_before = app_js[max(0, idx - 650):idx]
        if 'activateView("workspace"' not in window_before:
            check_fail(f'{fn_sig} must call shell?.activateView("workspace", ...) immediately beforehand')
            return False
    check_pass("openPdfFile and openDocumentFromLibrary activate workspace before measuring #pdfStage")
    return True


def check_5_uniform_cache_version() -> bool:
    print("\n[Arch 5/5] Uniform cache-busting query tokens across Frontend")
    html = (ROOT / "Frontend/index.html").read_text(encoding="utf-8")
    css_v = re.search(r"/static/styles\.css\?v=([A-Za-z0-9._-]+)", html)
    app_v = re.search(r"/static/app\.js\?v=([A-Za-z0-9._-]+)", html)
    if not css_v or not app_v or css_v.group(1) != app_v.group(1):
        check_fail(f"Version mismatch in index.html: css={css_v and css_v.group(1)}, app={app_v and app_v.group(1)}")
        return False
    ver = app_v.group(1)
    for jsf in sorted((ROOT / "Frontend").glob("*.js")):
        txt = jsf.read_text(encoding="utf-8")
        for m in re.finditer(r"""\bfrom\s+(['"])(\./[^'"?]+\.js)(?:\?v=([A-Za-z0-9._-]+))?\1""", txt):
            if m.group(3) != ver:
                check_fail(f"{jsf.name}: relative import {m.group(2)} missing ?v={ver}")
                return False
    check_pass(f"All static assets & relative ES imports synchronized at ?v={ver}")
    return True


def main() -> None:
    checks = [
        check_1_ai_isolation(),
        check_2_frontend_boundaries_and_cycles(),
        check_3_html_ids_and_views(),
        check_4_workspace_first_pdf_invariant(),
        check_5_uniform_cache_version(),
    ]
    passed = sum(1 for c in checks if c)
    print(f"\n=== CODEBASE ARCHITECT SUMMARY: {passed}/{len(checks)} checks passed ===")
    if passed != len(checks):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
