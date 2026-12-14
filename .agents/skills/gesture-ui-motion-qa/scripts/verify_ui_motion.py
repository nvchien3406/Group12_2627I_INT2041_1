"""Automated UI & 60fps Animation QA verification for Gesture Slide HCI."""
from __future__ import annotations

from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[4]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

FORBIDDEN_KEYFRAME_PROPS = {"top", "left", "right", "bottom", "width", "height", "margin", "padding"}


def fail(msg: str) -> None:
    print(f"  FAIL: {msg}")


def ok(msg: str) -> None:
    print(f"  PASS: {msg}")


def check_css_keyframes_and_themes() -> bool:
    print("\n[UI/Motion 1/4] GPU-safe @keyframes & Dual-Theme tokens")
    css = (ROOT / "Frontend/styles.css").read_text(encoding="utf-8")
    # Parse @keyframes blocks safely
    keyframes = list(re.finditer(r"@keyframes\s+([A-Za-z0-9_-]+)\s*\{", css))
    if not keyframes:
        fail("No @keyframes defined in Frontend/styles.css")
        return False

    for kf in keyframes:
        name = kf.group(1)
        depth = 1
        pos = kf.end()
        while pos < len(css) and depth > 0:
            if css[pos] == "{":
                depth += 1
            elif css[pos] == "}":
                depth -= 1
            pos += 1
        body = css[kf.end():pos - 1]
        props = set(re.findall(r"(?:^|[;{])\s*([a-z-]+)\s*:", body))
        bad = sorted(props & FORBIDDEN_KEYFRAME_PROPS)
        if bad:
            fail(f"@keyframes {name} animates layout-thrashing properties: {bad}")
            return False

    required_patterns = [
        (":root", r":root\s*\{"),
        ("Light theme tokens", r'\[data-theme="light"\]'),
        ("Camera-live motion throttle", r"body\.camera-live\s+\.hero-beams"),
        ("Reduced motion media query", r"@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)"),
        ("Cursor spotlight rule", r"\[data-spotlight\]"),
        ("Sliding nav pill", r"\.nav-pill-indicator"),
    ]
    for label, pat in required_patterns:
        if not re.search(pat, css):
            fail(f"Missing CSS rule ({label}) in Frontend/styles.css")
            return False

    ok(f"{len(keyframes)} GPU-composited @keyframes & all theme/motion guards verified")
    return True


def check_html_structure() -> bool:
    print("\n[UI/Motion 2/4] Multi-view HTML structure, SVG favicon & Command Palette")
    html = (ROOT / "Frontend/index.html").read_text(encoding="utf-8")
    for required_view in ("overview", "workspace", "library", "notes", "guide"):
        if f'data-view-panel="{required_view}"' not in html:
            fail(f"Missing view panel '{required_view}' in Frontend/index.html")
            return False
    story_count = len(re.findall(r'class="story-screen\b', html))
    if story_count < 6:
        fail(f"Expected >= 6 Scroll-Story screens in overview, found {story_count}")
        return False
    if 'id="commandDialog"' not in html:
        fail("Missing Ctrl+K Command Palette (#commandDialog)")
        return False
    if 'rel="icon"' not in html or "/favicon.ico" not in html:
        fail("Missing SVG favicon link in <head>")
        return False
    ok(f"5 views, {story_count} story screens, #commandDialog, and favicon verified")
    return True


def check_node_ui_tests() -> bool:
    print("\n[UI/Motion 3/4] Node UI Shell & Motion unit suite")
    res = subprocess.run(
        ["node", "tests/frontend/ui_shell_and_motion.test.mjs"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    print(res.stdout.strip())
    if res.returncode != 0:
        fail(f"ui_shell_and_motion.test.mjs failed:\n{res.stderr.strip()}")
        return False
    ok("Node UI shell & motion assertions passed")
    return True


def check_live_assets_and_favicon() -> bool:
    print("\n[UI/Motion 4/4] FastAPI live assets, SVG favicon & Cache-Control check")
    from fastapi.testclient import TestClient
    from Backend.database import Database
    from Backend.main import create_app

    with tempfile.TemporaryDirectory() as tmp:
        app = create_app(db=Database(Path(tmp) / "ui_qa.db"))
        with TestClient(app) as client:
            r_fav = client.get("/favicon.ico")
            if r_fav.status_code != 200 or "svg" not in r_fav.headers.get("content-type", ""):
                fail(f"/favicon.ico expected 200 image/svg+xml, got {r_fav.status_code} {r_fav.headers.get('content-type')}")
                return False
            r_home = client.get("/")
            r_shell = client.get("/static/ui_shell.js")
            if r_home.status_code != 200 or r_home.headers.get("cache-control") != "no-store":
                fail(f"/ cache check failed: {r_home.status_code} {r_home.headers.get('cache-control')}")
                return False
            if r_shell.status_code != 200 or r_shell.headers.get("cache-control") != "no-cache":
                fail(f"/static/ui_shell.js check failed: {r_shell.status_code} {r_shell.headers.get('cache-control')}")
                return False
    ok("/favicon.ico SVG (200), /, and /static/ui_shell.js verified")
    return True


def main() -> None:
    results = [
        check_css_keyframes_and_themes(),
        check_html_structure(),
        check_node_ui_tests(),
        check_live_assets_and_favicon(),
    ]
    passed = sum(1 for r in results if r)
    print(f"\n=== UI & MOTION QA SUMMARY: {passed}/{len(results)} checks passed ===")
    if passed != len(results):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
