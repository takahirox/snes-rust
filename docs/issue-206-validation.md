# Issue #206 · SNES face-button input

## Decisions

The player keeps the existing 44 CSS pixel buttons. The four **+** marks
sit midway between adjacent centers. Their diameters range from 16 to 24
CSS pixels, shrinking in narrow gutters and in the existing X Y / A B
two-row layout. Each mark owns its circle, including any part of a
button rim beneath it. Disabling combinations hides the marks and keeps
those circles neutral. The middle of the cluster has no shortcut.

The initial contact determines ownership. Captured face drags use the
current viewport coordinates and rendered circles. A new hit wins immediately.
A held circle extends by one pixel into otherwise empty space to tolerate
jitter. Leaving the group releases immediately with Slide input on.
With it off, the initial mask stays fixed until release or cancellation.
One contact supplies at most one pair. The player ORs the contact masks
with other inputs and uses the existing frame sampling. A release and
re-entry between samples may never reach the guest.

The existing `snes-rust:directional-input` key accepts `fixed` (default),
`floating` and `dpad`. The independent `snes-rust:slide-input` and
`snes-rust:adjacent-buttons` keys store `true` (default) or `false`.
An invalid value affects only its own setting. A failed write leaves
the live setting active. Other open windows sharing local storage receive
updates. A separately partitioned installed app has its own preferences.

## Browser evidence

Compared the original player at `e275a6371e7c` with the local production
build in Chromium 149.0.7827.55 on macOS using simulated touch and the
repository's MIT smoke guest. The video, X/Y/A/B, L/R and Start/Select
bounding rectangles matched exactly in normal and fullscreen mode at all
seven sizes. The table shows rounded CSS pixels.

| Viewport | Picture before and after | Pair diameter |
| --- | --- | --- |
| 320×568 | 265×232 | 24 |
| 390×844 | 374×327 | 24 |
| 844×390 | 446×390 | 24 |
| 640×360 | 411×360 | 16 |
| 568×320 | 366×320 | 16 |
| 424×320 | 240×210 | 16 |
| 480×204 | 200×175 | 16 |

With the local server stopped, a fresh Chromium process in app mode
reopened the same profile under `/snes-rust/`. Standalone display mode
and service worker control were active. D-pad and both saved OFF settings
persisted. After loading the diagnostic and enabling both settings, X+Y
lit both buttons at 390×844, 640×360 and 480×204, in normal and fullscreen
views. A separate live check confirmed a slide setting change propagated
between two tabs.

The [touch suite](../web/tests/touch.spec.js) reads both controller bytes
from the diagnostic guest. The [fullscreen checks](../web/tests/fullscreen.spec.js)
exercise compact layouts and safe insets. The [offline checks](../web/tests/pwa.spec.js)
exercise persistence without a cartridge. These checks do not establish
physical thumb comfort or behavior on mobile hardware or Safari.

## Local checks

- Rust 1.99.0 formatting, Clippy with warnings denied, all 539 workspace
  tests, smoke ROM reproduction, the CPU and SPC700 suites and the HDMA
  fixture passed. Both builds of Castle and Memory matched the approved
  hashes. The production Wasm and web build passed.
- The standard Playwright run excluding optional `301 seconds` replays
  passed 341 of 348 tests. The compact settings needed to share a row.
  The More test now measures and taps the clickable checkbox labels, and
  the volume test checks for the obsolete checkbox in the audio controls.
  After rebuilding, 37 focused tests passed, including those three checks
  and the previously failing reset, resume and ROM persistence tests.
- The [Web Audio drift check](../web/tests/cleared-games.spec.js#L332)
  still exceeded the 0.12 second bound in Chromium's default headless
  shell. Isolated comparisons measured 0.572 seconds on the original
  player and 0.363 seconds on this build under heavy host load. The
  unchanged test passed with Playwright's full headless Chromium
  (`channel: 'chromium'`). The standard CI check still needs confirmation.

## After merge

[Published verification](../README.md#github-pages-deployment) is pending.
After the new worker activates, check a fresh profile and an upgrade with
saved choices, slide repetition, adjacent pairs and More in fullscreen.
Reopen offline and record the deployed revision and results.
