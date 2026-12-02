# Issue #192 validation

The SNES build adapts the NES player’s build-time integrity manifest and ordinary
service-worker lifecycle. Each release has one scope-specific cache for the
player and both pinned demos. The original controller artwork fits within the
maskable safe area and is exported at 192, 512 and 180 pixels.
[Issue #192](https://github.com/takahirox/snes-rust/issues/192) ·
[Pinned NES implementation](https://github.com/takahirox/nes-rust-neo/tree/6b515f2e92307b906ac30c0709c5f64d264f092e/web)

## Browser checks

- The Pages audit verified the exact 12-file production allowlist, subpath
  URLs, MIME types, CSP and the pinned SHA-256 of both official ROMs. Online
  gameplay and the local diagnostic worked with service workers blocked.
  The diagnostic also played when the service worker script returned HTTP 503.
  The same distribution terms apply to both online and offline gameplay.
  [ROM distribution notice](../demos/NOTICE.md)
- Chromium reported no installability errors for the production app under
  `/snes-rust/`. The check also verified the manifest identity and scope, icon
  sizes and active worker scope. Offline gameplay ran both demos and the
  original MIT diagnostic. After an offline reload, the remembered diagnostic,
  battery SRAM and an offline-created save state were available. Cache contents
  matched the 11 approved offline assets before and after these operations.
- The update check rebuilt the worker for a test-only release with different
  HTML, JS, Wasm and bundled ROM bytes. It used a variant of the MIT diagnostic
  as the replacement demo in an isolated test directory. Chromium rejected a
  same-size ROM response with the wrong hash and the previous release served
  its matching assets offline. The corrected release waited while the original
  game kept advancing. After the last player tab closed, the new release
  activated, removed the obsolete cache and reopened offline. The sibling
  cache, preferences, remembered cartridge, SRAM and save state remained
  available.
- Headless WebKit reopened the app and launched both demos after the subpath
  server stopped. This smoke test used a fresh navigation in the same browser
  context.

## CI and deployment

The local CI run passed formatting, Clippy with warnings denied and all 539
workspace tests on Rust 1.99.0. The original diagnostic reproduced byte for
byte. Both audited games reproduced their pinned hashes in two consecutive
builds. All three CPU/SPC700 suites and the scanline HDMA fixture passed.
All 272 tests selected by the mandatory browser CI command passed in Chromium
149. Python 3.13 and Node 26 were used locally. The macOS Wasm linker required
its toolchain library directory on `DYLD_LIBRARY_PATH`.
[README validation commands](../README.md#validate) ·
[Emulator checks workflow](../.github/workflows/ci.yml)

Hosted Pages deployment and native installation, standalone launch and offline
reopening on the published URL remain post-merge checks. Physical iPhone and
Android installation and long-term storage retention were outside the local run.
