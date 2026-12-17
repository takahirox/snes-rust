# Issue #202 touch directions

## Input behavior

The fixed stick measures from the middle of the D-pad area. The floating
stick measures from the first contact until release. Only one pointer owns
the stick. Movement beyond the region still determines direction, while
the region clips the artwork. Other fingers can hold buttons independently.

Movement starts at **12 CSS pixels** from the center and stops below **8**.
This leaves 4 pixels for jitter on a held direction. The eight directions
each span 45°. A held direction changes when the thumb moves more than
**27.5°** from that direction, 5° beyond the nearest sector boundary.
Returning to neutral or lifting the finger clears this history. Distance
does not affect speed. The player combines the direction bits with the
other controller inputs before passing the same mask to Wasm.

The browser stores `dpad`, `fixed` or `floating` in
`snes-rust:directional-input`. A missing, unreadable or invalid value
selects D-pad. A failed write leaves the new choice active for this page.

## Local verification

Tests used the production build in Chromium 149.0.7827.55 on macOS with
simulated touch. No physical touchscreen or Safari testing was performed.

- Workspace formatting, Clippy with warnings denied and all 539 workspace
  tests passed. The pinned test tools and two fresh builds of the approved
  Castle and Memory fixtures passed their hash checks. No ROMs or core
  files changed. The Wasm build used the README's rustup compiler override.
- The standard browser run (`SNES_TEST_PORT=18085 npm --prefix web test --
  --grep-invert '301 seconds'`) passed 324 tests. One portrait keyboard
  test expected Tab to skip directly from Display to Insert cartridge.
  The test now checks the intervening Directional input selector.
  Optional external game replays were excluded.
- Changing the safe insets alone moved the controls without firing a
  window resize. After adding input cleanup to the layout observer and
  updating the Tab test, the rebuilt player passed all 133 tests in
  `touch`, `fullscreen`, `hierarchy`, `speed`, `pages` and `pwa`.
  The other browser suites were not repeated after this fix.
- [Touch tests](../web/tests/touch.spec.js) check the thresholds, angular
  wraparound, fast reversals and a two-turn sweep. A diagnostic guest reads
  both SNES controller bytes during captured drags, button chords and speed
  holds. Tests cover capture loss, cancellation, blur, suspension, rewind,
  pause, rotation, fullscreen, menu entry and live preference changes.
- [Layout tests](../web/tests/fullscreen.spec.js) compare the empty player's
  D-pad bounds, picture and remaining targets with both stick modes in
  normal and fullscreen views. The cases include 390×844, 375×812,
  360×640, 812×375, 640×360, 480×204 and 844×390 with 44px side,
  8px top and 21px bottom insets.
- A separate sweep of 156 layouts covered the three modes, playing and
  paused, in normal and fullscreen views at 13 sizes and inset combinations
  from 480×204 to 1024×768 and 768×1024. All matched the D-pad layout.
  The picture and controls stayed within bounds, had no overlaps and
  passed center hit tests. The More selector was reachable in both
  modes on six layouts, including 480×204 and 360×300 with safe insets.
- [Offline tests](../web/tests/pwa.spec.js) reopen the cached player in a
  new tab with no game or checkpoint. In a separate check, Chromium launched
  the local `/snes-rust/` build with `--app` in an isolated persistent profile
  at 390×844. After choosing Floating joystick and closing Chromium, the
  same profile launched with the server stopped. Standalone display mode
  matched, the service worker controlled the page and the stick was restored.

## After merge

Published verification is pending. Follow the [deployment instructions](../README.md#github-pages-deployment)
and [post-merge workflow](development-flow.md#6-perform-post-merge-verification-only-if-required).
Record the deployed revision and environment. Close old clients to let the
worker update. Check the default D-pad, both joystick styles, speed and
button chords, and switching through More in landscape and fullscreen.
Reopen the installed player offline and confirm the selection persists.
