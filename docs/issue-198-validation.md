# Issue #198 landscape fullscreen validation

## Picture size

I measured the rendered `#video` bounds with Playwright in headless Chromium
149.0.7827.55 using mobile touch emulation at DPR 2, the production Wasm build,
the bundled [Shionari demo](../demos/NOTICE.md) and Pixel at the default 3×
scale. Starting in the normal portrait player, I entered element fullscreen
and rotated the emulated screen with Chrome DevTools Protocol. The baseline
used [8f1f68e](https://github.com/takahirox/snes-rust/commit/8f1f68ef95b0a531894f696510e922dfcc842a0a).
Each cell gives width × height in CSS pixels followed by area in square CSS
pixels. Areas use the unrounded browser bounds.

| Portrait → landscape | Normal portrait | Previous fullscreen | New fullscreen |
| --- | ---: | ---: | ---: |
| 390×844 → 844×390 | 354 × 309.8 (109,652) | 368 × 322 (118,496) | 445.7 × 390 (173,817) |
| 375×812 → 812×375 | 339 × 296.6 (100,556) | 350.8 × 307 (107,704) | 428.6 × 375 (160,704) |
| 360×640 → 640×360 | 150.8 × 132 (19,909) | 333.7 × 292 (97,436) | 411.4 × 360 (148,105) |
| 320×568 → 568×320 | 68.6 × 60 (4,113) | 272 × 238 (64,736) | 365.7 × 320 (117,019) |
| 390×844 → 844×390 with insets | 354 × 309.8 (109,652) | 353.1 × 309 (109,115) | 412.6 × 361 (148,929) |
| 250×500 → 500×250 with insets | 1.1 × 1 (1) | 173.5 × 151.8 (26,347) | 228 × 199.5 (45,486) |

For the last two rows I applied 44 px left and right, 8 px top and 21 px
bottom in landscape. Portrait is unchanged, including its very small canvas
at the synthetic 250×500 limit. Fullscreen fills the usable height except
where fitting two 44 px buttons with a 4 px gap on each side limits width.
At 500×250 this leaves 412 − 184 = 228 px for the picture. The player centers
the 256:224 image inside the safe rectangle. Black margins in the game itself
remain visible.

| Rendered Shionari opening | Before | After |
| --- | --- | --- |
| 844×390 with insets | [Previous layout](issue-198/before-844.png) | [Full-height picture](issue-198/after-844.png) |
| 640×360 | [Previous layout](issue-198/before-640.png) | [Stacked speed selector](issue-198/after-640.png) |

## Controls and limits

- At 640×360, the picker, quick actions, mute, slider, speed selector, both
  holds and Exit fit alongside the twelve SNES buttons. At 568×320 mute
  stays visible and the slider moves into More. At 500×250 with the above
  insets only five rows of 44 px fit. More and Exit sit on the left and
  the holds stay on the right.
- Below 220 usable pixels high the shoulder row shares space with More and
  the face buttons form a two-by-two grid. This layout needs four rows of
  44 px and 140 px on each side. Smaller usable rectangles cannot fit this
  arrangement. Hiding the pads explicitly reduces each minimum side width
  to 44 px. On height-limited screens the picture already fills the height.
- Chromium tests rotate through both landscape directions, including
  asymmetric safe areas, and back to portrait. They check Pixel and CRT
  bounds, hit testing, focus, state selection, profile changes, recovery
  after denied storage, volume and independent touch release. A diagnostic
  guest reads the SNES controller bits during the speed hold. Web Audio
  checks inspect non-silent scheduled buffers and playback rate.
- An additional local sweep of 166 emulated landscape sizes with pads shown
  and again with pads hidden checked control bounds, overlap and overflow.
  These are browser simulations. Physical notch behavior, thumb comfort,
  actual audio output, Safari and installed-device behavior remain unverified.

## Validation and follow-up

The following local checks passed.

- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets --locked -- -D warnings`
  and `cargo test --workspace --locked` (539 passed).
- `npm --prefix web ci`, `RUSTC="$(rustup which rustc)" npm --prefix web run build`
  and Chromium installation. The default compiler could not find the Wasm
  target, so I used the rustup compiler as described in the README.
- `python3 tools/build-test-tools.py` and two runs of
  `python3 tools/build-cleared-games.py` produced matching Castle and Memory
  hashes. ROMs and licensing are unchanged. No external games were added.
- `SNES_TEST_PORT=18397 npm --prefix web test -- --grep-invert '301 seconds'`
  (289 passed), including display, save, speed, audio, resume and local
  Pages and offline PWA coverage. This follows the README's standard
  exclusion of the optional long-duration tests.
- After tightening the pad toggle width and finishing the controls in More,
  I rebuilt and reran `tests/fullscreen.spec.js`, `tests/touch.spec.js`,
  `tests/pages.spec.js` and `tests/pwa.spec.js` with the same exclusion.
  All 78 passed. The geometry sweep and final captures also used this build.

After merge, verify the published revision on GitHub Pages. Rotate while
playing in fullscreen, check the two hold buttons, close all tabs to allow
the service worker to update, then reopen offline and check the layout and
restored selection. Record the deployed revision and results following the
[post-merge workflow](development-flow.md#6-perform-post-merge-verification-only-if-required).
This live check is pending.
