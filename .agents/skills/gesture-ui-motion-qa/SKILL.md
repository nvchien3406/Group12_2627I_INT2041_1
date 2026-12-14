---
name: gesture-ui-motion-qa
description: >-
  Enforces Raycast-grade 60fps GPU-composited animations, theme tokens, accessibility
  (`prefers-reduced-motion`), multi-view UI contracts, and live asset/browser QA for
  Gesture Slide HCI. Use after modifying Frontend HTML, CSS, or `ui_shell.js`.
---

# Gesture Slide UI & Motion QA

Use this skill whenever editing `Frontend/index.html`, `Frontend/styles.css`, `Frontend/ui_shell.js`, or any visual overlay/animation component.

## Motion & Design Quality Rules

1. **Zero Layout Thrashing in `@keyframes`:**
   - Animate **only** GPU-composited or paint-light properties (`transform`, `opacity`, `filter`, `box-shadow`, `background-position`, `border-color`).
   - Never keyframe `top`, `left`, `right`, `bottom`, `width`, `height`, `margin`, or `padding`.
2. **MediaPipe & PDF.js GPU Budget Protection:**
   - Keep ambient background beam animations paused (`body.camera-live .hero-beams`, `body.presentation-mode .hero-beams { animation-play-state: paused; }`) whenever live camera inference or presentation mode is active.
   - Scope `backdrop-filter: blur(...)` to persistent chrome (navbar, floating dock, command palette, modals, summary drawer) — avoid applying expensive blur across scrolling Bento cards.
3. **Dual-Theme Tokens & Reduced Motion:**
   - Support both default Obsidian Dark (`:root`) and Soft Paper Light (`[data-theme="light"]`).
   - Always include `@media (prefers-reduced-motion: reduce)` resetting durations.
4. **Multi-View Completeness & `Ctrl+K` Command Palette:**
   - Verify all 5 views (`overview`, `workspace`, `library`, `notes`, `guide`), 6 overview scroll screens (`.story-screen`), `#commandDialog`, and SVG `/favicon.ico`.

## Automated Verification Command

```powershell
.venv\Scripts\python.exe .agents\skills\gesture-ui-motion-qa\scripts\verify_ui_motion.py
```

Ensure all checks and Node UI tests exit with `0`. For visual verification, run a temporary server and inspect live Chromium screenshots across Overview, Workspace (PDF + Highlight + PiP), Library, Notes Hub, Guide, and `Ctrl+K`.
