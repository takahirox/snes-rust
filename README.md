# snes-rust

An experimental SNES interpreter written from scratch in Rust, with a
WebAssembly adapter and a browser frontend. No existing emulator core,
Nintendo firmware, commercial ROM, or third-party game ROM is included.

The first-playable baseline runs audited, source-built modified versions of
**Castle Platformer** and **Memory Game** through the same generic core. Both
have five-minute controller replays; Castle also has a complete five-map/credits
route. Memory plays original game-generated music and finite sound effects.
Their exact sources, assets, notices, alterations and ROM hashes are in the
[cleared-game audit](tests/roms/CLEARED-GAMES.md).

Issue [#3](https://github.com/takahirox/snes-rust/issues/3) was closed as a tracking
handoff to [#5](https://github.com/takahirox/snes-rust/issues/5). The
[delivery checklist](docs/issue-3-progress.md) maps its requirements to current
code and executable evidence; [final validation](docs/issue-5-validation.md)
distinguishes the verified target behavior from optional hardware accuracy.
This is a first-playable baseline for these artifacts, not broad commercial
compatibility. Gothicvania and the original Castle release are optional,
user-supplied investigations with unresolved binary/build licensing.

## UI/UX

Apply these principles to the browser frontend, command-line tools, messages,
and usage examples:

1. **Keep it simple.** Show only necessary information and actions; avoid
   unnecessary UI elements.
2. **Show, don't tell.** Prefer layout, spacing and visual hierarchy over
   explanatory labels or prose to communicate structure.
3. **Intuitive and predictable.** Keep appearance and behavior consistent with
   user expectations; don't interrupt the user's work.

Preserve necessary control labels, accessible names, error messages, and
information needed to use the interface. Simplification must preserve meaningful
consent, destructive-action safeguards, and necessary warnings.

## Run the browser app

Public site: <https://takahirox.github.io/snes-rust/> (deployment and live-site
checks for the previous app passed on 2026-10-22; see the
[Pages verification record](docs/issue-9-validation.md)). Publication of the new
demo still requires the post-merge verification below.

Two original Japanese games created by takahirox with AI assistance are
bundled. Choose one under **Insert cartridge** to load and start it; each is
downloaded unmodified from the same site and checked against its pinned SHA-256:

| Picker button | File | Size | SHA-256 |
| --- | --- | ---: | --- |
| Bundled demo — 潮鳴りの密室 (Shionari no Misshitsu, adventure) | `demos/shionari.sfc` | 524,288 | `1132c59cfba4cc7b0c1a7d7957b4b5de84c6038e0e061ca2e6372f8b8b4a01ca` |
| Bundled demo — 夜鳴き鐘 (Yonaki Kane, sound novel) | `demos/yonaki.sfc` | 3,145,728 | `d6bdad09d6f5205a79b1c8e5b4d68fbf1e0a558902985f6c46436bfbcd9860c6` |

In Yonaki, the story's photos are dimmed under the text; hold **Q** (L) to hide the text and
view the scenery at its own brightness.

The maintainer authorizes distribution of the complete binaries and embedded
assets in this repository and its official public demo. **All rights reserved**
to the extent legally protectable; the emulator's MIT license does not cover the
games. See the [ROM-specific provenance and distribution notice](demos/NOTICE.md)
for the exact permission, authorship and known asset notices. Castle/Memory and
diagnostic fixtures are test-only and were never shipped in the browser app.

Visitors can alternatively select their own legally obtained ROM locally.
Personal ROMs, filenames, SRAM and save states stay in this browser profile and origin.

Requirements: Rust 1.94+ with Cargo, the `wasm32-unknown-unknown` standard library,
Node.js 24+, npm, and Python 3.12+. Only browser tests use an npm dependency
(Playwright). Rust uses SHA-256 and zlib implementations for save states.

```sh
rustup target add wasm32-unknown-unknown
npm --prefix web ci
npm --prefix web run build
npm --prefix web run serve
```

Open <http://127.0.0.1:8080>. Use **Insert cartridge** to choose a bundled demo
or a lawfully obtained NTSC LoROM, HiROM or SPC7110 (without RTC) `.sfc`/`.smc` file with **Open local ROM…**.
Newly inserted cartridges start automatically after validation and save
restoration. The browser remembers successfully imported personal ROMs when
storage is available. To play one again, choose it under **Insert cartridge →
My cartridges**. Use **Remove** beside its name to remove the stored ROM while
keeping its profiles, save states and original file. Reimport the same ROM to
see its saves again. Clearing site data erases browser saves. Keep your original
ROMs and exported backups separately.

When you import or select a personal ROM or manually save a state, the player checks
for persistent storage and requests it if needed, at most once per page load.
The browser decides whether to grant it. Permission may cover all projects on
the same origin. Persistence reduces the risk of automatic eviction of games,
saves and preferences under storage pressure. It cannot guarantee retention,
free up device space, recover deleted data or prevent you from clearing site data.

The static production output is `web/dist`; the local server serves the same
assets as GitHub Pages.

Keyboard: arrows move, Z = B, X = A, A = Y, S = X, Q/W = L/R, Enter = Start,
Shift = Select. Standard gamepads use the corresponding four face buttons,
shoulders, Start/Select, D-pad and left stick. Phones have all twelve SNES touch
buttons, below the screen in portrait and beside it in landscape. Multi-touch
supports diagonals and combined buttons. Open **Help** for a quick controls
reference. The header’s **GitHub** link leads to this repository, where this
README links to the ROM notice.

Choose a speed multiplier from 0.25× to 8× (2× by default). Hold the speed
button, **F**, or the gamepad’s right trigger (**RT**) to use it. Release to
return to 1×. The browser remembers the multiplier. Music and effects rise
in pitch at higher speeds and fall at lower speeds.

Hold the rewind button, **R**, or the gamepad’s left trigger (**LT**) to see
recent play and hear its audio in reverse. Rewind takes priority over speed.
At the oldest point, the picture holds and sound stops. Release to keep the
displayed point, including its in-game save, and discard later play. A paused
game stays paused and silent. **LB** and **RB** still control SNES **L** and **R**.
The [rewind history](docs/save-states.md#rewind) lasts as long as its 64 MiB
RAM budget allows. Opening another game, resetting, switching profiles or
loading a state clears it.

Audio activates on cartridge choice, Play or Reset. After automatic resume,
tap the player or press a game key to unlock sound if needed.
The inline mute button and volume slider adjust sound immediately and retry blocked
audio. Volume is shared across cartridges and remembered in this browser. Pause
stops queued audio.
Reset restarts the inserted game and starts playback, preserving SRAM.
Hidden tabs suspend gameplay and audio. Returning resumes gameplay that was
intended to play. An explicit Pause stays paused.

**Scale** and **Display** sit beneath the player. Scale sets the canvas width
to 1×, 2× or 3×, limited by the available space. Touch landscape and fullscreen
fit the picture to the available screen instead. CRT is the
default and adds subtle scanlines and horizontal softness without changing
gameplay. An explicit Pixel or CRT choice is remembered where storage is
available; missing, invalid or unavailable preferences use CRT.
CRT is a visual interpretation of a consumer TV, not a hardware-accurate video
signal simulation. If GPU rendering fails or exceeds the frame budget, Pixel
continues automatically; choose CRT again to retry. See the
[display comparisons and original validation](docs/issue-142-validation.md) and
[CRT-default validation](docs/issue-147-validation.md).

**Fullscreen** fits the game image to the screen and keeps the on-screen
controller available on touch devices. The selected state and speed multiplier
carry across both modes. Press Escape or use **Exit fullscreen** to return to
the player.

**More → Keep screen awake while playing** is on by default in the browser
and installed app. The choice takes effect immediately and is remembered
when browser storage is available. In a secure context, the player requests
a screen wake lock during visible playback, including muted play, speed
changes and active rewind. Pausing, leaving the page or switching it off
releases the lock. Opening More keeps the game running.

More shows the current lock status. The browser or OS can deny or revoke
the request, and you can still lock the device manually. For iPhone and iPad
Home Screen apps, see the [18.4 WebKit fix](https://developer.apple.com/documentation/safari-release-notes/safari-18_4-release-notes).

On touch screens, tap **Insert cartridge** over the empty screen. During
play, scroll below the game to change cartridges, reset, adjust display
settings or open Help. Rotate to landscape to put the controls beside the
picture. Fullscreen uses the same arrangement.

Change touch controls below the player or in **More**, including in fullscreen.
Changes take effect immediately. The player remembers each choice separately
across games when browser storage is available.

- **Directional input** defaults to **Fixed joystick**, centered on the ring.
  You can start in the blank space beside the stick and slide onto it to
  engage. With **Floating joystick**, your first touch sets the center,
  even just outside the outline. Both sticks steer in eight directions
  beyond the edge. Return to the center or lift to release. With **D-pad**,
  slide in from nearby space and back out to release.
- **Slide input** starts on. Start in or just beside the face-button group and
  slide onto a button to press it. Slide into empty space to release, then
  back to press again. Staying still holds the button. Turn this off to
  keep the initial button, pair or neutral input until you lift.
- **Adjacent button combinations** starts on. Touch a **+** to hold both
  neighbors (X+Y, X+A, Y+B or A+B). Turn it off to leave those gaps neutral.
  The center is always neutral. Use separate fingers for opposite buttons
  or to hold more than two.

Each finger stays with the control group where it started. A marked circle
takes priority over a single button's rim. Moving to another target switches
immediately. A held target tolerates one CSS pixel of drift into empty space
inside the group. The player combines all contacts, keys and gamepad buttons
on the usual emulated frames. Presses or releases entirely between input
samples can be missed.

- On the left, use the directional control, L and Select. **Save** overwrites the selected
  state or creates one when **New state** is selected. **Save data** manages
  the cartridge’s save profiles.
- On the right, use A/B/X/Y, R and Start. Hold rewind or speed while moving
  with your left thumb. Audio and the fullscreen button are on this side too.
- Open **More** for messages and controls that do not fit. **Hide touch pads**
  frees space for gamepad play. Choose **Show touch pads** to bring them back.

See the [mobile measurements and screenshots](docs/issue-200-validation.md),
[joystick thresholds](docs/issue-202-validation.md) and
[face-button checks](docs/issue-206-validation.md).

### Install and play offline

Use the browser’s install option on supported desktop and Android browsers.
On iPhone, open Safari’s Share menu and choose **Add to Home Screen**.
Open the player online and let the browser finish caching the release before
going offline. Both bundled demos, remembered cartridges and local ROM files
can then be played offline. Close all open player tabs and app windows after
an update downloads so that it can take effect on the next launch.

Installation options and storage retention depend on the browser and platform.
An installed player may have separate storage from your browser tab. Keep the
original ROM files and export saves to back up or transfer progress. Regular
online play works in browsers without service-worker support.
[Save and resume](#save-and-resume)

### Save and resume

- Reopening the player in the same browser or installed app tries to resume
  the last bundled demo or remembered ROM, its save profile, manual state
  selection and Play/Pause setting. A separate checkpoint updates about
  every five seconds during play, when the session changes and when leaving
  the page if possible. Abrupt termination can lose recent play. If the
  checkpoint is incompatible or native progress changed, the game opens with
  current save data when possible. Automatic resume never loads or overwrites
  a manual state. A missing selection becomes **New state**.
- **Save data** appears beside a battery-backed cartridge. Select a profile to
  restart that cartridge with its SRAM. **New save** starts fresh, **Duplicate
  current** copies the inserted profile, and **Reset** keeps that profile's SRAM.
  The first profile is **Save 1**. Delete a profile after removing its saved
  states. **Export current SRAM** downloads raw bytes. **Import
  SRAM** checks the size and creates a new profile for the inserted cartridge.
  Choose a file from the same ROM revision because raw SRAM carries no identity.
- Open **Save state ▾** to choose a timestamped screenshot or **New state** for
  the current cartridge and SRAM profile. Games without SRAM have one history
  per cartridge. **Save** captures progress and a screenshot, either replacing
  the selected entry or creating and selecting a new one. **Load** restores the
  selected entry and honors manual Pause. If loading replaces newer SRAM,
  **Save data** offers a recovery profile. In the picker, use **Remove** to
  delete an entry or **Export** to download its `.snesstate` file. **Import state**
  validates the file and adds a separate entry you can select and load.
- Save identity uses the SHA-256 of the ROM with any copier header removed.
  Profiles use local storage and state history uses IndexedDB. The player tries
  to save SRAM every five seconds and on pause, reset, cartridge changes and
  page exit. Browser persistence and exit recovery are best-effort. Abrupt tab
  closure or a failed write, such as when the browser quota is full, can lose
  unsaved progress. Browser eviction can remove stored saves. Use one tab at a
  time for a given ROM and save profile. If writing fails, keep the tab open,
  free up device space if needed and retry. After a restore error on cartridge
  insertion, **Retry restoring save** rechecks the selected profile before
  replacing or starting the cartridge.

See the [snapshot format and compatibility policy](docs/save-states.md) for
file limits and validation details.

If Homebrew Cargo picks a different `rustc` from rustup on macOS, select the
compiler that owns the installed wasm standard library:

```sh
RUSTC="$(rustup which rustc)" npm --prefix web run build
```

## Validate

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked
cargo test --locked -p snes-core --test joypad_auto
cargo test --locked -p snes-core --lib machine::joypad_auto_tests
cargo test --locked -p snes-core --test joypad_serial
cargo test --locked -p snes-core --lib machine::dma_tests
cargo test --locked -p snes-core --test dma_access
cargo test --locked -p snes-core --test hdma_init
cargo test --locked -p snes-core --test hdma_reload
cargo test --locked -p snes-core --test hdma_phase
cargo test --locked -p snes-core --test hdma_ntrl
cargo test --locked -p snes-core --test ppu_counter_latch
cargo test --locked -p snes-core --test ntsc_timing
cargo test --locked -p snes-core v_only_irq
cargo test --locked -p snes-core horizontal_irq
cargo test --locked -p snes-core late_horizontal_irq
cargo test --locked -p snes-core combined_zero_irq
cargo test --locked -p snes-core horizontal_zero_irq
cargo test --locked -p snes-core --lib machine::ntsc_timing_tests
cargo test --locked -p snes-core --test ppu_vram_access
cargo test --locked -p snes-core --test ppu_oam_access
cargo test --locked -p snes-core --test ppu_oam_reload
cargo test --locked -p snes-core --test ppu_cgram_access
cargo test --locked -p snes-core --lib dsp::echo_tests
cargo test --locked -p snes-core --test dsp_echo
cargo test --locked -p snes-core --test dsp_mixing
cargo test -p snes-core --test dsp_noise --locked
cargo test -p snes-core --test dsp_pitch --locked
cargo test --locked -p snes-core --test dsp_directory
cargo test --locked -p snes-core --test dsp_brr_end
cargo test --locked -p snes-core --test dsp_kon_preload
cargo test --locked -p snes-core --test dsp_envelope_order
cargo test --locked -p snes-core --test dsp_brr_filters
cargo test --locked -p snes-core --test spc_timers
cargo test --locked -p snes-core --test spc_io_readback
cargo test --locked -p snes-core --lib apu::timing_tests
cargo test -p snes-core --test ppu_offset --locked
cargo test --locked -p snes-core --lib machine::raster_tests
cargo test --locked -p snes-core --test ppu_raster
cargo test --locked -p snes-core --test ppu_hires
cargo test --locked -p snes-core --test ppu_mode6_offset
cargo test --locked -p snes-core --test ppu_pseudo_hires
cargo test --locked -p snes-core --test ppu_obj_sizes
cargo test --locked -p snes-core --test ppu_obj_limits
cargo test --locked -p snes-core --test ppu_mode7_scroll
cargo test --locked -p snes-core --test ppu_mode7_extbg
cargo test --locked -p snes-core --test ppu_mode7_transform
cargo test --locked -p snes-core --test ppu_mode7_row
# Original CPU-built browser/runner fixtures (also built by browser tests).
cargo run --locked -p snes-core --example raster-fixture -- .cache/raster
cargo run --locked -p snes-core --example hires-fixture -- .cache/hires
cargo run --locked -p snes-core --example pseudo-hires-fixture -- .cache/pseudo-hires
cargo run --locked -p snes-core --example obj-sizes-fixture -- .cache/obj-sizes
cargo run --locked -p snes-core --example obj-limits-fixture -- .cache/obj-limits
cargo run --locked -p snes-core --example mode7-scroll-fixture -- .cache/mode7-scroll
cargo run --locked -p snes-core --example mode7-extbg-fixture -- .cache/mode7-extbg
cargo run --locked -p snes-core --example mode7-transform-fixture -- .cache/mode7-transform
cargo run --locked -p snes-core --example mode7-row-fixture -- .cache/mode7-row
python3 tools/make-fixture.py .cache/smoke.bin
cmp tests/roms/smoke.bin .cache/smoke.bin
# Requires make and C/C++ compilers; builds local hash-pinned assemblers.
python3 tools/build-test-tools.py
python3 tools/build-cleared-games.py
python3 tools/build-cleared-games.py
npm --prefix web run build
cd web
npx playwright install chromium
npm test -- --grep-invert '301 seconds'
# If port 8080 is occupied, prefix the test command with SNES_TEST_PORT=18085.
```

The wake lock tests simulate browser decisions and page transitions.
To check the actual screen timeout on a supported Android phone or iPhone,
use a short auto-lock interval and open the HTTPS player in both a browser
tab and the installed app. With the lock active, leave a muted game playing
without input past the timeout. Repeat in portrait, landscape and fullscreen
where available. Check that the display can time out after Pause, switching
the setting off or backgrounding the player. Restore the original timeout
after testing.

For Issue #25, all 29 focused DMA/HDMA unit tests, four CPU guests, 143 workspace
tests and 18 browser checks passed, together with the source-built hardware gates.
See the [validation evidence](docs/issue-25-validation.md) for exact commands,
baseline failures, compiler selection, game replay results and remaining limits.
Issue #27 extends suppression to the WRAM address registers; its
[validation record](docs/issue-27-validation.md) records the new baseline failures,
38 focused unit tests, five CPU guests and the final mandatory gate results.
Issue #29 adds direction-specific reverse WMDATA conflict handling; its
[validation record](docs/issue-29-validation.md) separates supported write/pointer
effects from unverified electrical byte values, with 48 focused tests and six
CPU guests. Issue #31 adds separate scanline-0 initial descriptor/indirect-pointer
prefetch, natural scheduler vectors and two CPU guests; its
[validation record](docs/issue-31-validation.md) distinguishes supported ordering
and register effects from approximate clock alignment. Issue #33 adds subsequent
row-end metadata reload, ordered payload/reload phases and terminating indirect
reads; its [validation record](docs/issue-33-validation.md) records natural
scheduler regressions, two original CPU guests and the corrected older vectors.
Issue #35 separates HBlank/rendering from scanline HDMA service eligibility; its
[phase validation](docs/issue-35-validation.md) records reference terminology,
numeric boundaries, baseline failures, natural scheduler vectors and two CPU guests.
Issue #37 adds live CPU writes to the HDMA line counter, preserving the prepared
transfer decision; its [validation record](docs/issue-37-validation.md) derives
live zero/repeat behavior and records boundary vectors and two original CPU guests.
Issue #39 connects WRIO bit 7 to PPU counter capture and STAT78 acknowledgement;
its [counter-latch validation](docs/issue-39-validation.md) records source qualifications,
64 edge/mirror vectors, scanline-crossing accesses, B-bus controls and an original CPU guest.

Issue #95 adds NTSC non-interlaced long-dot counters, alternating short-line
geometry, STAT78 field reporting and two-field browser cadence. Its
[validation record](docs/issue-95-validation.md) records specification conflicts,
independent timing oracles, an original CPU guest and bounded gate results.
Issue #97 corrects V-only IRQ assertion to ten elapsed master clocks after the
matching scanline begins, including natural rollover and DMA. Its
[validation record](docs/issue-97-validation.md) covers independent clock vectors,
timed TIMEUP reads and an original self-checking CPU guest. Issue #99 adds
14 master clocks to nonzero H-only/HV comparisons whose assertion fits strictly
inside the current line. Its [validation record](docs/issue-99-validation.md)
covers independent boundaries, CPU/DMA reads and both modes across four natural
fields. Issue #101 corrects preconfigured combined HTIME=0 to master H=10
on matching naturally entered lines in NTSC non-interlaced operation. Its
[validation record](docs/issue-101-validation.md) covers fresh boundary checks,
CPU/DMA observations and a guest that self-checks four natural fields. This
supersedes the combined-zero rollover approximation. Issue #103 corrects
preconfigured H-only HTIME=0 to master H=14 on every naturally entered line,
independently of VTIME. Its [validation record](docs/issue-103-validation.md)
covers both parities, three complete natural fields, CPU/DMA observations and
an original four-field self-checking guest. Initial reset V=0 retains an
unverified no-event policy. Late/line-spanning IRQs and VTIME ownership, live
timer-write races, TIMEUP read/write disputes, physical access/recognition
phases, reset/refresh alignment, NMI delays and interlaced/overscan/PAL geometry
remain unresolved; CPU recognition still occurs at instruction boundaries.
Full device synchronization, including APU advancement before raster processing,
also remains incomplete.

Issue #105 selects a **PROVISIONAL / HARDWARE UNVERIFIED** late H-only policy:
emit at `4*HTIME+14` only when strictly inside the current line; otherwise
suppress without an undelayed fallback or carry into the next line/field.
This makes scheduling deterministic while physical endpoint evidence is pending.
Stable H-only configuration ignores VTIME, including 262 and 511. The exact
software policy for NTSC non-interlaced operation is:

| HTIME | Ordinary line (1364 clocks) | Odd-field V=240 (1360 clocks) |
| ---: | --- | --- |
| 336 | H=1358 | H=1358 |
| 337 | H=1362 | Suppress |
| 338 | Suppress | Suppress |
| 339 | Suppress | Suppress |
| 340 | Suppress | Suppress |
| 341 | Suppress | Suppress |
| 511 | Suppress | Suppress |

Pending IRQs survive rollover until acknowledged; each new line evaluates
independently. Combined late IRQs retain their previous approximation. The
[validation/design record](docs/issue-105-validation.md) records baseline
counterexamples, executed checks, known risks and the future hardware diagnostic
plan. Software tests establish this selected policy, not chip accuracy or
commercial compatibility. True late eligibility/delivery and line/field ownership
remain unresolved; existing inventory scopes and Issue #3 status are unchanged.

Issue #67 adds independent manual reads for two standard joypads with a shared
latch. `Machine::set_buttons` supplies port 1 and `Machine::set_buttons2` supplies
port 2; both accept B through R in bits 15–4 and ignore bits 3–0. The
[manual-serial validation](docs/issue-67-validation.md) records protocol references,
CPU guest coverage, baseline evidence and gates. Issue #69 extends the same
serial state to clocked automatic polling on both ports, including manual
interference and intermediate results. Its [validation record](docs/issue-69-validation.md)
documents the source-backed event table and unverified fine-phase conventions.
On 2026-10-24, all 14 new automatic tests, 372 workspace tests, 37 browser checks,
and the pinned CPU/SPC/HDMA hardware gates passed. Both cleared games rebuilt
twice with unchanged hashes; controllers remain partial.

The checked-in diagnostic ROM is original MIT code, pixels and sample data,
reproducible without an assembler. It tests actual CPU/PPU/DMA/joypad/SPC/DSP
execution and browser controls, audible buffers, pause/reset and save restoration.
It is **not a game** and does not substitute for the two game targets.

The cleared Castle and Memory builds are mandatory browser checks. Their sources
are downloaded only from the allowlist, then converted and assembled locally;
their ROMs are never downloaded. Repeating the build verifies the expected hashes
from fresh build directories. Chromium runs 18,100 frames (301.17 emulated seconds)
per game, asserting gameplay throughout the run. Memory also wins and restarts
using controller input, requiring independently non-silent music and game effects
in every window.
An idle-gameplay test recovers the looping score's notes, rests and durations
from rendered audio, checks a finite card effect while music continues, and
emits JSON plus a listenable stereo WAV in `web/test-results`. A separate real-time
keyboard test verifies music and card effects reach Web Audio after clicking
Play, the effect ends while music continues, and reset returns to a silent title.
A separate fixed-input Castle replay traverses all five maps from reset and
finishes the credits scroll. It verifies switch-modified map tiles, ordered map
transitions, controller-driven traversal, changing video and framebuffer hashes
at recorded checkpoints, rejecting any player death. Castle boots directly into
gameplay; it has no title screen. The input recording is
[`web/tests/castle-route.json`](web/tests/castle-route.json).
CI performs these builds and runs. Generated images and
their accompanying notices stay under `.cache/cleared-games`; select them with
the ordinary ROM picker to play locally. See the audit for coverage and limits.

The licensed CPU/SPC and HDMA suites build from hash-pinned source. Their fonts
are replaced with zero bitmaps; native assertions inspect RAM, terminal PCs and
rendered grayscale bands. Do not judge their blank font screens as a failure.
Build-only assemblers are isolated in `.cache/tools`. C/C++ compilers and make
are needed. The optional SPC assembler needs Rust **1.99+** and experimental
compiler features; the script enables those only for that separate build tool.
No emulation component from that tool's repository is built or used.

```sh
python3 tools/build-test-tools.py --spc
python3 tools/hardware-tests.py \
  --ca65 "$PWD/.cache/tools/cc65/bin/ca65" \
  --ld65 "$PWD/.cache/tools/cc65/bin/ld65" \
  --spcasm "$PWD/.cache/tools/spcasm/target/release/spcasm"
python3 tools/ppu-test.py --bass "$PWD/.cache/tools/bass-untech/bass/out/bass-untech"
```

On the mixed macOS installation described above, prefix the tool-build command
with `RUSTC="$(rustup which rustc)"` to select Rust 1.99. Omit `--spc` and
`--spcasm ...` to run only the 65C816 suites. Results and hashes are written to
`.cache/hardware-tests/results.json` and `.cache/ppu-test/results.json`.
[Provenance and notices](tests/roms/PROVENANCE.md) describe the precise source
artifacts, compiler pins and deliberate fixture alterations.

The Pages smoke test runs as part of the browser suite, or by itself after a
production build and Chromium installation:

```sh
npm --prefix web test -- tests/pages.spec.js tests/pwa.spec.js
```

It inspects the actual `web/dist`, serves it strictly under `/snes-rust/`, checks
the response MIME type for each asset, both pinned demo hashes and real Wasm
initialization. It starts Shionari with keyboard input, skips the opening
prologue to a stable title background, verifies the menu starts the warehouse
story, and checks battery-save retention,
source switching and failed-save/restore protection. It also plays the checked-in
MIT diagnostic through local file selection. See the [Issue #110 validation
record](docs/issue-110-validation.md) for bounded assertions and actual results.
It also skips Yonaki Kane's opening and plays from its title through a bookmark and name entry into the prologue
and checks that both demos keep separate saves ([Issue #126
record](docs/issue-126-validation.md)).
It rejects unexpected files, symlinks, root-path or remote requests, HTTP failures
and browser/CSP errors. The diagnostic and test evidence are outside the public
artifact.

The PWA tests verify Chromium installability, offline gameplay and saves, and a
two-release update with a deliberately inconsistent deployment followed by a
successful retry. See the [Issue #192 validation record](docs/issue-192-validation.md).

## GitHub Pages deployment

The repository's Pages source is **GitHub Actions** (`build_type: workflow`),
enabled and verified on 2026-10-22 for [Issue #9](https://github.com/takahirox/snes-rust/issues/9).
For a new repository, a maintainer must first open **Settings → Pages → Build
and deployment → Source** and select **GitHub Actions**. No PAT or additional
credentials are needed by the workflow. If the `github-pages` environment has
deployment restrictions, allow `main`.

Every push to `main` runs [Deploy GitHub Pages](.github/workflows/pages.yml).
It calls the existing [Emulator checks](.github/workflows/ci.yml) with pinned Rust
1.99.0, the `wasm32-unknown-unknown` target, Node 24 and Python 3.13. The browser
job builds with `npm --prefix web run build` and uploads only `web/dist` after
its browser checks (including the subpath smoke test) pass. Deployment waits for
both core and browser jobs to pass. Pull requests and other branch pushes run
checks separately, without production deployment permissions. Production runs
share a concurrency group to prevent overlapping deployments.

The Pages artifact contains exactly `index.html`, `app.js`, `saves.js`, `style.css`,
`snes_wasm.wasm`, the pinned `shionari.sfc` and `yonaki.sfc`, `app.webmanifest`,
`icon-192.png`, `icon-512.png`, `apple-touch-icon.png` and `service-worker.js`.
The smoke test enforces this allowlist before upload. Relative URLs keep the
player and its service worker under `/snes-rust/`. The build fingerprints every
offline asset, including both demos. The worker stages an integrity-checked release
and switches caches after the previous release’s clients close. It only cleans up
caches for its own scope.

Generated `web/dist` stays ignored by Git. The offline cache contains the
approved public assets. Personal ROMs and saves remain in browser storage.
Saves on the public origin are separate from saves on localhost.

Inspect the repository's [Actions tab](https://github.com/takahirox/snes-rust/actions)
for the deployment run, failed job/step logs and the `github-pages` artifact;
the `github-pages` environment and deployment job show the deployed URL. Fix
failed checks before expecting publication; setup errors may require the Pages
source selection above. Later `main` pushes rebuild and republish automatically,
without committing generated files.

**Post-merge verification completed:** the first `main` deployment initially
failed because Pages was disabled. Issue #9 enabled the Actions source and reran
the deployment successfully, then verified the public app, asset hashes and MIME
types, Wasm initialization and local diagnostic playback. See the
[run](https://github.com/takahirox/snes-rust/actions/runs/39764299327/attempts/2)
and [verification evidence](docs/issue-9-validation.md). A later `main` push has
not been exercised separately.

For future deployment changes, the PR author/merger checks the resulting `main`
deployment run and opens its reported HTTPS URL. Record the run URL,
live URL and actual result: assets load without 404/CSP/MIME errors, Wasm
initializes, the demo control is visible and the local ROM chooser is enabled.
For Issue #110, verify `/snes-rust/shionari.sfc` returns the size/hash above,
load/play the demo with input and a local battery save, and record actual results
with no 404/CSP/MIME/console errors. This new deployment verification is pending;
the historical Issue #9 result does not establish publication of Shionari.
Confirm later `main` pushes can republish. A passing local build does not establish publication,
and this check cannot block pre-merge approval or closure of the implemented
Issue after successful merge. Record evidence in the merged PR, closed Issue or
linked validation report under the
[post-merge guidance](docs/development-flow.md#6-perform-post-merge-verification-only-if-required).
Report pending or environment-blocked checks honestly; an unavailable environment
alone is not evidence of a product defect. If an actual setup or live-site defect
is found, check for an equivalent Issue first; reuse it or create a new Issue with
the `task` label linking the original Issue/PR (including
[#7](https://github.com/takahirox/snes-rust/issues/7) where relevant), affected
revision, run, failing URL, reproduction, actual/expected behavior and logs. Fix
it through the normal Issue → PR flow without reopening the original Issue solely
for post-merge follow-up. An agent can perform that follow-up only
when invoked/authorized after push; no background monitoring is implied.

## Optional game validation

For optional long game replays, supply the exact local images identified there:

```sh
GOTHICVANIA_ROM=/absolute/path/gothicvania.sfc \
CASTLE_ROM='/absolute/path/Castle Platformer (v1.04).sfc' \
npm --prefix web test -- --grep '301 seconds'
```

These tests verify ROM hashes and run 18,100 frames per game (301.17 emulated
seconds) from reset. Every 900-frame window requires controller-driven player
movement, a grounded B jump, active gameplay, changing video and (for Gothicvania)
non-silent audio. Source-derived game-state markers verify title/play/game-over
and death/restart transitions. Two negative controls freeze the observed player
position after the first valid window and require the next window to fail.
JSON evidence includes every window and active-frame counts in `web/test-results`.

After 900 startup frames, the tests bound each audio buffer and cumulative sample
count against the core's NTSC raster to 128 interleaved samples (2 ms). This
checks internal cadence; it does not establish hardware timing, audible fidelity,
interactive playback synchronization or a complete level traversal. Samples
include death/title pauses and restarts. Tests are skipped unless their ROM path
is set; CI does not acquire these incompletely audited games.

## Headless debugging

```sh
cargo run --release -p snes-core --bin snes-run -- tests/roms/smoke.bin \
  --frames 120 --timeout 15 --trace 16 --dump 0x10,16 \
  --expect 0x11=0 --ppm .cache/frame.ppm
```

`--replay FILE` accepts strictly increasing `frame,buttons` CSV rows, with decimal
or `0x` hexadecimal numbers and `#` comments. The last mask remains held until
another row. SNES button bits are B/Y/Select/Start/Up/Down/Left/Right/A/X/L/R at
bits 15..4. `--expect ADDRESS=BYTE` may be repeated; `--expect-pc ADDRESS` checks a
terminal 24-bit PC; `--sram FILE` loads/saves raw cartridge RAM. All expectations
fail the process on mismatch. `--dump ADDRESS,LENGTH` prints at most 256 bytes
without I/O side effects. `--trace N` retains at most 1,000 CPU and SPC states.
The runner emits JSON lines with FNV-1a frame digests and audio energy/counts;
these hashes are regression checks, not cryptographic integrity checks.
Frames and wall-clock limits are explicit. STP and core errors fail with CPU
context; a program legitimately waiting forever is bounded by the frame limit.

## Benchmark performance

The opt-in [performance report](docs/issue-174-performance.md) documents the
fixed replays, Snes9x reference builds, release throughput comparisons and
Pixel/CRT playback measurements for Issue #174.

## Implemented features and limits

- Ordinary LoROM/HiROM, copier-header removal, header validation, reset vectors,
  WRAM/SRAM mirrors, open bus, multiply/divide I/O and region-specific bus waits.
- SPC7110 boards without RTC (map mode `$3a`, type `$f5`): data decompression,
  data port, multiply/divide, data-ROM banking and gated SRAM, following the
  ISC-licensed ares implementation. Chip work completes on the starting write.
  Blank SRAM holds the factory-check marker that shipped cartridges carry, so
  the game starts instead of the board's check program.
- All 256 65C816 opcode decodings; native/emulation and register-width modes,
  decimal arithmetic, stack edge cases, software interrupts, NMI/IRQ, WAI/STP.
  Licensed full/basic semantic suites pass. Independent bus-order/count tests
  cover addressing, stacks, interrupts and RMW writes. CPU-cycle multiply/divide
  latency and a 40-master-clock scanline refresh hold are implemented. This is
  not a claim of every instruction/interrupt edge on every CPU revision.
- A master-clock scheduler, NTSC non-interlaced long-dot counters and alternating
  short scanlines, STAT78 field reporting, VBlank/HBlank, NMI, timer IRQs,
  serial/automatic reads of two standard joypads through shared latch/serial
  state, with clocked busy/result phases, general DMA and
  direct/indirect HDMA. HDMA preempts DMA between bytes; all devices advance
  during transfers. Automatic/manual interference, intermediate result shifts,
  phase boundaries and two original CPU polling cycles are covered by the
  [automatic controller validation](docs/issue-69-validation.md). Exact latch/sample
  edges, electrical behavior and mid-cycle enable cancellation remain unverified;
  controllers remain partial. Tests check DMA writes across the VBlank access
  boundary, deferred NMI, IRQ comparisons and guest-generated HDMA raster bands.
  DMA/HDMA A-bus reads of `$4210–$421F` in system-I/O banks reach the existing
  status/result handlers, including read-clear NMI/IRQ acknowledgement for
  payloads, HDMA descriptors and indirect pointers. Writes remain excluded.
  Other established A-bus exclusions retain zero-read/discard-write
  approximations; zero and floating-bit values are not electrical hardware claims.
  Legal B-bus and CPU accesses retain their behavior. The
  [corrected A-bus validation](docs/issue-23-validation.md) supersedes Issue #21's
  blanket CPU-register read exclusion and records reference sections, register
  vectors, baseline failures and an original CPU-executed guest. Restrictions
  elsewhere in `$4200–$420F` remain unresolved where unsupported by references.
  Forward DMA/direct HDMA/indirect HDMA payloads from WRAM to B-bus `$2180–$2183`
  suppress the write, preserving all 17 pointer bits (including no `$2180`
  increment), while retaining source reads, timing and byte/row progression.
  Full WRAM banks and system-bank mirrors are checked per payload byte using the
  effective B register; ROM/SRAM transfers, CPU port accesses and table fetches
  remain legal. The [WMDATA validation](docs/issue-25-validation.md) and
  [address-register validation](docs/issue-27-validation.md) record specification
  sections, the HDMA derivation, baseline failures, original vectors and CPU guests.
  Reverse DMA/direct HDMA/indirect HDMA from `$2180` into a current WRAM
  destination retains the A-bus write and all 17 WMDATA pointer bits. The written
  byte uses the previous emulator bus byte as a deterministic approximation;
  exact electrical values remain unverified. The
  [reverse-conflict validation](docs/issue-29-validation.md) records the
  direction-specific evidence and separates approximation tests from hardware
  side-effect assertions.
  Enabled HDMA channels prefetch their initial descriptor and indirect address
  at the modeled scanline-0 initialization event, in both the initial frame and
  subsequent frames. The first scanline HDMA event uses that metadata and reads
  live payload bytes. Zero initial headers terminate internally while preserving
  `$420C`, including the indirect-pointer read effects described in the
  [prefetch validation](docs/issue-31-validation.md). Writing `$420C` does not
  trigger initialization. Subsequent rows reload descriptors and indirect
  pointers in the HBlank ending the preceding row, after all eligible channel
  payloads. Terminating indirect reads publish their pointer/table effects,
  counting later enabled, unterminated channels; `$420C` stays programmed.
  Prepared metadata survives later table edits while payload bytes stay live.
  The [row-end validation](docs/issue-33-validation.md) documents the ordered
  algorithm and the last-channel zero-header derivation. CPU writes to `$43xA`
  update all eight live counter bits while preserving the prepared transfer/hold
  decision for the next event. The subsequent decrement uses the written value,
  then evaluates repeat and exhaustion. A live `$00` wraps to `$FF`; only a
  fetched zero descriptor terminates. Frame initialization still replaces
  pre-initialization writes with table metadata. The
  [live-counter validation](docs/issue-37-validation.md) distinguishes these
  derived effects from descriptor-fetch behavior. `dma` and `hdma` remain partial:
  startup/alignment and full overhead timing, arbitrary mid-frame enabling, same-channel contention, exact electrical open-bus behavior and the
  complete mode-interaction matrix remain separate work. HBlank status and
  whole-line rendering stay at 1096 master clocks; independent scanline HDMA
  eligibility is at 1112 (H=278), serviced at the next CPU/DMA bus boundary.
  This maps the documented activity phase to service eligibility without
  asserting an earlier hardware request edge or exact first-byte alignment.
  Initialization and byte timing retain their approximate scheduler conventions;
  the [phase record](docs/issue-35-validation.md) separates these from source facts.
- Planar BG modes, tilemaps, scroll/mosaic, sprites, priorities, windows and
  color math, plus static Mode 7 fixed-point transforms. BG1 direct color is
  supported in Modes 3/4 and Mode 7 (including EXTBG), with tile palette
  contributions in Modes 3/4, transparency and the existing composition pipeline.
  See the
  [direct-color validation](docs/issue-11-validation.md) for numerical, rendering
  and original CPU-executed guest coverage. Non-mosaic Modes 2/4 support BG3
  offset-per-tile addressing for BG1/BG2, including independent enable bits,
  fine-scroll preservation, BG3 screen layouts and 8×8/16×16 tile addressing.
  The [offset validation](docs/issue-19-validation.md) records coordinate vectors,
  original CPU-executed guests and baseline failures. `ppu-offset` and `ppu-bg`
  remain partial. Non-mosaic Mode 5 BG1/BG2 and Mode 6 BG1 now use rectangular
  16×8/16×16 hires cells, full-dot horizontal scroll and independent even-sub /
  odd-main output samples. Ordinary non-interlaced hires frames expose native
  512×224 packed RGBA; ordinary low-resolution frames retain 256×224. Core/Wasm
  geometry and byte length drive browser drawing and runner PPM output. Display
  shape and scale controls continue to count 256 full dots horizontally.
  A frame containing hires rows is promoted to 512 samples, duplicating earlier
  low-resolution dots and subsequent low-resolution rows; it shrinks only at
  the next low-resolution row zero. This safe storage policy does not verify
  physical switching/fetch timing. The [hires validation](docs/issue-49-validation.md)
  records specifications, equations, original CPU guests and transition checks.
  `ppu-hires` and `ppu-raster` are partial.
  Non-mosaic Mode 6 BG1 also supports independent H/V offsets from raw BG3
  descriptors, with full-dot columns and retained fine scroll. Its
  [offset validation](docs/issue-51-validation.md) records source-derived units,
  numerical boundaries, original CPU guests, baseline failures and gate results.
  SETINI bit 3 also enables 512-sample pseudo-hires in low-resolution modes:
  each full dot supplies even-sub / odd-main phases without changing BG tile,
  scroll, offset or Mode 7 coordinates. Tested support is non-interlaced,
  non-mosaic, EXTBG disabled, CGADSUB=$00 and CGWSEL=$00 (or $02), with
  independent TM/TS, TMW/TSW layer windows, CGRAM[0] for both displayed backdrops,
  brightness and forced blank. The same packed-frame promotion policy applies.
  The [pseudo-hires validation](docs/issue-53-validation.md) records literal
  pixels, CPU-executed guests, baseline counterexamples and Wasm/canvas checks.
  Static non-interlaced OBJs use independent width/height for all eight OBSEL
  selectors, including 16x32 and 32x64 rectangles. Vertical flips reverse rows
  within each stacked square half; character increments retain independent
  nibble wrapping and name-table selection. The
  [OBJ size validation](docs/issue-55-validation.md) records source sections,
  coordinate derivations, independent pixel crops, exact-baseline failures,
  original CPU-built cartridges and actual Wasm/canvas checks. Non-interlaced
  OBJ evaluation selects 32 objects and admits 34 eight-pixel tiles in reverse
  object order, with clipped-tile accounting, X=-256's counting exception and
  stable programmed priority rotation. STAT77 overflow flags accumulate until
  the frame boundary, where forced blank inhibits clearing. The
  [OBJ limit validation](docs/issue-57-validation.md) records the specification
  contract, independent survivor vectors, CPU status/lifetime guests and actual
  Wasm/canvas checks. `ppu-objects` remains partial: physical evaluation/fetch
  timing, rotation oddities, interlace and hires interactions remain outstanding.
  Mode 7 captures independent signed 13-bit H/V offsets through the same
  previous-byte latch as its matrix/center registers, while the BG1 ports also
  update ordinary planar scroll through its separate latch. The
  [Mode 7 scroll validation](docs/issue-59-validation.md) records interleaved
  writes, multiplication, identity pixel vectors and an original CPU guest
  observed natively and through actual Wasm/canvas output. Static, non-mosaic,
  non-interlaced 256-pixel Mode 7 EXTBG also supports BG2's seven-bit palette
  index, raw-index-zero transparency, per-pixel priority against all OBJ priorities,
  independent screen/window routing and bounded layer-selected color math.
  BG1 retains eight-bit direct color with EXTBG; BG2 remains paletted. The
  [EXTBG validation](docs/issue-61-validation.md) reconciles the specifications,
  corrects the old BG1 assertion and records original CPU-built native/browser
  evidence and exact-baseline failures. Static signed fractional transforms now
  clip offset-minus-center differences
  and truncate each origin product separately, sharing the corrected sample
  across BG1 and EXTBG BG2. The [transform validation](docs/issue-63-validation.md)
  records source reconciliation, literal signed/flip/screen-over edge vectors,
  exact-baseline counterexamples and original native/Wasm/canvas guests.
  [Screen-row validation](docs/issue-65-validation.md) reconciles Fullsnes's
  visible SCREEN.Y=1..224 with framebuffer rows 0..223: Mode 7 adds one before
  vertical flipping in the shared BG1/EXTBG sampler. Original CPU guests with
  nonzero B/D exercise first/interior/last rows through the native scheduler,
  runner PPM, Wasm and canvas. Physical fetch timing remains unverified.
  `ppu-mode7` remains partial: mosaic, interlace/overscan,
  pseudo-hires composition, multiplication timing/interference, physical reset
  retention and fetch/raster interactions remain.
  Raster output now advances with elapsed master clocks, preserving emitted
  pixels before CPU/DMA/HDMA register commits. The tested live subset is ordinary
  NTSC non-interlaced 256-pixel output: INIDISP forced blank/brightness and COLDATA
  fixed-color math, including non-mosaic Mode 1 BG1. Pixel x is provisionally
  emitted at H=`92+4*x`; a write at that edge affects the following pixel.
  This **PROVISIONAL / HARDWARE UNVERIFIED** convention uses the picture interval
  H=88..1112, independently of the HBlank flag at 1096 and CPU IRQ counters.
  Static Mode 0–7 and 256/512 geometry use the same compositor; hires phase-pair
  emission and cached scanline OBJ evaluation do not establish fetch accuracy.
  The [raster validation](docs/issue-107-validation.md) records literal timing
  vectors, an original MIT CPU/DMA ROM, native/Wasm snapshots and actual gates.
  Math-enabled pseudo-hires,
  color-window clipping/prevention interactions, ordinary-hires composition,
  hires mosaic/color-math/window/OBJ accuracy,
  mosaic/offset interactions, timed mosaic state, other mid-scanline fetch effects,
  interlace/overscan/PAL, physical object overflow timing/rotation oddities and
  Mode 7 transform edge behavior and EXTBG interactions beyond the static scope
  above are outside the tested targets.
  `ppu-color` remains partial:
  comprehensive window logic, clipping/prevention interactions, subtraction/
  saturation, halving and brightness coverage still need work. VRAM writes obey
  forced/VBlank access and still increment when blocked. VRAM read-buffer fetches
  likewise require forced blank or VBlank, including address-write prefetch;
  HBlank and scanline 0 do not grant access. Reads return the old buffered byte,
  and selected-port reads attempt refill before incrementing. The increment
  still occurs when access is blocked.
  Unavailable fetches retain the buffer as a deterministic approximation; exact
  invalid-fetch bits and physical access/blanking-transition timing remain
  unverified. The [VRAM validation](docs/issue-41-validation.md) records source
  qualifications, the operation/state matrix, CPU/DMA/HDMA vectors and original
  CPU guests. `ppu-ports` remains partial. VRAM prefetch,
  OAM/CGRAM write pairs, latched counters and separate PPU read buses have
  numerical regressions. WRIO starts at `$FF`; bit 7 gates SLHV and falling
  edges capture counters. STAT78 resets both read selectors and acknowledges
  the latch flag only with the gate high. `Machine::reset` uses the same initial
  state; physical warm-reset retention remains unverified.
  OAM ports distinguish software access in forced/VBlank from rendering-owned
  addressing during active display, HBlank and scanline 0. Either address write
  reloads the whole programmed word and even phase. VBlank access begins at
  V=225/H=0; the distinct automatic reload occurs at H=10 dots (40 master
  clocks) when forced blank is clear. Qualified first-VBlank INIDISP writes
  separately restore that address. The [reload validation](docs/issue-45-validation.md)
  supersedes the earlier H=0 reload convention, with numerical CPU/DMA vectors
  and an original executed guest. Latch retention and coincident-access ordering
  remain model policy/assumptions; `scheduler` and `ppu-ports` remain partial.
  Even high-table writes also capture the shared low-byte latch. Without an object-fetch
  pipeline, rendering uses a deterministic two-byte high-table substitute;
  its destinations, returned bytes and preserved latch/phase are approximation
  policy, not hardware-verified corruption. The [OAM validation](docs/issue-43-validation.md)
  records the source disagreement about forced-blank exit and the selected rule.
  CGRAM data ports now distinguish software-addressed forced/VBlank and HBlank
  transfers from rendering-owned accesses. Their shared byte selector, staged
  low-byte latch, paired seven-bit-high commits and PPU2 read-bus bit are retained
  across CPU/DMA/HDMA paths. Without a pixel-fetch pipeline, active accesses use
  color 0 as a deterministic substitute. The entire HBlank access window,
  scanline-0 ownership and retention of phase/latch across ownership changes
  remain model policy. The [CGRAM validation](docs/issue-47-validation.md) records
  the source conflict, operation/state table, independent vectors, original CPU
  guest and baseline counterexamples. `ppu-ports` remains partial: exact
  rendering-owned OAM/CGRAM corruption, unresolved phase/latch retention,
  physical access/blanking latency and dot-level arbitration remain outstanding.
  The selected games update video memory during forced/VBlank.
- SPC700 execution/timers and CPU communication using a firmware-free,
  high-level IPL upload protocol. All licensed SPC semantic tests pass; IPL
  instruction timing and general firmware execution are not emulated.
  Running timers use eight-bit wrapping counting stages and post-increment
  equality against live targets, including zero as 256. The
  [timer validation](docs/issue-83-validation.md) records hardware-source
  reconciliation, boundary/control vectors for all three timers, an original
  uploaded SPC700 guest and whole/irregular tick comparisons. Ordinary timer
  prescalers run continuously while disabled; rising enable clears counting
  and output without changing phase, and repeated enable retains both. The
  [prescaler validation](docs/issue-85-validation.md) adds all-timer phase and
  transition vectors and an instruction-timed uploaded guest. Ordinary reads
  of TEST `$00F0`, CONTROL `$00F1` and timer targets `$00FA–$00FC` return zero
  independently of backing RAM, while supported writes and timer state are
  preserved. The [readback validation](docs/issue-87-validation.md) attributes
  these values and records original API tests and an uploaded SPC700 guest,
  including page-1 direct-page controls. Initial phase zero is an emulator
  convention, not physical power-on alignment. `spc` remains partial:
  TEST clock controls, physical instruction/access timing, communication races,
  SLEEP/STOP differences, remaining register semantics, reset retention
  and comprehensive instruction semantics remain unresolved or incompletely
  tested.
  DSP provides BRR voices, Gaussian interpolation, ADSR/gain, signed stereo
  mixing, five-sample key-on delay and FIR echo. Numerical tests cover the
  selected game's filter-0 BRR, interpolation/overflow, direct gain, pitch,
  release/retrigger and deterministic 32 kHz output. ADSR and dynamic GAIN use
  one cyclic 30,720-sample rate counter with rate-specific phase offsets. The
  [envelope validation](docs/issue-13-validation.md) covers every rate over two
  periods, selected envelope boundaries, an uploaded original SPC700 guest and
  APU partition invariance. The [hidden-envelope validation](docs/issue-75-validation.md)
  adds per-sample pre-clamp candidates, unsigned bent-GAIN decisions during
  rate holds, immediate phase tracking and selected live-mode/lifecycle vectors,
  with a second uploaded guest and exact PCM/register partition checks.
  `dsp-envelope` remains partial: exhaustive ADSR/GAIN transitions and write
  combinations, physical startup/reset retention, DSP subcycle register sampling
  and SPC/DSP races remain unverified. One shared
  15-bit noise generator uses that same counter and FLG rate, with per-voice
  NON source selection before envelope scaling; BRR/pitch/ENDX continue while
  noise is selected. The [noise validation](docs/issue-15-validation.md) covers
  all rates, shared routing, signed PCM/OUTX, continuity, an original uploaded
  SPC700 guest and APU partition invariance. Noise remains partial: subcycle
  NON/FLG sampling and register-write races remain unverified. Sample-level PMON
  routes each preceding voice's full-resolution post-envelope output, including
  noise, through signed pitch arithmetic and bounded interpolation advancement.
  The [pitch validation](docs/issue-17-validation.md) covers routing, rounding,
  high increments/saturation, live writes, noise interactions, an original SPC
  guest and APU partition invariance. Pitch remains partial: DSP subcycle register
  sampling, torn pitch writes, SPC bus timing and register/RAM races are outside
  this implementation. The [echo validation](docs/issue-71-validation.md)
  reconciles fixed-ESA/EDL FIR history order, input/product rounding, intermediate
  wrap and final saturation, signed feedback/volumes and even RAM writeback.
  Original numerical vectors and an uploaded SPC700 guest cover these consumers,
  delay/history/address wraps, mute/write-disable and APU partition invariance.
  Dry and EON-selected send accumulators saturate independently after each voice
  in ascending order, before master scaling and feedback. The
  [mixing validation](docs/issue-73-validation.md) records independent positive/negative
  overflow and cancellation vectors, stereo/echo controls, an original uploaded
  SPC700 guest and multi-voice APU partition checks. All 24 supplied inventory
  scopes are now 23 partial (including `ppu-raster`), `pal` unimplemented, none verified.
  `dsp-echo` and `dsp-timing` remain partial: live echo-register sampling, DSP
  subcycle register/RAM interactions, SPC bus synchronization and physical
  startup/reset behavior remain outstanding.
  Signed endpoint narrowing follows the documented 16-bit arithmetic with
  research-emulator corroboration; no physical-device verification is claimed.
  The [live-directory validation](docs/issue-77-validation.md) reconciles per-sample
  directory refresh with stable loop-word RAM, DIR and SRCN changes. Looping uses
  the current selected loop word; only KON selects the start word. Numerical
  stereo/register vectors, address wraps, simultaneous voices, an original
  uploaded SPC700 guest and APU partition checks cover this bounded behavior.
  The [terminal-header validation](docs/issue-79-validation.md) reconciles
  immediate envelope zero/release on BRR `01` with continued silent decoding,
  live end-bit redirection and ENDX clear/reassert. Original signed filter-0
  PCM/register vectors, ordinary KOFF controls, an uploaded SPC700 guest and
  whole/irregular APU partitions cover the bounded scalar API. All six new
  public tests failed behaviorally on the baseline; on 2026-10-24, all 420
  workspace tests, 37 browser checks and required source-built hardware gates
  passed, with unchanged cleared-game build hashes. Physical header prefetch
  and publication timing are still unresolved.
  The [KON waveform-priming correction](docs/issue-89-validation.md)
  supersedes the empty startup history retained by Issues #77/#79/#81.
  Three four-sample groups decode during initialization independently of pitch;
  after five silent calls, call 6 outputs window 0–3 at phase zero. Pitch zero
  holds that window; pitch changes resume without decoding preloaded samples
  twice. Initial `01` still selects zero envelope/release; priming alone never
  sets ENDX. Original signed filter-0 vectors and an uploaded SPC700 guest
  cover PCM, ENVX, OUTX, ENDX, holds, resume, retrigger and voice isolation.
  All five new tests fail behaviorally on the exact evaluation baseline.
  See the validation record for executed workspace, browser and fixture gates.
  [Preceding-envelope application](docs/issue-91-validation.md) now captures
  voice output and ENVX before advancing the envelope. Dry mix, OUTX, adjacent
  PMON and EON sends share that output. Call five initializes the envelope while
  staying silent; call six consumes it. Original public vectors, an uploaded
  SPC700 guest and partition checks cover live GAIN, ADSR events/holds, release,
  retrigger and counter wrap. Physical later-block lookahead, subcycle publication,
  live KON-delay selection, register/RAM races and reset retention remain unresolved.
  [BRR predictor conformance](docs/issue-93-validation.md) adds independent
  full-amplitude arithmetic, signed rounding/saturation/wrap anchors for filters
  1–3, sequential/loop history and predictor-dependent KON continuation. The
  exact baseline passes the bounded matrix, so decoder behavior is retained.
  Public PCM/OUTX and an original uploaded SPC700 guest independently constrain
  both whole and irregular tick runs.
  `dsp-voices` remains partial: exhaustive interpolation phases, simultaneous
  key/mixing combinations, KON history retention, KON-delay selection
  changes and physical header/directory/key timing remain. Hidden
  envelope corrections also remain unverified.
  Browser tests bound device-clock drift, queue duration and live sources,
  including main-thread stalls and repeated pause/reset/play.
- Other enhancement chips, SPC7110 RTC, ExLoROM/ExHiROM, PAL and broad commercial
  compatibility are unsupported. Unsupported cartridge hardware/region errors
  are explicit. High-resolution ROM behavior may render incorrectly rather
  than being rejected.

## Contributing

Follow the [development flow](docs/development-flow.md),
[test and CI performance principles](docs/development-flow.md#test-and-ci-performance-principles),
[review guidelines](docs/review-guidelines.md), and [agent guidance](AGENTS.md).
