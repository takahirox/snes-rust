# Issue #196 validation

The player uses the [merged NES controls and session behavior](https://github.com/takahirox/nes-rust-neo/tree/00a34eccacb7331282f071336bd7913d5d383474/web/src)
as a reference. SNES keeps LB/RB for L/R and uses LT/RT for rewind and speed.
The [storage notes](save-states.md#rewind) describe the 64 MiB budget and
the eight-field capture interval.

## Production Chromium observations

- In a local Shionari run, a 0.9-second hold prepared 15 historical screens
  at a mean interval of 60.1 ms. Release committed once and play continued.
  The median snapshot in that run was 67,194 bytes. All 16 slow (0.5×), 66 fast
  (4×) and 15 reverse buffers in the sample contained nonzero audio. These
  observations came from the production Wasm and Web Audio calls in headless
  Chromium. They measure scheduled audio and timing, without a listening test.
- The original diagnostic reproduced three distinct earlier canvas images,
  resumed at the displayed guest counter and stopped at the oldest point.
  A 90 KiB test budget forced eviction during a partial audio interval.
  A denied fullscreen rewind write preserved live SRAM, the screen and history.
  Retrying updated the original profile on release and kept the game paused.
- The speed tests checked actual PCM and bounded scheduling across all eight
  multipliers. Distinct left and right ramps captured while muted reversed in
  stereo pairs across fields. Four and eight fields played in about 30 and
  60 ms. The existing gain and queue checks exercised mute and stalls.
- After playing beyond a manual state, the diagnostic resumed byte-for-byte
  in Save 2 with its target and paused intent. The manual file was unchanged.
  The suite exercised New state, a deleted target, an aborted checkpoint,
  newer SRAM and removed media. The offline tests reopened Yonaki and the
  remembered diagnostic, including across a service worker update.

Only the [existing bundled demos](../demos/NOTICE.md), repository fixtures and
audited source-built games were used. No ROMs, assets or licensing terms changed.

## Local checks

Rust 1.99.0 passed formatting, workspace Clippy with warnings denied and
539 workspace tests. The regenerated smoke ROM matched byte-for-byte. All
three CPU and SPC700 suites and the scanline HDMA test passed. Both builds
of the audited games reproduced the pinned hashes.

The production build passed with Node 26.12.1. The macOS linker needed
`DYLD_LIBRARY_PATH` pointing to the Rust toolchain's `lib` directory to find
LLVM during the Wasm build. All 284 Chromium tests passed in 5.4 minutes
with `npm --prefix web test -- --grep-invert '301 seconds' --reporter=list`.
This includes the Pages subpath, offline update, save recovery, touch and
fullscreen checks. The optional external game suite was excluded as in CI.

## Publication

After merge, verify the Pages deployment and smoke-test rewind, audible slow,
fast and reverse play, mute and restoring a recent session with its manual
target on the published player. These checks remain pending.
