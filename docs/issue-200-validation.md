# Issue #200 mobile controls

## Picture and touch measurements

Playwright ran the production Wasm player in headless Chromium 149.0.7827.55
with mobile touch emulation, DPR 2, Pixel and the default 3× scale. The
baseline used the HTML, CSS and JavaScript from
[5d03cd7](https://github.com/takahirox/snes-rust/commit/5d03cd7671044957417c58fba0e33b1b9322e840).
The screenshots show the bundled [Shionari demo](../demos/NOTICE.md).
ROMs, distribution terms and the emulator core are unchanged.

The table gives rendered `#video` width × height in CSS pixels, rounded to
one decimal place. Each row used the same emulated dimensions in normal
and element fullscreen mode. The last column is the smaller edge distance
from Start or Select to a shoulder, the D-pad touch surface, a face button
or either speed hold. The minimum was the same in both new modes.

| Viewport | Previous normal | Previous fullscreen | New normal | New fullscreen | Gap |
| --- | ---: | ---: | ---: | ---: | ---: |
| 390×844 | 354×309.8 | 374×327.3 | 374×327.3 | 374×327.3 | 24 |
| 844×390 | 226.3×198 | 445.7×390 | 445.7×390 | 445.7×390 | 24 |
| 375×812 | 339×296.6 | 359×314.1 | 359×314.1 | 359×314.1 | 24 |
| 812×375 | 209.1×183 | 428.6×375 | 428.6×375 | 428.6×375 | 16.1 |
| 360×640 | 150.8×132 | 317.7×278 | 344×301 | 344×301 | 12 |
| 640×360 | 192×168 | 411.4×360 | 411.4×360 | 411.4×360 | 14 |
| 844×320 | 146.3×128 | 365.7×320 | 365.7×320 | 365.7×320 | 12 |
| 844×390 with insets | 206.8×181 | 412.6×361 | 412.6×361 | 412.6×361 | 14 |
| 500×250 with insets | 72×63 | 228×199.5 | 228×199.5 | 228×199.5 | 0.5 |
| 480×204 | 72×63 | 200×175 | 200×175 | 200×175 | 12 |

The 844×320 row simulates 70px lost to browser chrome. The inset cases use
44px on each side, 8px above and 21px below. For example, at 844×390 the
safe picture starts at (215.7, 8). The tests also rotate with asymmetric
insets and check both Pixel and CRT.

| View | Before | After |
| --- | --- | --- |
| Portrait | [390×844](issue-200/before-390-844-full-normal.png) | [390×844](issue-200/after-390-844-full-normal.png) |
| Portrait fullscreen | [390×844](issue-200/before-390-844-full-fs.png) | [390×844](issue-200/after-390-844-full-fs.png) |
| Landscape | [844×390](issue-200/before-844-390-full-normal.png) | [844×390](issue-200/after-844-390-full-normal.png) |
| Landscape fullscreen | [844×390](issue-200/before-844-390-full-fs.png) | [844×390](issue-200/after-844-390-full-fs.png) |
| Compact landscape | [640×360](issue-200/before-640-360-full-normal.png) | [640×360](issue-200/after-640-360-full-normal.png) |
| Short landscape | [480×204](issue-200/before-480-204-full-normal.png) | [480×204](issue-200/after-480-204-full-normal.png) |

## Placement and limits

The controls follow the side assignments in the related
[NES](https://github.com/takahirox/nes-rust-neo/issues/29) and
[WonderSwan](https://github.com/takahirox/wonderswan-rust/issues/172)
issues. SNES keeps both hardware shoulders separate from rewind and speed.
The larger layouts have a dedicated lower system row. Compact layouts
reserve space between each system button and its shoulder, and between
that row and the main pad. At 640×360, More shares the left side with
playback so the multiplier, audio slider and both holds fit on the right.

At 667×320 and 360×640, the diamond uses a shorter middle row while
keeping its 44px targets in separate columns. This leaves 12px between
Rewind and Start in both modes. At 740×300, More fits alongside Play
and Save data, leaving a 58px volume slider beside Mute and Fullscreen
with the picture still at 342.8×300.

When the diamond cannot fit three separate columns at reduced height,
or below 276 usable pixels high, the face buttons can form a two-by-two
grid. Narrow 92px gutters can leave only 4px between a system button
and its shoulder. At 221px high, five 44px rows leave a single pixel
shared equally above and below Start. Below 220px, More and fullscreen
share the shoulder rows. This arrangement needs at least 176px in height
and 140px on either side of the picture. Smaller rectangles cannot fit
all these targets. Hiding the pads reduces each minimum gutter to 44px.

## Validation

- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets --locked -- -D warnings`
  and `cargo test --workspace --locked` passed (539 workspace tests).
- `npm --prefix web ci`, the README's rustup compiler override for
  `npm --prefix web run build`, and Chromium installation succeeded.
  `python3 tools/build-test-tools.py` and two fresh runs of
  `python3 tools/build-cleared-games.py` produced matching Castle and Memory hashes.
- The standard browser run (`SNES_TEST_PORT=18232 npm --prefix web test -- --grep-invert '301 seconds'`)
  passed 297 tests and exposed one transition failure. At 640×360 the
  Right button moved from y=267 to 308 and back to 267 before the first
  fullscreen touch. Keeping both fullscreen buttons in the same slot
  held y=267 throughout. A regression test samples that intermediate
  frame. All 209 checks in the subsequent run covering display, fullscreen,
  touch, player hierarchy, Pages, PWA, reset, saves, speed and volume passed.
- After moving compact playback into More and restoring the 44px display
  selectors, I rebuilt the production player and repeated the captures.
  All 105 tests passed with `SNES_TEST_PORT=18232 npm --prefix web test --
  tests/fullscreen.spec.js tests/touch.spec.js tests/hierarchy.spec.js
  tests/pages.spec.js tests/pwa.spec.js`. The remaining suites were not
  repeated after these last changes.
- A separate local sweep checked 272 viewport cases twice, with pads shown
  and hidden, for bounds, overlapping rectangles and overflow. The
  diagnostic guest verified independent finger releases, cancellation,
  direction plus speed, button chords, deliberate Start and Select presses,
  and contacts near the edges of the main buttons.
- During review fixes, all 302 standard browser checks passed. After the
  final portrait spacing and cartridge error changes, the rebuilt player
  passed all 141 fullscreen, touch, hierarchy, Pages, PWA and ROM library
  checks. These included touches just below both holds and a failed local
  replacement from the scrolled page with the previous picture intact.

## PWA and post-merge verification

Chromium installed and launched the local `/snes-rust/` release via DevTools
in a temporary profile. After a save, an offline reload came from the
service worker and restored playback with Load enabled. The picture measured
445.7×390 in landscape and 374×327.3 after rotation. The temporary app was
uninstalled. Headless Chromium reported browser display mode even in the
launched window. Standalone window chrome, physical devices and Safari
remain unverified.

After merge, verify the deployed revision on GitHub Pages using the
[post-merge workflow](development-flow.md#6-perform-post-merge-verification-only-if-required).
Check both orientations and fullscreen, including a direction held with
rewind or speed. Close all tabs and app windows so the worker can update,
reopen the installed app offline and verify the layout and restored state
selection. Record the revision, environment and results. This live check
is pending.
