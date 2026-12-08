# Shionari no Misshitsu (潮鳴りの密室)

Created by takahirox with AI assistance, 2026.

Copyright © 2026 takahirox, to the extent applicable law recognizes copyright
or other protectable rights. **All rights reserved.**

The maintainer authorizes inclusion and distribution of the unmodified
`demos/shionari.sfc` ROM in the `takahirox/snes-rust` GitHub repository and through
its official, publicly accessible GitHub Pages emulator demo. Visitors may access
and play the bundled demo. No broader license to separately redistribute, modify,
sublicense, or commercially exploit the game/embedded assets is granted by this
notice. This does not limit rights provided by applicable law or GitHub's
applicable terms.

The repository's MIT license for emulator source code **does not apply to this
game ROM or its embedded content**. This notice retains whatever rights legally
exist; it does not assert that every AI-generated element qualifies for copyright
protection in every jurisdiction.

## Provenance and exact artifact

- File: `demos/shionari.sfc` (published unchanged as `shionari.sfc`).
- Size: 524,288 bytes; headerless ordinary LoROM, 8 KiB battery-backed SRAM.
- SHA-256: `1132c59cfba4cc7b0c1a7d7957b4b5de84c6038e0e061ca2e6372f8b8b4a01ca`.
- Added in [PR #109](https://github.com/takahirox/snes-rust/pull/109).
- Authorship and distribution authorization: the maintainer's
  [Issue #110 clarification](https://github.com/takahirox/snes-rust/issues/110#issuecomment-6502461333).
  The code, story, graphics, audio and other embedded assets were created for this
  game with AI assistance under the maintainer's direction. The maintainer reports
  no knowingly incorporated third-party licensed assets and no known required
  third-party asset notices. Any later identified third-party component requires
  explicit license/attribution handling before redistribution.

# Yonaki Kane (夜鳴き鐘)

Created by takahirox with AI assistance, 2026.

Copyright © 2026 takahirox, to the extent applicable law recognizes copyright
or other protectable rights. **All rights reserved.**

The same authorization and limits as above apply to the unmodified
`demos/yonaki.sfc` ROM: the maintainer authorizes its inclusion and distribution
in the `takahirox/snes-rust` GitHub repository and through its official, publicly
accessible GitHub Pages emulator demo, and visitors may access and play it. No
broader license is granted. The repository's MIT license for emulator source code
**does not apply to this game ROM or its embedded content**.

## Provenance and exact artifact

- File: `demos/yonaki.sfc` (published unchanged as `yonaki.sfc`).
- Size: 3,145,728 bytes; headerless ordinary LoROM, 8 KiB battery-backed SRAM.
- SHA-256: `d6bdad09d6f5205a79b1c8e5b4d68fbf1e0a558902985f6c46436bfbcd9860c6`.
- Added for [Issue #126](https://github.com/takahirox/snes-rust/issues/126) and updated to the current build for
  [Issue #130](https://github.com/takahirox/snes-rust/issues/130), [Issue #132](https://github.com/takahirox/snes-rust/issues/132) and
  [Issue #138](https://github.com/takahirox/snes-rust/issues/138). Their bodies record
  the maintainer's authorship and distribution authorization.
- Updated for [Issue #152](https://github.com/takahirox/snes-rust/issues/152): the maintainer's
  snes-roms working tree (base commit `6da6766`) removes full-background dimming during figure changes, prepares the new composition while the old
  VRAM image stays visible, then transfers the affected columns during V-blank.
- Updated for [Issue #155](https://github.com/takahirox/snes-rust/issues/155): the same working tree
  adds eight gradual figure-only dissolve stages, with at least 32 animation frames. It compares
  the settled/target pictures and transfers only changed tiles while retaining the photo palette
  and text. Larger multi-figure updates take longer. See the
  [validation and captures](../docs/issue-155-validation.md). Public SFC Kamaitachi no Yoru gameplay
  informed the pacing; no artwork, ROM data or code from that game is included.
- Updated for [Issue #168](https://github.com/takahirox/snes-rust/issues/168) from the same
  maintainer working tree. Ordinary scenes keep their brightness when narration begins.
  Holding R dims the photo for reading and holding L hides the text layer, including
  when both buttons are held. Chapter names label bookmarks and the story flows directly
  into each scene.
- Updated for [Issue #172](https://github.com/takahirox/snes-rust/issues/172): the
  maintainer's validated snes-roms working-tree build (base commit `6da6766`) adds
  a one-pixel dark outline to narration and choices using the same Shinonome glyphs.
- Updated for [Issue #178](https://github.com/takahirox/snes-rust/issues/178) from the
  committed [snes-roms release](https://github.com/takahirox/snes-roms/commit/10fb57baa5ff425c1b11f2cd58ff82fbae095ea3).
  Its `dist/yonaki.sfc` combines the 3 MiB packed assets, frame scheduler, and save recovery with
  the reading controls, outlined text, continuous chapter transitions, and silhouette dissolves.
- Updated from the maintainer's validated snes-roms commit `1334304`:
  the culprit is typed on the name entry grid, most choices continue the sentence above them, a
  guest register precedes a new game, and the scenario's clues and pacing are revised. Saves from
  earlier builds start fresh.
- Updated from the maintainer's validated snes-roms commit `abd348e`: the night photographs and
  figures from the first bell to the end of the main story are shown (an unlifted darkness had
  hidden them), story lines are 24 px apart with seven lines a page, reveals open a new page, and
  close-ups inside a scene change the picture under the text. Saves from earlier builds start fresh.
- Updated from the maintainer's validated snes-roms commit `fd70486`: the photo keeps one
  brightness from its fade-in (only the menu, scripted darkness and a held R dim it), all
  photos are lifted for the night scenes, silhouettes use their original blue tint, and
  holding L and R together dims and hides the text as in Issue #168.
- Updated from the maintainer's validated snes-roms commit `5f57342`: the story opens on the bus
  without the narration before it, the guest register is shown over the inn at dusk, a far bell
  precedes the title, and twenty seconds on the title play a demo of the chapter 1 lounge until a
  button is pressed. The demo keeps no read marks, flags or endings.
- Updated from the maintainer's validated snes-roms commit `c651fb8`: lines containing the
  player's names are wrapped for the names' actual lengths instead of the longest possible names.
- Updated from the maintainer's validated snes-roms commit `a9e84b2`: both leads have full names
  with fixed family names, the player sets only their given names, and the two call each other by
  them. Saves from earlier builds start fresh.
- Updated from the maintainer's validated snes-roms commit `8272ae2`: an opening plays at power-on
  (night shots of the valley, the inn, the empty bath and the bell, with three typed lines) and the
  title comes out of a white flash; any button skips it.
- Updated from the maintainer's validated snes-roms commit `13dc4c4`: the opening is told without
  words (a takahirox logo and credit, then rain, the inn and faster cuts down to the bell, with the
  title music starting only on the title), New Game picks one of three bookmarks shown as a photo,
  the guest register and name entry stand on a photo of the register, and START no longer backs
  out of the title's screens.
- Updated from the maintainer's validated snes-roms commit `3a759d4`: the opening shows the credit
  (作 takahirox) once instead of a separate maker's mark followed by the credit.
- Updated from the maintainer's validated snes-roms commit `6a7b932`: the opening moves (rain over
  the pictures, the credit and the title written with a brush, a red seal, a figure in the
  lightning, the bell's tolls running through the picture, hair spreading over the bath's water)
  and the title lettering is a brush typeface.
- Updated from the maintainer's validated snes-roms commit `dc720b5`: the opening has no credit; it
  goes from the rain on black straight to the lightning.
- Updated from the maintainer's validated snes-roms commit `7586194`: the opening's rain falls
  slower, sparser and dimmer.
- Updated from the maintainer's validated snes-roms commit `26e3590`: the title is written in its
  stroke order (strokes traced by hand over the lettering), and the rain starts without a still
  frame.
- Updated from the maintainer's validated snes-roms commit `e920cc0`: the opening is about 18 s of
  fragments (close-ups seen in the lightning, the bell once, the bath's water, the title); the
  rain on screen and the hair in the bath are gone.
- Updated from the maintainer's validated snes-roms commit `ff15d4f`: the opening is the title alone
  (rain heard on black, the title written in its stroke order, the bell, the title screen), and the
  title's demo plays from the bus in the prologue.
- Updated from the maintainer's validated snes-roms commit `7d64cd1`: before the title, the rain
  stops and the bell strikes in a white flash with a figure under a bell for three frames, and ink
  runs down from the title as it turns dark red.
- Updated from the maintainer's validated snes-roms commit `c609562`: the text is set in
  Shinonome 14-dot (16 characters a line) and starts lower on the screen, choices appear one
  after another, and choosing always continues on a new page.
- Updated from the maintainer's validated snes-roms commit `326fe63`: the text is set in the
  M+ BITMAP FONTS 12-dot Gothic (12 × 13 dots), 19 characters a line and 8 lines a page.
- Updated from the maintainer's validated snes-roms commit `15ce8b6`: the sentence chosen at an inline
  choice is typed at the text speed on the new page instead of appearing at once.
- Updated from the maintainer's validated snes-roms commit `f5c39ec`: after that sentence the game
  waits for a button before the story goes on.
- Updated from the maintainer's validated snes-roms commit `2629329`: the name entry no longer
  shows the （名前） note after the blanks.
- Updated from the maintainer's validated snes-roms commit `6e55a6e`: the prologue stays on the
  bus picture through the sentence about the fog instead of cutting to the valley and back.
- Updated from the maintainer's validated snes-roms commit `6eb060e`: the story is set in 14-dot
  type again, 16 characters by 8 lines 22 px apart, with even margins inside the photo.
- Updated from the maintainer's validated snes-roms commit `4ef8563`: the story page follows
  measurements of SFC Kamaitachi no Yoru's layout (12-dot M+ glyphs, 19 characters by 8 lines 23 px
  apart, light grey ink with a drop shadow) and the story's photos fade in already dimmed under the
  text; holding L shows them at their own brightness, and R no longer dims. No artwork, ROM data or
  code from that game is included.
- Updated from the maintainer's validated snes-roms commit `e5421e3`: the photos are stretched over
  the whole screen instead of leaving black bands above and below, and the story dims them less.
- Updated from the maintainer's validated snes-roms commit `baee01f`: the story's photos are
  dimmed by one step instead of eight, close to their own brightness.
- Updated from the maintainer's validated snes-roms commit `8a795d8`: the story's photos are
  dimmed by two steps.
- Updated from the maintainer's validated snes-roms commit `8e46109`: the story's photos are
  dimmed by three steps.
- Updated from the maintainer's validated snes-roms commit `1b86709`: on the prologue's bus
  Chihiro sits in the near left seat instead of halfway down the right-hand row.
- Updated from the maintainer's validated snes-roms commit `1cd4552`: Chihiro stays on screen
  through the bus scene instead of leaving whenever she stops talking.
- Updated from the maintainer's validated snes-roms commit `44e821a`: the bus text seats
  Chihiro in front of the narrator, as the picture does, instead of beside him.
- Updated from the maintainer's validated snes-roms commit `4d26539`: the silhouettes are a
  lighter blue so that they stand out from the dark photos.
- Updated from the maintainer's validated snes-roms commit `5e52d06`: the silhouettes are a
  blue halfway between the earlier dark blue and that lighter blue.
- Updated from the maintainer's validated snes-roms commit `941f439`: the title plays five demos
  in turn, each showing the story's own screens.
- Updated from the maintainer's validated snes-roms commit `061e3cb`: the game saves by
  itself, and a bookmark whose play has reached an ending can start its chapters again.
- The code, story, music, sound effects and SPC700 driver were created for this
  game with AI assistance under the maintainer's direction; instruments are
  synthesised, not sampled. Background photographs and character silhouettes were
  generated for it with Codex CLI's built-in image generation.
- Known third-party font notices: the title lettering images were rendered from Yuji Syuku (The
  Yuji Project Authors), and the ending's 終 from Noto Serif
  CJK JP (Google/Adobe), both under the SIL Open Font License 1.1; body text glyphs come
  from the M+ BITMAP FONTS 12-dot Gothic (Copyright 2002-2005 COZ; free to use, copy and distribute,
  with or without modification). No font software is
  embedded. The maintainer reports no other knowingly incorporated third-party
  licensed assets. Any later identified third-party component requires explicit
  license/attribution handling before redistribution.

## Other ROMs

These are the site's only bundled games. Castle Platformer, Memory Game and the
original diagnostics are test-only fixtures governed by their existing
[cleared-game audit](../tests/roms/CLEARED-GAMES.md) and test notices. They were
not shipped by the previous browser app and remain outside the production
artifact. User-supplied local ROMs have their own rights and are never uploaded;
battery SRAM stays in the visitor's browser storage.
