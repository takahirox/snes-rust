import {
  addStoredProfile, decodeSram, encodeSram, hasPendingSram, hasSessionPendingSram, historyExists, historyPage, lockSaves,
  persistNewProfile, persistSram, readPendingSram, readProfiles, readSramData, readState,
  recoverSram, removeSram, removeState, sameSram, settlePendingSram, sramTimestamp, stageSram,
  readCheckpoint, stateExists, writeCheckpoint, writeProfiles, writeSramData, writeState,
} from './saves.js';

const $ = (id) => document.getElementById(id);
const canvas = document.querySelector('canvas');
const context = canvas.getContext('2d', { alpha: false });
let image = context.createImageData(256, 224);
const decoder = new TextDecoder();
let core, loaded = false, playRequested = false, running = false, activeHash = '', activeProfile;
let activeSram;
let saveBusy = false;
let audio, masterGain, nextAudio = 0, lastTime, debt = 0, saveClock = 0;
let keyboard = 0;
const virtualPointers = new Map(), virtualKeys = new Map();
const touchButtons = [...document.querySelectorAll('[data-button]')];
const dpad = document.querySelector('.dpad'), joystick = $('joystick');
const directionSelect = $('directional-input'), slideInput = $('slide-input'), adjacentButtons = $('adjacent-buttons');
const face = document.querySelector('.face-buttons');
const singles = [...face.querySelectorAll('button')].map(element => ({ element, bits: Number(element.dataset.button) }));
const [X, Y, A, B] = singles.map(region => region.bits);
const pairMasks = { XY: X | Y, XA: X | A, YB: Y | B, AB: A | B };
const pairs = [...face.querySelectorAll('[data-pair]')].map(element => ({ element, bits: pairMasks[element.dataset.pair] }));
const faceRegions = [...pairs, ...singles];
let operationError = '', persistenceError = '', restorePending = false, loading, pendingCartridge;
// Bundled demos by picker button id; each is fetched from the same origin and pinned.
const demos = {
  demo: { file: 'shionari.sfc', name: '潮鳴りの密室 / Shionari no Misshitsu', size: 524288, hash: '1132c59cfba4cc7b0c1a7d7957b4b5de84c6038e0e061ca2e6372f8b8b4a01ca' },
  'demo-yonaki': { file: 'yonaki.sfc', name: '夜鳴き鐘 / Yonaki Kane', size: 3145728, hash: 'd6bdad09d6f5205a79b1c8e5b4d68fbf1e0a558902985f6c46436bfbcd9860c6' },
};
const demoButtons = Object.keys(demos).map($);
function enableSources(enabled, pickerEnabled = enabled) {
  for (const button of [$('rom'), $('open-local'), ...demoButtons]) button.disabled = !enabled;
  $('change-cartridge').disabled = !pickerEnabled;
}
const bundledHashes = new Set(Object.values(demos).map(demo => demo.hash));
const sources = new Set();
// Pace by the confirmed 714732-master-clock NTSC non-interlaced field pair.
const frameMilliseconds = 1000 * 714732 / 2 / 21477272;
const audioLead = .04, maxAudioLead = .15, maxSources = 12;
const speedControls = $('speed-controls'), speedButton = $('hold-speed'), speedSelect = $('speed-multiplier');
const speedKey = 'snes-rust:speed';
function holdControl(button, code, trigger) {
  return { button, code, trigger, keys: new Set(), pointers: new Set(), pressed: false, blocked: false };
}
const speedHold = holdControl(speedButton, 'KeyF', 7);
const rewindHold = holdControl($('hold-rewind'), 'KeyR', 6);
const modifiers = [speedHold, rewindHold];
const heldDown = control => control.keys.size || control.pointers.size || control.pressed;
let playbackSpeed = 1, preview;
try {
  const saved = localStorage.getItem(speedKey);
  if ([...speedSelect.options].some(option => option.value === saved)) speedSelect.value = saved;
} catch { /* Best effort. */ }
function updateSpeed() {
  const multiplier = Number(speedSelect.value);
  const speed = !preview && heldDown(speedHold) ? multiplier : 1;
  speedButton.toggleAttribute('data-slow', multiplier < 1);
  speedButton.setAttribute('aria-pressed', String(speed !== 1));
  if (speed === playbackSpeed) return;
  playbackSpeed = speed;
  lastTime = undefined; debt = 0;
  flushAudio();
}
updateSpeed();
speedSelect.addEventListener('change', () => {
  updateSpeed();
  try { localStorage.setItem(speedKey, speedSelect.value); } catch { /* Best effort. */ }
});
function triggerDown(control, pads) {
  return pads.some(pad => pad?.mapping === 'standard' && pad.buttons[control.trigger]?.pressed);
}
function updateHolds() {
  if (!heldDown(rewindHold) && preview && !saveBusy) void finishRewind();
  updateSpeed();
}
function clearModifiers() {
  const pads = navigator.getGamepads?.() ?? [];
  for (const control of modifiers) {
    control.keys.clear();
    control.pressed = false;
    control.blocked = triggerDown(control, pads);
    for (const id of control.pointers) {
      if (control.button.hasPointerCapture(id)) control.button.releasePointerCapture(id);
    }
    control.pointers.clear();
  }
  if (preview && !saveBusy) endPreview();
  updateSpeed();
}
// Browser-wide preference, independent of cartridge/SRAM identity. Zero is mute;
// retain the last audible level so both slider-zero and the button can restore it.
const volumeKey = 'snes-rust:volume';
let volume = 100, lastNonzeroVolume = 100;
try {
  const saved = JSON.parse(localStorage.getItem(volumeKey));
  if (saved && Number.isInteger(saved.volume) && saved.volume >= 0 && saved.volume <= 100 &&
      Number.isInteger(saved.lastNonzeroVolume) && saved.lastNonzeroVolume > 0 && saved.lastNonzeroVolume <= 100) {
    volume = saved.volume; lastNonzeroVolume = volume || saved.lastNonzeroVolume;
  }
} catch { /* Audio preferences must never block gameplay when storage is unavailable. */ }
function updateVolume() {
  $('volume').value = volume;
  $('volume').setAttribute('aria-valuetext', volume ? `${volume}%` : '0% (muted)');
  $('mute').setAttribute('aria-label', volume ? 'Mute' : 'Unmute');
  $('mute').setAttribute('aria-pressed', String(volume === 0));
  $('volume-control').classList.toggle('muted', volume === 0);
}
function setVolume(value) {
  volume = value;
  if (volume) lastNonzeroVolume = volume;
  updateVolume();
  if (masterGain) {
    // One shared stage affects sources already scheduled as well as future ones.
    masterGain.gain.cancelScheduledValues(audio.currentTime);
    masterGain.gain.setTargetAtTime(volume / 100, audio.currentTime, .005);
  }
  try { localStorage.setItem(volumeKey, JSON.stringify({ volume, lastNonzeroVolume })); } catch { /* Best effort. */ }
  $('audio-status').textContent = '';
  if (volume) void activateAudio();
}
updateVolume();
// Pixel is always drawn first. A separate, non-interactive WebGL surface covers
// only its content box; the original canvas owns geometry, focus and fallback.
// No shader library, CPU pixel filtering or changes to the core framebuffer.
class CrtDisplay {
  constructor(source, select, status) {
    this.source = source; this.select = select; this.status = status;
    this.mode = 'pixel'; this.hasFrame = false;
    this.surface = document.createElement('canvas');
    this.surface.className = 'crt-display'; this.surface.hidden = true;
    this.surface.setAttribute('aria-hidden', 'true');
    this.surface.addEventListener('webglcontextlost', event => {
      event.preventDefault(); this.fallback('CRT graphics context lost.');
    });
    // Restoration never interrupts playback or overrides the current selection.
    // Rebuild all resources on the next explicit CRT choice.
    this.surface.addEventListener('webglcontextrestored', () => { this.status.textContent = 'CRT is available again. Select CRT to retry.'; });
    select.addEventListener('change', () => this.choose(select.value, true));
    new ResizeObserver(() => this.present()).observe(source);
    // Also catch DPR-only changes when moving between screens.
    window.addEventListener('resize', () => this.present());
    let saved;
    try { saved = localStorage.getItem('snes-rust:display'); } catch { /* Best effort. */ }
    // Only an explicit Pixel preference opts out of the default CRT presentation.
    this.choose(saved === 'pixel' ? 'pixel' : 'crt');
  }
  release() {
    const gl = this.gl;
    if (!gl) return;
    for (const query of this.queries ?? []) this.timer.deleteQueryEXT(query);
    this.queries = [];
    if (this.texture) gl.deleteTexture(this.texture);
    if (this.buffer) gl.deleteBuffer(this.buffer);
    if (this.program) gl.deleteProgram(this.program);
    this.texture = this.buffer = this.program = null;
  }
  fallback(reason) {
    this.mode = this.select.value = 'pixel'; this.surface.hidden = true;
    this.release();
    this.status.textContent = `${reason} Using Pixel. Select CRT to retry.`;
  }
  choose(mode, persist = false) {
    this.mode = this.select.value = mode;
    this.status.textContent = '';
    this.surface.hidden = true;
    if (mode === 'pixel') { this.release(); this.surface.remove(); }
    else {
      try { this.initialize(); this.source.after(this.surface); this.present(); }
      catch { this.fallback('CRT is unavailable on this device.'); }
    }
    if (persist) {
      try { localStorage.setItem('snes-rust:display', this.mode); } catch { /* Best effort; independent of SRAM. */ }
    }
  }
  initialize() {
    if (this.program) return;
    const gl = this.gl ??= this.surface.getContext('webgl', {
      alpha: false, antialias: false, depth: false, stencil: false,
      // Keep a paused frame and canvas capture intact between animation frames.
      preserveDrawingBuffer: true,
    });
    if (!gl || gl.isContextLost()) throw new Error('WebGL unavailable');
    const shaders = [];
    try {
      const compile = (type, source) => {
        const shader = gl.createShader(type); shaders.push(shader);
        gl.shaderSource(shader, source); gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error('Shader compilation failed');
        return shader;
      };
      this.program = gl.createProgram();
      gl.attachShader(this.program, compile(gl.VERTEX_SHADER, `
        attribute vec2 position;
        varying vec2 uv;
        void main() { uv = position * .5 + .5; gl_Position = vec4(position, 0., 1.); }
      `));
      gl.attachShader(this.program, compile(gl.FRAGMENT_SHADER, `
        #ifdef GL_FRAGMENT_PRECISION_HIGH
        precision highp float;
        #else
        precision mediump float;
        #endif
        uniform sampler2D frame;
        uniform vec2 sourceSize;
        uniform float scanStrength;
        varying vec2 uv;
        void main() {
          // Canvas supplies opaque display-encoded RGB. Filter in that same
          // space (no physical signal/colorimetry claim), with clamped edges.
          vec2 p = vec2(uv.x, (floor(uv.y * sourceSize.y) + .5) / sourceSize.y);
          vec2 dotStep = vec2(1. / 256., 0.);
          vec3 center = texture2D(frame, p).rgb;
          vec3 nearColor = (texture2D(frame, p - dotStep * .65).rgb +
                            texture2D(frame, p + dotStep * .65).rgb) * .5;
          vec3 wideColor = (texture2D(frame, p - dotStep * 1.5).rgb +
                            texture2D(frame, p + dotStep * 1.5).rgb) * .5;
          vec3 color = center * .78 + nearColor * .18 + wideColor * .04;
          color += (1. - color) * wideColor * .025;
          // At full strength, row centers remain bright and gaps lose at most
          // 7%. Fade out below 2.5 output samples/row to avoid mobile moire.
          color *= 1. - scanStrength * .035 * (1. + cos(uv.y * sourceSize.y * 6.2831853));
          gl_FragColor = vec4(color, 1.);
        }
      `));
      gl.linkProgram(this.program);
      if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) throw new Error('Shader link failed');
    } finally { for (const shader of shaders) gl.deleteShader(shader); }
    gl.useProgram(this.program);
    this.buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, -1,1, 1,-1, 1,1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(this.program, 'position');
    gl.enableVertexAttribArray(position); gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    this.texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.uniform1i(gl.getUniformLocation(this.program, 'frame'), 0);
    this.sizeUniform = gl.getUniformLocation(this.program, 'sourceSize');
    this.scanUniform = gl.getUniformLocation(this.program, 'scanStrength');
    this.maxSize = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
    this.textureWidth = this.textureHeight = 0;
    this.timer = gl.getExtension('EXT_disjoint_timer_query'); this.queries = [];
    this.cpuCost = this.cpuSamples = this.gpuCost = this.gpuSamples = this.workCost = this.workSamples = 0;
  }
  overBudget(cost, kind = 'cpu', frames = 1) {
    const sum = `${kind}Cost`, samples = `${kind}Samples`;
    this[sum] += cost;
    // The existing NTSC frame budget, averaged over a sustained two seconds
    // of work, rather than a machine-specific benchmark threshold. No gl.finish.
    this[samples] += frames;
    if (this[samples] < 120) return false;
    const slow = this[sum] / this[samples] > frameMilliseconds;
    this[sum] = this[samples] = 0;
    return slow;
  }
  observeWorkload(cost, frames) {
    // Include core catch-up/audio work: a small shader cost can still push an
    // already busy device past its frame budget. A callback that catches up
    // several guest frames has one frame budget for each frame it runs.
    if (this.mode === 'crt' && this.overBudget(cost, 'work', frames)) this.fallback('CRT exceeded the frame budget.');
  }
  present() {
    if (this.mode !== 'crt' || !this.hasFrame) return;
    try {
      const start = performance.now(), gl = this.gl, c = this.surface, s = this.source;
      // A deliberate change in playback rate should not bias the CRT fallback.
      const measure = playbackSpeed === 1;
      if (gl.isContextLost()) throw new Error('Context lost');
      const rect = s.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      // Bound fill cost on high-DPR phones and very large fullscreen displays.
      const ratio = Math.min(devicePixelRatio || 1, 2, this.maxSize / rect.width, this.maxSize / rect.height);
      const width = Math.max(1, Math.round(rect.width * ratio)), height = Math.max(1, Math.round(rect.height * ratio));
      if (c.width !== width || c.height !== height) { c.width = width; c.height = height; }
      gl.viewport(0, 0, width, height);
      if (this.textureWidth !== s.width || this.textureHeight !== s.height) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, s);
        this.textureWidth = s.width; this.textureHeight = s.height;
      } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, s);
      gl.uniform2f(this.sizeUniform, s.width, s.height);
      gl.uniform1f(this.scanUniform, Math.max(0, Math.min(1, (height / s.height - 1.5))));
      const timer = this.timer;
      if (timer) {
        const disjoint = gl.getParameter(timer.GPU_DISJOINT_EXT);
        while (this.queries.length && timer.getQueryObjectEXT(this.queries[0], timer.QUERY_RESULT_AVAILABLE_EXT)) {
          const query = this.queries.shift(), ms = timer.getQueryObjectEXT(query, timer.QUERY_RESULT_EXT) / 1e6;
          timer.deleteQueryEXT(query);
          if (!disjoint && this.overBudget(ms, 'gpu')) throw new Error('GPU frame budget exceeded');
        }
      }
      const query = measure && timer && this.queries.length < 4 ? timer.createQueryEXT() : null;
      if (query) timer.beginQueryEXT(timer.TIME_ELAPSED_EXT, query);
      try { gl.drawArrays(gl.TRIANGLES, 0, 6); }
      finally { if (query) { timer.endQueryEXT(timer.TIME_ELAPSED_EXT); this.queries.push(query); } }
      if (gl.getError() !== gl.NO_ERROR) throw new Error('Graphics error');
      if (measure && this.overBudget(performance.now() - start)) throw new Error('Renderer frame budget exceeded');
      c.hidden = false;
    } catch { this.fallback('CRT could not keep rendering.'); }
  }
}
const display = new CrtDisplay(canvas, $('display'), $('display-status'));

const keys = { ArrowUp: 0x800, ArrowDown: 0x400, ArrowLeft: 0x200, ArrowRight: 0x100, KeyZ: 0x8000, KeyX: 0x80, KeyA: 0x4000, KeyS: 0x40, KeyQ: 0x20, KeyW: 0x10, Enter: 0x1000, ShiftLeft: 0x2000, ShiftRight: 0x2000 };
const held = new Set();
const bytes = (pointer, length) => new Uint8Array(core.memory.buffer, pointer, length);
function check(ok) { if (!ok) throw new Error(decoder.decode(bytes(core.error_buffer(), core.error_len())) || 'Emulator operation failed'); }
function copyInput(data) { const pointer = core.input_buffer(data.length); if (!pointer) throw new Error('ROM exceeds the supported size'); bytes(pointer, data.length).set(data); }
function draw(prepared = false) {
  const width = prepared ? core.prepared_state_framebuffer_width() : core.framebuffer_width();
  const height = core.framebuffer_height();
  if (image.width !== width || image.height !== height) {
    canvas.width = width; canvas.height = height;
    image = context.createImageData(width, height);
  }
  const length = prepared ? width * height * 4 : core.framebuffer_len();
  const pointer = prepared ? core.prepared_state_framebuffer() : core.framebuffer();
  if (length !== width * height * 4) throw new Error('Invalid framebuffer geometry');
  // Reacquire memory after core calls, including frame growth/reset/replacement.
  image.data.set(bytes(pointer, length)); context.putImageData(image, 0, 0);
  display.hasFrame = true; display.present();
}
function showErrors() {
  const error = $('error');
  const message = [operationError, persistenceError].filter(Boolean).join('\n');
  if (error.textContent !== message) error.textContent = message;
}
function errorMessage(error) {
  return error.name === 'QuotaExceededError'
    ? 'Storage quota reached. Free up device storage and retry'
    : error.message || String(error);
}
function report(error) { operationError = errorMessage(error); showErrors(); }
function clearError() { operationError = ''; showErrors(); }
function warnBeforeUnload(event) {
  event.preventDefault();
  event.returnValue = true;
}
function saveBeforeUnload(event) {
  void save(event);
  if (hasSessionPendingSram()) warnBeforeUnload(event);
}
function updateUnloadGuard() {
  // A session-only journal can survive navigation and cartridge changes.
  if (activeSram || hasSessionPendingSram()) window.addEventListener('beforeunload', saveBeforeUnload);
  else window.removeEventListener('beforeunload', saveBeforeUnload);
}
updateUnloadGuard();
window.addEventListener('pageshow', updateUnloadGuard);

function trackSram(base, epoch) {
  activeSram = activeProfile ? {
    target: { id: activeProfile.id, base, epoch },
    recoveryId: crypto.randomUUID(),
    saveRevision: 0,
    clean: encodeSram(liveSram()),
  } : undefined;
  updateUnloadGuard();
}

function nextSramRevision(session) {
  // Keep same-size recovery writes possible even at localStorage quota.
  return (++session.saveRevision).toString(16).padStart(14, '0');
}

function adoptSramTarget(session, saved, data) {
  if (saved.id !== session.target.id) {
    session.recoveryId = crypto.randomUUID();
    $('save-status').textContent = 'This tab’s progress is in Recovery under Save data.';
  }
  session.target = saved;
  session.clean = data;
}

function persistActiveSram(data, revision = nextSramRevision(activeSram)) {
  const session = activeSram;
  const journal = session.pending;
  const removed = [journal, journal?.fallback].find(copy => copy?.storage.getItem(copy.key) === null);
  let replayed = session.replayCandidate;
  if (removed && (!replayed || removed.entry.revision > replayed.revision)) replayed = removed.entry;
  if (replayed) {
    // A removed journal may have been replayed or consumed by a state load.
    // Under the ROM lock, adopt its target only if the bytes and epoch still match.
    adoptSramTarget(session, persistSram(activeHash, replayed, { settled: true }), replayed.data);
    if (removed && removed === journal) session.pending = undefined;
    else if (removed) journal.fallback = undefined;
    session.replayCandidate = undefined;
    if (replayed.revision >= revision) return;
  }

  const { target, recoveryId, clean, pending } = session;
  const saved = persistSram(activeHash, { ...target, recoveryId, data, revision }, { dirty: data !== clean });
  adoptSramTarget(session, saved, data);
  const fallback = pending?.fallback;
  if (fallback && fallback.entry.revision < revision && saved.base === data) {
    fallback.storage.removeItem(fallback.key);
    pending.fallback = undefined;
  }
  if (pending && (pending.entry.revision === revision || (pending.entry.revision < revision && saved.base === data))) {
    // A regular autosave can durably replace a delayed lifecycle save.
    pending.storage.removeItem(pending.key);
    session.pending = undefined;
  }
}

function finishSramSave(error) {
  persistenceError = error ? `Could not persist SRAM: ${errorMessage(error)}. Keep this tab open to retain the current save. Cartridge changes are blocked until saving succeeds.` : '';
  showErrors();
  return !error;
}

async function save(lifecycleEvent) {
  if (!activeSram) return true;
  if (restorePending) return false;
  const session = activeSram, hash = activeHash;
  const data = encodeSram(liveSram());
  const revision = nextSramRevision(session);
  let pending;
  const dirty = data !== session.clean;
  if (lifecycleEvent && (dirty || session.pending)) {
    try {
      if (session.pending?.entry.data !== data) {
        const previous = session.pending;
        const fallback = previous?.durable ? previous : previous?.fallback;
        // A session write can reuse the same key. Check for replay before it
        // replaces a missing session entry, and check shared storage afterward.
        const sessionReplayed = previous && !previous.durable && previous.storage.getItem(previous.key) === null;
        const entry = { ...session.target, recoveryId: session.recoveryId, data, revision };
        const journal = stageSram(hash, entry, previous?.key);
        const retained = journal.durable ? undefined : fallback;
        session.pending = { ...journal, entry, fallback: retained };
        for (const copy of [previous, previous?.fallback]) {
          if (!copy) continue;
          if ((copy === previous && sessionReplayed) || copy.storage.getItem(copy.key) === null) {
            if (!session.replayCandidate || copy.entry.revision > session.replayCandidate.revision) {
              session.replayCandidate = copy.entry;
            }
            if (copy === retained) session.pending.fallback = undefined;
          } else if (copy !== retained && (copy.storage !== journal.storage || copy.key !== journal.key)) {
            copy.storage.removeItem(copy.key);
          }
        }
      }
      pending = session.pending;
    } catch (error) { finishSramSave(error); }
    // Session storage survives navigation and is erased on tab close. Warn
    // if the current bytes have no durable journal yet.
    if (lifecycleEvent.type === 'beforeunload' && dirty && !pending?.durable) {
      warnBeforeUnload(lifecycleEvent);
    }
  }
  try {
    return await lockSaves(hash, () => {
      if (session !== activeSram) return true;
      if (restorePending) return false;
      if (pending && session.pending !== pending) return true;
      persistActiveSram(data, pending?.entry.revision ?? revision);
      return finishSramSave();
    });
  } catch (error) {
    return session === activeSram && !restorePending ? finishSramSave(error) : !restorePending;
  }
}
function restoreSave() {
  // The candidate remains separate until its save has been read and validated.
  // Failed restoration leaves the inserted machine and recoverable SRAM intact.
  restorePending = true;
  const { hash, name, remember, session } = pendingCartridge;
  try {
    const size = core.prepared_sram_len();
    const catalog = size ? readProfiles(hash, { initialize: true }) : null;
    let pendingError;
    if (size) {
      try { settlePendingSram(hash, size); }
      catch (error) { pendingError = error; }
    }
    const profile = catalog ? requireProfile(catalog, catalog.selected) : null;
    const base = profile ? readSramData(hash, profile.id) : null;
    const saved = decodeSram(base, size);
    if (saved !== null) copyInput(saved);
    check(core.commit_rom(saved !== null ? 1 : 0));
    activeHash = hash; activeProfile = profile; loaded = true;
    trackSram(base, profile?.epoch);
    resetHistory();
    $('save-status').textContent = pendingError ? `Could not finish saving SRAM: ${errorMessage(pendingError)}. Open Save data to retry.` : '';
    $('current-game').textContent = name;
    $('current-game').title = name;
    $('placeholder').hidden = true;
    pendingCartridge = undefined; restorePending = false; persistenceError = '';
    if (remember) rememberCartridge(hash, name, remember);
    if (session) resumeMachine(session, pendingError);
    draw(); setStatus('Paused');
  } catch (e) {
    if (session) {
      pendingCartridge = undefined;
      restorePending = false;
      throw e;
    }
    persistenceError = `Save could not be restored: ${errorMessage(e)}. Saving and cartridge changes are blocked. Retry restoring the save when storage is available.`;
  }
  $('retry-save').hidden = !restorePending;
  $('play').disabled = !loaded || restorePending; $('reset').disabled = !loaded || restorePending;
  showErrors(); updatePlayback(); updateSaveControls();
}
const retrySave = $('retry-save');
retrySave.addEventListener('click', async () => {
  if (!restorePending || loading || retrySave.disabled) return;
  retrySave.disabled = true;
  void activateAudio();
  const pending = pendingCartridge;
  try {
    await lockSaves(pending.hash, () => {
      if (pending !== pendingCartridge) return;
      restoreSave();
      if (!restorePending) {
        start();
        newSession();
        if (mobile.matches && !gameplayFullscreen && !document.hidden) presentation.scrollIntoView();
        if (options.open || isRunning()) restoreControlFocus(canvas);
      }
    });
  } catch (error) { report(error); }
  finally { retrySave.disabled = false; }
});
function flushAudio() { for (const source of sources) source.stop(); sources.clear(); nextAudio = 0; }
function isRunning() { return running && !document.hidden; }

const awakeButton = $('keep-awake'), awakeKey = 'snes-rust:keep-awake';
let keepAwake = true, pageShown = true, wakeApi;
try { keepAwake = localStorage.getItem(awakeKey) !== 'false'; } catch { /* Best effort. */ }
try {
  if (window.isSecureContext && typeof navigator.wakeLock?.request === 'function') wakeApi = navigator.wakeLock;
} catch { /* Browser policy can block access. */ }
let wakeWanted = false, wakeBusy = false, wakeVersion = 0, wakeSentinel;
function showWakeStatus() {
  awakeButton.setAttribute('aria-checked', String(keepAwake));
  awakeButton.querySelector('strong').textContent = keepAwake ? 'On' : 'Off';
  const status = $('wake-status');
  if (!wakeApi) status.textContent = 'Screen wake lock unavailable';
  else if (wakeBusy) status.textContent = 'Updating wake lock…';
  else if (wakeSentinel) status.textContent = wakeWanted ? 'Wake lock active' : 'Could not release wake lock';
  else status.textContent = wakeWanted ? 'Screen wake lock unavailable' : 'Wake lock inactive';
}
// Serialize browser operations. A pause invalidates an outstanding request
// even if play resumes before it settles. Only a new interval or explicit
// retry can request again after a refusal or system release.
async function syncWakeLock(retry = false) {
  const playing = preview ? preview.active && !saveBusy : isRunning();
  const wanted = keepAwake && pageShown && !document.hidden && document.visibilityState === 'visible' &&
    loaded && !restorePending && playing;
  if (wakeWanted !== wanted) {
    wakeWanted = wanted;
    wakeVersion++;
  } else if (!retry && (wanted || !wakeSentinel)) return;
  if (!wakeApi || wakeBusy || Boolean(wakeSentinel) === wanted) {
    showWakeStatus();
    return;
  }
  const version = wakeVersion;
  wakeBusy = true;
  showWakeStatus();
  try {
    if (wanted) {
      const lock = await wakeApi.request('screen');
      if (!lock.released) {
        wakeSentinel = lock;
        lock.addEventListener('release', () => {
          if (wakeSentinel !== lock) return;
          wakeSentinel = undefined;
          showWakeStatus();
        }, { once: true });
      }
    }
    if (wakeSentinel && (!wanted || version !== wakeVersion)) {
      await wakeSentinel.release();
      wakeSentinel = undefined;
    }
  } catch {
    // A failed release may still leave a live handle. Keep it for the
    // next transition so we never request a second lock alongside it.
    if (wakeSentinel?.released) wakeSentinel = undefined;
  } finally {
    wakeBusy = false;
    if (version !== wakeVersion && wakeWanted && !wakeSentinel) void syncWakeLock(true);
    else showWakeStatus();
  }
}
showWakeStatus();
awakeButton.addEventListener('click', () => {
  keepAwake = !keepAwake;
  try { localStorage.setItem(awakeKey, String(keepAwake)); } catch { /* Best effort. */ }
  void syncWakeLock(true);
});
function retryWakeLock(event) {
  if (wakeWanted && !wakeSentinel && !wakeBusy && !event.repeat) void syncWakeLock(true);
}
canvas.addEventListener('pointerdown', retryWakeLock);
document.querySelector('.touch-controls').addEventListener('pointerdown', retryWakeLock);
window.addEventListener('keydown', retryWakeLock);
document.addEventListener('fullscreenchange', retryWakeLock);
window.addEventListener('orientationchange', retryWakeLock);

function playbackStatus() { return isRunning() ? 'Playing' : playRequested ? 'Suspended' : 'Paused'; }
function updatePlayback() {
  void syncWakeLock();
  $('play').textContent = playRequested ? 'Pause' : 'Play';
  const acceptsInput = isRunning();
  joystick.setAttribute('aria-disabled', String(!acceptsInput));
  speedButton.disabled = !acceptsInput;
  rewindHold.button.disabled = !loaded || document.hidden || restorePending || Boolean(loading) || !historyAvailable();
  const loadFocus = loading ? document.activeElement : null;
  for (const button of touchButtons) {
    // Suspension and the pause during replacement both gate controller input.
    // Avoid blurring a focused button while the replacement is in progress.
    button.disabled = !playRequested && button !== loadFocus;
    if (!acceptsInput && !button.disabled) button.setAttribute('aria-disabled', 'true');
    else button.removeAttribute('aria-disabled');
  }
}
// Nonmodal menus preserve held keyboard directions until keyup.
function clearVirtualInputAndModifiers() { clearVirtualInput(); clearModifiers(); }
function clearInput() { keyboard = 0; held.clear(); clearVirtualInputAndModifiers(); }
function syncPlayback(retryAudio = false) {
  const wasRunning = running;
  // An in-flight read can leave the old cartridge running. Once suspended,
  // wait for the load to resolve before resuming either cartridge.
  running = playRequested && !document.hidden && (wasRunning || !loading);
  if (running && !wasRunning) {
    clearModifiers();
    debt = 1;
    lastTime = undefined;
    saveClock = performance.now();
    if (retryAudio && audio && audio.state !== 'running') void activateAudio();
  } else if (wasRunning && !running) {
    clearInput(); flushAudio();
  }
  updatePlayback();
  if (playRequested && !loading && $('status').textContent !== playbackStatus()) setStatus(playbackStatus());
  return wasRunning && !running;
}
function stopPlayback() { playRequested = false; syncPlayback(); if (loaded) setStatus('Paused'); }
function pause() { stopPlayback(); return save(); }
function start(retryAudio = false) {
  if (!loaded || restorePending || loading) return;
  playRequested = true; syncPlayback(retryAudio);
}
function togglePlayback(event) {
  if (!loaded || restorePending || loading || (preview && saveBusy)) return;
  clearModifiers();
  if (playRequested) { void pause(); checkpoint(); return; }
  clearError(); void activateAudio(); start(); checkpoint();
  if (isRunning() && event?.detail > 0) canvas.focus({ preventScroll: true });
}
async function activateAudio() {
  if (!volume) return;
  const blocked = () => volume && audio.state !== 'running' ? 'Sound blocked. Adjust volume or unmute to retry.' : '';
  try {
    audio ??= new AudioContext({ sampleRate: 32000 });
    if (!masterGain) {
      const gain = audio.createGain();
      gain.gain.setValueAtTime(volume / 100, audio.currentTime);
      gain.connect(audio.destination); masterGain = gain;
    }
    // For a launch gesture, call resume before any asynchronous ROM read.
    const resumed = audio.resume();
    $('audio-status').textContent = blocked();
    await resumed;
    $('audio-status').textContent = blocked();
  } catch (e) { $('audio-status').textContent = volume ? `Sound unavailable: ${e.message}. Adjust volume or unmute to retry.` : ''; }
}
function queueAudio(blocks, rate, reverse = false) {
  if (!masterGain || audio.state !== 'running' || !isRunning()) return;
  let count = blocks.reduce((sum, block) => sum + block.length / 2, 0);
  // After a stall even a few quarter-speed fields could exceed the queue.
  while (!reverse && blocks.length > 1 && count / 32000 / rate > maxAudioLead - audioLead) {
    count -= blocks.shift().length / 2;
  }
  if (!count) return;
  // One source per animation callback, even when catching up at 8×.
  const buffer = audio.createBuffer(2, count, 32000);
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
  let frame = 0;
  for (const block of blocks) {
    for (let i = 0; i < block.length; i += 2) {
      const index = reverse ? count - 1 - frame : frame;
      left[index] = block[i]; right[index] = block[i + 1];
      frame++;
    }
  }
  const now = audio.currentTime, duration = buffer.duration / rate;
  if (nextAudio + duration > now + maxAudioLead || sources.size >= maxSources) flushAudio();
  if (nextAudio <= now) nextAudio = now + (reverse ? .005 : audioLead);
  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = rate;
  source.connect(masterGain); sources.add(source);
  source.onended = () => sources.delete(source);
  source.start(nextAudio);
  nextAudio += duration;
}
// Each entry owns the PCM from its snapshot up to the next snapshot or
// live field. The newest interval can be partial. No preview images are kept.
// Reserve 8 MiB of the 64 MiB budget for the one decoded candidate
// (including a cartridge up to 4 MiB), framebuffer and playback buffers.
const rewindBudget = 56 * 1024 * 1024, captureFields = 8, previewMs = 60;
const intervals = [];
let historyBytes = 0, captureDisabled = false;

function snapshotBytes() {
  check(core.save_snapshot());
  return bytes(core.snapshot_buffer(), core.snapshot_len()).slice();
}

function historyAvailable() {
  return intervals.length > 1 || Boolean(intervals[0]?.audio.length);
}

function resetHistory() {
  intervals.length = historyBytes = 0;
  captureDisabled = false;
  rewindHold.button.disabled = true;
}

function captureFrame(samples) {
  if (captureDisabled) return;
  try {
    const current = intervals.at(-1);
    if (current) {
      current.audio.push(samples);
      current.size += samples.byteLength;
      historyBytes += samples.byteLength;
    }
    if (!current || current.audio.length === captureFields) {
      const snapshot = snapshotBytes();
      if (snapshot.byteLength > 1024 * 1024) throw new Error('Snapshot too large for rewind');
      intervals.push({ snapshot, audio: [], size: snapshot.byteLength });
      historyBytes += snapshot.byteLength;
    }
    while (historyBytes > rewindBudget) historyBytes -= intervals.shift().size;
    if (rewindHold.button.disabled && !loading && historyAvailable()) rewindHold.button.disabled = false;
  } catch {
    resetHistory();
    captureDisabled = true;
  }
}

function stepRewind(time) {
  if (!preview) {
    clearVirtualInput();
    preview = { index: intervals.length - (intervals.at(-1).audio.length ? 0 : 1), next: time, active: true };
    void syncWakeLock();
    flushAudio();
    updateSpeed();
    rewindHold.button.setAttribute('aria-pressed', 'true');
    updateSaveControls();
  }
  if (time < preview.next) return;
  if (!preview.index) {
    if (preview.active) {
      preview.active = false;
      void syncWakeLock();
    }
    flushAudio();
    return;
  }
  const { snapshot, audio } = intervals[--preview.index];
  try {
    prepareSnapshot(snapshot);
    draw(true);
    // Carry fractional refresh intervals forward, but never replay a backlog.
    const duration = previewMs * audio.length / captureFields;
    if (time - preview.next >= duration) preview.next = time;
    preview.next += duration;
    queueAudio(audio, captureFields * frameMilliseconds / previewMs, true);
  } catch (error) {
    clearModifiers();
    report(error);
  }
}

function endPreview() {
  core.discard_prepared_state();
  preview = undefined;
  rewindHold.button.setAttribute('aria-pressed', 'false');
  flushAudio();
  lastTime = undefined; debt = 0;
  draw();
  updateSpeed();
  updatePlayback();
  updateSaveControls();
}

async function finishRewind() {
  saveBusy = true;
  void syncWakeLock();
  flushAudio();
  try {
    const scope = saveScope();
    const commit = () => {
      const saved = preserveSram(scope, true);
      check(core.commit_prepared_state());
      trackSram(saved?.data, saved?.epoch);
      while (intervals.length > preview.index + 1) historyBytes -= intervals.pop().size;
      const current = intervals.at(-1);
      historyBytes -= current.size - current.snapshot.byteLength;
      current.size = current.snapshot.byteLength;
      current.audio = [];
      persistenceError = '';
      clearError();
      saveClock = performance.now();
      newSession();
    };
    if (scope.profile) await lockSaves(scope.hash, commit);
    else commit();
  } catch (error) {
    report(new Error(`Could not rewind: ${errorMessage(error)}`));
  } finally {
    saveBusy = false;
    endPreview();
  }
}

function buttons(pads) {
  let value = keyboard | virtualButtons();
  const map = [0x8000, 0x80, 0x4000, 0x40, 0x20, 0x10, 0, 0, 0x2000, 0x1000, 0, 0, 0x800, 0x400, 0x200, 0x100];
  for (const pad of pads) {
    if (!pad || pad.mapping !== 'standard') continue;
    for (let i = 0; i < map.length; i++) if (pad.buttons[i]?.pressed) value |= map[i];
    if (pad.axes[0] < -.5) value |= 0x200; if (pad.axes[0] > .5) value |= 0x100;
    if (pad.axes[1] < -.5) value |= 0x800; if (pad.axes[1] > .5) value |= 0x400;
  }
  return value;
}
function animate(time) {
  requestAnimationFrame(animate);
  if (!loaded || document.hidden || restorePending) return;
  try {
    const pads = navigator.getGamepads?.() ?? [];
    for (const control of modifiers) {
      const down = triggerDown(control, pads);
      control.blocked = down && (control.blocked || !document.hasFocus() || statePicker.open ||
        profileDialog.open || options.open || control.button.disabled);
      const pressed = down && !control.blocked;
      if (pressed !== control.pressed) {
        control.pressed = pressed;
        if (pressed) focusFromSpeedSelect();
        updateHolds();
      }
    }
    if (preview || (heldDown(rewindHold) && !rewindHold.button.disabled && !saveBusy)) {
      if (!saveBusy) stepRewind(time);
      return;
    }
    if (!isRunning()) return;
    // The budget is in whole and fractional guest fields. Drop stale wall time
    // after a stall, and bound fast-forward by both fields and callback time.
    const fast = playbackSpeed > 1;
    debt = Math.min(fast ? 8 : 3, debt + Math.max(time - (lastTime ?? time), 0) / frameMilliseconds * playbackSpeed);
    lastTime = time;
    const due = Math.floor(debt);
    const workStart = performance.now();
    let frames = 0;
    if (due) {
      const input = buttons(pads), blocks = [];
      do {
        check(core.run_frame(input));
        // The Wasm view expires on the next frame or memory growth.
        const samples = new Float32Array(core.memory.buffer, core.audio_buffer(), core.audio_len()).slice();
        blocks.push(samples);
        captureFrame(samples);
        frames++;
      } while (frames < due && (!fast || performance.now() - workStart < frameMilliseconds));
      queueAudio(blocks, playbackSpeed);
      debt -= due;
      draw();
      if (playbackSpeed === 1) display.observeWorkload(performance.now() - workStart, frames);
    }
    if (time - saveClock > 5000) { void save(); checkpoint(); saveClock = time; }
  } catch (e) { void pause(); report(e); }
}
const maxRomBytes = 4 * 1024 * 1024 + 512;
const romSizeError = 'Maximum ROM size is 4 MiB plus a copier header';
function isRomHash(hash) {
  return typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash);
}
function normalizeRom(data) { return data.length % 1024 === 512 ? data.slice(512) : data; }
async function romHash(data) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}
function finishCartridgeLoad(playReplacement = false) {
  loading = undefined;
  enableSources(Boolean(core)); updateSaveControls();
  $('play').disabled = !loaded || restorePending; $('reset').disabled = !loaded || restorePending;
  if (playReplacement) start(true);
  else syncPlayback(true);
}

let persistenceChecked = false;
async function requestPersistentStorage() {
  if (persistenceChecked) return;
  persistenceChecked = true;
  try {
    const storage = navigator.storage;
    if (!storage?.persist || await storage.persisted?.()) return;
    await storage.persist();
  } catch { /* Persistence is optional. Actual write failures are reported separately. */ }
}

// All sources use the same identity, core validation and battery-save lifecycle.
async function loadCartridge(name, read, { demo, savedHash, session } = {}) {
  if (loading || restorePending || saveBusy) return;
  clearModifiers();
  const fromLibrary = savedHash !== undefined;
  const load = { fromLibrary };
  let sameCartridge = false;
  let savedLoadFailed = false;
  let focusGame = false;
  let playReplacement = false;
  loading = load;
  rewindHold.button.disabled = true;
  updateSaveControls();
  // Keep the native popover toggle available to dismiss a pending saved selection.
  enableSources(false, fromLibrary && !session);
  $('play').disabled = true; $('reset').disabled = true;
  try {
    if (fromLibrary && !isRomHash(savedHash)) throw new Error('Invalid saved ROM hash');
    const expectedHash = demo?.hash ?? savedHash;
    // Check a local file's identity before requiring a save to replace the machine.
    if (expectedHash && expectedHash !== activeHash) {
      const saved = await (demo ? pause() : save());
      if (loading !== load) return;
      if (!saved) {
        if (playRequested) stopPlayback();
        return;
      }
    }
    clearError();
    if (!core) throw new Error('Emulator has not loaded');
    if (expectedHash !== activeHash) setStatus(`Loading ${name}…`);
    let data = await read();
    if (loading !== load) return;
    if (data.length > maxRomBytes) throw new Error(romSizeError);
    if (!demo) data = normalizeRom(data);
    const hash = await romHash(data);
    if (loading !== load) return;
    if (demo && (data.length !== demo.size || hash !== demo.hash)) throw new Error('Demo download does not match the published ROM');
    if (fromLibrary && hash !== savedHash) throw new Error('Saved ROM identity mismatch');
    const remember = !demo && !fromLibrary && !bundledHashes.has(hash) ? data : null;
    const focused = document.activeElement;
    focusGame = !fromLibrary && (focused === document.body || focused === $('change-cartridge'));
    sameCartridge = hash === activeHash;
    if (sameCartridge) {
      if (remember) rememberCartridge(hash, name, remember);
      setStatus(playbackStatus());
    } else {
      // A successful suspension save already captured the outgoing machine.
      // Playback cannot resume while this cartridge read is still pending.
      const savedOnSuspend = await load.savedOnSuspend;
      if (loading !== load) return;
      if (savedOnSuspend) stopPlayback();
      else if (!await pause()) return;
      if (loading !== load) return;
      copyInput(data); check(core.prepare_rom());
      const restore = () => {
        if (loading !== load) return;
        pendingCartridge = { hash, name, remember, session };
        restoreSave();
      };
      if (core.prepared_sram_len()) await lockSaves(hash, restore);
      else restore();
      if (loading !== load) return;
      if (restorePending) setStatus('Restore save before changing cartridge');
      playReplacement = !restorePending && !operationError && !persistenceError && (!session || session.playing);
    }
    if (!demo && !session) void requestPersistentStorage();
  } catch (e) {
    if (loading !== load) return;
    if (!fromLibrary && playRequested) await pause();
    if (loading !== load) return;
    if (session) throw e;
    setStatus(loaded ? playbackStatus() : 'Cartridge could not be loaded');
    if (fromLibrary) {
      savedLoadFailed = true;
      if (picker.matches(':popover-open')) showSavedRecovery(savedHash, name);
    } else report(e);
    return;
  } finally {
    if (loading === load) {
      finishCartridgeLoad(playReplacement);
      if (playReplacement && !session) newSession();
      if (fromLibrary && !savedLoadFailed && picker.matches(':popover-open')) {
        focusGame = picker.contains(document.activeElement);
        closePicker(focusGame);
      }
      // Insert cartridge is below the mobile player. Bring its error notice
      // back into view on failure unless the picker handles recovery.
      if (!session && !savedLoadFailed && mobile.matches && !document.hidden &&
          (focusGame || operationError || persistenceError)) presentation.scrollIntoView();
    }
  }
  if (sameCartridge) {
    if (focusGame && !document.hidden) canvas.focus({ preventScroll: true });
    return;
  }
  if (!session && playReplacement && focusGame && isRunning()) canvas.focus({ preventScroll: true });
}
const picker = $('cartridge-picker');
picker.addEventListener('beforetoggle', event => {
  if (event.newState === 'open') clearVirtualInputAndModifiers();
  if (event.newState !== 'closed' || !loading?.fromLibrary) return;
  // The read or digest may still be pending. Release the controls as soon as the picker closes.
  finishCartridgeLoad();
  setStatus(loaded ? playbackStatus() : 'Ready');
  $('change-cartridge').focus({ preventScroll: true });
});
picker.addEventListener('keydown', event => {
  // Removing a row can move focus to another button while Enter is still held.
  if (event.key === 'Enter' && event.repeat) event.preventDefault();
});
let lastRemoveClick;
document.addEventListener('click', event => {
  if (!event.detail || !lastRemoveClick) return;
  const { click, hash, bounds } = lastRemoveClick;
  // A committed removal can move another control under the pointer. Honor the
  // browser's repeat count even outside the old button, and use proximity and
  // timing for taps that each have a click count of one.
  const { clientX: x, clientY: y } = event;
  const inside = x >= bounds.left && x < bounds.right && y >= bounds.top && y < bounds.bottom;
  const nearby = inside || Math.hypot(x - click.clientX, y - click.clientY) <= 6;
  const repeated = event.detail > 1 || (nearby && event.timeStamp - click.timeStamp <= 500);
  if (repeated && !click.target.getClientRects().length) {
    const remove = event.target.closest('.remove-cartridge');
    // A refresh can rebuild the same cartridge's Remove button.
    if (!remove || !sameCartridgeKey(hash, rowKeys.get(remove.parentElement))) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
  }
  lastRemoveClick = undefined;
}, { capture: true });
function closePicker(restoreFocus = true) {
  picker.hidePopover();
  if (restoreFocus) $('change-cartridge').focus({ preventScroll: true });
}

// Keep metadata separate so listing cartridges never reads their ROM bytes.
let libraryDatabase;
function openLibrary() {
  return libraryDatabase ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('snes-rust:cartridges', 1);
    let blocked = false;
    request.onupgradeneeded = () => {
      request.result.createObjectStore('cartridges', { keyPath: 'hash' });
      request.result.createObjectStore('roms');
    };
    request.onblocked = () => { blocked = true; reject(new Error('Cartridge storage is busy')); };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = db.onclose = () => { db.close(); libraryDatabase = undefined; };
      resolve(db);
    };
  }).catch(error => { libraryDatabase = undefined; throw error; });
}
async function libraryTransaction(stores, mode, run) {
  const db = await openLibrary();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(stores, mode);
    transaction.onabort = () => reject(transaction.error ?? new Error('Cartridge storage transaction aborted'));
    let request;
    transaction.oncomplete = () => resolve(request?.result);
    try { request = run(transaction); }
    catch (error) { transaction.abort(); reject(error); }
  });
}

const savedList = $('saved-cartridges');
const libraryStatus = $('library-operation-status');
const savedRecovery = $('library-recovery');
let recoveryCartridge;
const retentionNotice = $('rom-retention-warning');
const retentionFailures = new Map();
let retentionNoticeDismissed = false;
function renderRetentionWarning(target, names) {
  const labels = names.map(name => {
    const label = document.createElement('span');
    label.className = 'rom-retention-name';
    label.textContent = `Could not remember ${name}. `;
    label.title = name;
    return label;
  });
  target.replaceChildren(...labels);
  if (labels.length) target.append('Free up device storage if needed and reopen the file to retry.');
}
function updateRetentionWarnings() {
  const names = [...retentionFailures.values()].reverse();
  renderRetentionWarning(retentionNotice, retentionNoticeDismissed ? [] : names.slice(0, 1));
  renderRetentionWarning($('library-retention-warning'), names);
}
$('dismiss-rom-warning').addEventListener('click', () => {
  retentionNoticeDismissed = true;
  retentionNotice.textContent = '';
  restoreControlFocus(canvas);
});
const libraryStores = ['cartridges', 'roms'];
let libraryUpdates = Promise.resolve();
const removing = new Set();
const rowKeys = new WeakMap();
let libraryChanges;
try { libraryChanges = new BroadcastChannel('snes-rust:cartridges'); } catch { /* Refresh on picker open if unavailable. */ }

function hasCartridgeName(entry) {
  return typeof entry?.name === 'string' && entry.name.trim() !== '';
}
function sameCartridgeKey(a, b) {
  return a === b || indexedDB.cmp(a, b) === 0;
}
function isRemoving(hash) {
  for (const key of removing) if (sameCartridgeKey(key, hash)) return true;
  return false;
}
function showSavedRecovery(hash, name) {
  recoveryCartridge = { hash, name };
  rowKeys.set(savedRecovery, hash);
  $('remove-broken-cartridge').setAttribute('aria-disabled', String(isRemoving(hash)));
  const message = $('library-load-error');
  message.textContent = `Could not load ${name}.`;
  message.title = name;
  savedRecovery.hidden = false;
  if (picker.contains(document.activeElement)) {
    savedRecovery.scrollIntoView({ block: 'nearest' });
    message.focus({ preventScroll: true });
  }
}
function clearSavedRecovery() {
  const hadFocus = savedRecovery.contains(document.activeElement);
  recoveryCartridge = undefined;
  savedRecovery.hidden = true;
  if (hadFocus && picker.matches(':popover-open')) $('open-local').focus();
}
function renderLibrary(entries) {
  entries = entries.filter(({ hash }) => !bundledHashes.has(hash))
    .map(entry => hasCartridgeName(entry) ? entry : { hash: entry.hash, name: 'Unnamed cartridge' });
  if (recoveryCartridge && !entries.some(({ hash }) => sameCartridgeKey(hash, recoveryCartridge.hash))) {
    clearSavedRecovery();
  }
  entries.sort((a, b) => a.name.localeCompare(b.name) || indexedDB.cmp(a.hash, b.hash));
  const previous = [...savedList.children];
  if (entries.length === previous.length && entries.every(({ hash, name }, i) =>
    sameCartridgeKey(hash, rowKeys.get(previous[i])) && name === previous[i].dataset.name)) return;
  const nameCounts = new Map();
  for (const { name } of entries) nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  const focused = document.activeElement;
  const index = previous.indexOf(focused.parentElement);
  const rows = entries.map(({ hash, name }, i) => {
    const row = document.createElement('li');
    // Keep the original key for lookup and removal, including non-string keys.
    rowKeys.set(row, hash);
    if (typeof hash === 'string') row.dataset.hash = hash;
    row.dataset.name = name;
    const select = document.createElement('button');
    select.textContent = name;
    select.addEventListener('click', () => selectSavedCartridge(hash, name));
    const remove = document.createElement('button');
    remove.className = 'remove-cartridge';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', `Remove ${name}`);
    remove.addEventListener('click', event => removeCartridge(hash, name, event));
    if (nameCounts.get(name) > 1) {
      const suffix = document.createElement('small');
      suffix.id = `rom-${i}`;
      suffix.textContent = isRomHash(hash) ? hash.slice(0, 12) : 'Invalid saved entry';
      select.setAttribute('aria-label', name);
      for (const button of [select, remove]) button.setAttribute('aria-describedby', suffix.id);
      select.append(suffix);
    }
    row.append(select, remove);
    return row;
  });
  savedList.replaceChildren(...rows);
  $('my-cartridges').hidden = !rows.length;
  if (index !== -1) {
    const previousKey = rowKeys.get(previous[index]);
    const row = rows.find(row => sameCartridgeKey(rowKeys.get(row), previousKey));
    const next = row?.children[focused === previous[index].lastElementChild ? 1 : 0] ??
      rows[index]?.firstElementChild ?? rows.at(-1)?.firstElementChild ?? $('open-local');
    next.focus();
  }
}
async function refreshLibrary() {
  try {
    const entries = await libraryTransaction('cartridges', 'readonly', tx => tx.objectStore('cartridges').getAll());
    renderLibrary(entries);
    libraryStatus.textContent = '';
  } catch {
    libraryStatus.textContent = 'Could not read My cartridges. Try reopening the picker or choose Open local ROM.';
  }
}
async function isCartridgeRetained(hash) {
  try {
    let entry;
    const data = await libraryTransaction(libraryStores, 'readonly', tx => {
      const metadata = tx.objectStore('cartridges').get(hash);
      metadata.onsuccess = () => { entry = metadata.result; };
      return tx.objectStore('roms').get(hash);
    });
    return Boolean(entry) && data instanceof Uint8Array && data.length <= maxRomBytes &&
      await romHash(normalizeRom(data)) === hash;
  } catch {
    return false;
  }
}
// Order UI refreshes and mutations in this tab. IndexedDB orders read/write
// transactions across tabs and keeps metadata and bytes in sync on abort.
function queueLibrary(update) { libraryUpdates = libraryUpdates.then(update); }
async function refreshOpenLibrary() {
  if (picker.matches(':popover-open')) await refreshLibrary();
}
picker.addEventListener('toggle', event => {
  if (event.newState === 'open') queueLibrary(refreshOpenLibrary);
  else clearSavedRecovery();
});
libraryChanges?.addEventListener('message', event => {
  const hash = event.data?.savedHash;
  queueLibrary(async () => {
    await refreshOpenLibrary();
    if (retentionFailures.has(hash) && await isCartridgeRetained(hash)) {
      retentionFailures.delete(hash);
      updateRetentionWarnings();
    }
  });
});

function rememberCartridge(hash, name, data) {
  queueLibrary(async () => {
    try {
      await libraryTransaction(libraryStores, 'readwrite', tx => {
        const cartridges = tx.objectStore('cartridges');
        const existing = cartridges.get(hash);
        existing.onsuccess = () => {
          if (!hasCartridgeName(existing.result)) cartridges.put({ hash, name });
        };
        // Reimporting also repairs missing or damaged bytes under the same key.
        tx.objectStore('roms').put(data, hash);
      });
    } catch {
      retentionFailures.delete(hash);
      if (!await isCartridgeRetained(hash)) {
        retentionFailures.set(hash, name);
        retentionNoticeDismissed = false;
      }
      updateRetentionWarnings();
      return;
    }
    if (retentionFailures.delete(hash)) updateRetentionWarnings();
    libraryChanges?.postMessage({ savedHash: hash });
    await refreshOpenLibrary();
  });
}
function removeCartridge(hash, name, event) {
  if (isRemoving(hash)) return;
  const button = event.currentTarget;
  if (event.detail > 0) lastRemoveClick = { click: event, hash, bounds: button.getBoundingClientRect() };
  removing.add(hash);
  button.setAttribute('aria-disabled', 'true');
  queueLibrary(async () => {
    try {
      const entries = await libraryTransaction(libraryStores, 'readwrite', tx => {
        const cartridges = tx.objectStore('cartridges');
        cartridges.delete(hash);
        tx.objectStore('roms').delete(hash);
        return cartridges.getAll();
      });
      renderLibrary(entries);
      libraryStatus.textContent = '';
      libraryChanges?.postMessage(null);
    } catch {
      libraryStatus.textContent = `Could not remove ${name}. Try Remove again.`;
    } finally {
      removing.delete(hash);
      button.removeAttribute('aria-disabled');
      if (recoveryCartridge && sameCartridgeKey(hash, recoveryCartridge.hash)) {
        $('remove-broken-cartridge').removeAttribute('aria-disabled');
      }
    }
  });
}
async function readCartridge(hash) {
  const data = await libraryTransaction('roms', 'readonly', tx => tx.objectStore('roms').get(hash));
  if (!(data instanceof Uint8Array)) throw new Error('Saved ROM bytes are missing or invalid');
  return data;
}

async function readDemo(demo) {
  const response = await fetch(demo.file, { mode: 'same-origin', redirect: 'error' });
  if (!response.ok) throw new Error(`Demo download failed: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

function focusSaveRetry() {
  closePicker();
  if (options.contains(retrySave) && !options.open) openOptions();
  retrySave.focus();
}

function selectSavedCartridge(hash, name) {
  if (loading || saveBusy || !core || isRemoving(hash)) return;
  if (restorePending) return focusSaveRetry();
  void activateAudio();
  void loadCartridge(name, () => readCartridge(hash), { savedHash: hash });
}

function openLocalRom() {
  if (loading || saveBusy || !core) return;
  if (restorePending) return focusSaveRetry();
  // Unlock before the native file chooser can consume transient activation.
  void activateAudio(); closePicker(); $('rom').click();
}
$('open-local').addEventListener('click', openLocalRom);
$('reopen-original-rom').addEventListener('click', openLocalRom);
$('remove-broken-cartridge').addEventListener('click', event => {
  if (recoveryCartridge) removeCartridge(recoveryCartridge.hash, recoveryCartridge.name, event);
});
$('rom').addEventListener('change', async (event) => {
  const file = event.target.files[0]; if (!file) return;
  void activateAudio();
  try {
    await loadCartridge(file.name, async () => {
      if (!/\.(sfc|smc)$/i.test(file.name)) throw new Error('Choose an .sfc or .smc cartridge image');
      if (file.size > maxRomBytes) throw new Error(romSizeError);
      return new Uint8Array(await file.arrayBuffer());
    });
  } finally { event.target.value = ''; }
});
for (const button of demoButtons) button.addEventListener('click', async () => {
  if (loading || saveBusy || !core) return;
  if (restorePending) return focusSaveRetry();
  closePicker();
  void activateAudio();
  const demo = demos[button.id];
  // Reselecting the inserted demo never reloads or changes playback state.
  if (activeHash === demo.hash) {
    if (!document.hidden) {
      if (mobile.matches) presentation.scrollIntoView();
      canvas.focus({ preventScroll: true });
    }
    return;
  }
  await loadCartridge(demo.name, () => readDemo(demo), { demo });
});
$('play').addEventListener('click', togglePlayback);
$('reset').addEventListener('click', () => {
  if (!loaded || restorePending || loading || saveBusy) return;
  void pause();
  try {
    clearModifiers();
    check(core.reset()); resetHistory(); draw(); clearError();
    void activateAudio(); start(); newSession();
    if (isRunning()) canvas.focus({ preventScroll: true });
    if (mobile.matches) presentation.scrollIntoView();
  } catch (e) { report(e); }
});
$('mute').addEventListener('click', () => setVolume(volume ? 0 : lastNonzeroVolume));
$('volume').addEventListener('input', () => setVolume(Number($('volume').value)));
$('scale').addEventListener('change', event => {
  canvas.parentElement.style.setProperty('--video-width', `${256 * Number(event.target.value)}px`);
});
const presentation = $('game-presentation'), fullscreenButton = $('fullscreen');
const fullscreenLabel = fullscreenButton.querySelector('.fullscreen-label');
const fullscreenStatus = $('fullscreen-status');
const fullscreenControls = presentation.querySelector('.fullscreen-controls');
const fullscreenFeedback = presentation.querySelector('.fullscreen-feedback');
const toolbarSettings = document.querySelector('.toolbar-settings');
const playbackStatusRow = document.querySelector('.playback-status');
const touchControls = document.querySelector('.touch-controls');
// Controls move between the toolbar, presentation and dialogs. Match the
// selectable regions in style.css at the event target, wherever it is now.
const player = presentation.parentElement;
const selectable = '.game-entry, .playback-status, .fullscreen-feedback, dialog, .display-controls, ' +
  '#touch-settings, input, textarea, select, [contenteditable]';
for (const type of ['selectstart', 'dragstart', 'contextmenu']) {
  player.addEventListener(type, event => {
    const target = event.target.nodeType === Node.TEXT_NODE ? event.target.parentElement : event.target;
    if (!target.closest(selectable)) event.preventDefault();
  });
}
const landscapeOrientation = matchMedia('(orientation: landscape)');
const shortLandscape = matchMedia('(orientation: landscape) and (max-height: 600px) and (max-width: 1100px)');
const playerChrome = document.querySelectorAll('header, .toolbar, .game-entry, #retry-save');
let gameplayFullscreen = false;
let fullscreenEnteredWithKeyboard = false;
let fullscreenWarningTimeout;
function clearFullscreenWarning() {
  clearTimeout(fullscreenWarningTimeout);
  fullscreenStatus.textContent = '';
}
function setStatus(text) {
  clearFullscreenWarning();
  $('status').textContent = text;
}
async function toggleFullscreen() {
  clearFullscreenWarning();
  try {
    if (document.fullscreenElement === presentation) {
      // The Exit button can still own focus after fullscreenElement clears and
      // before fullscreenchange runs. Hand gameplay input back before exiting.
      if (!fullscreenEnteredWithKeyboard) canvas.focus({ preventScroll: true });
      await document.exitFullscreen();
    } else {
      if (!document.fullscreenEnabled || !presentation.requestFullscreen) throw new Error();
      await presentation.requestFullscreen();
    }
  } catch {
    if (document.fullscreenElement !== presentation) {
      clearTimeout(fullscreenWarningTimeout);
      fullscreenStatus.textContent = 'Fullscreen unavailable. Try another browser.';
      fullscreenWarningTimeout = setTimeout(clearFullscreenWarning, 4000);
    }
  }
}
fullscreenButton.addEventListener('click', event => {
  fullscreenEnteredWithKeyboard = event.detail === 0;
  void toggleFullscreen();
});
$('exit-fullscreen').addEventListener('click', () => {
  if (document.fullscreenElement === presentation) void toggleFullscreen();
});
function placeTouchControls() {
  // Match the short landscape layout in style.css, where the controller flanks the game.
  const parent = mobile.matches || gameplayFullscreen || shortLandscape.matches ? presentation : presentation.parentElement;
  if (touchControls.parentElement !== parent) parent.append(touchControls);
}
const mobile = matchMedia('(pointer: coarse)');
const management = $('management');
const options = $('play-options'), more = $('more-controls'), extras = $('extra-controls');
const exit = $('exit-fullscreen'), padToggle = $('toggle-pads'), actions = $('fullscreen-actions');
const leftTools = $('left-tools'), rightTools = $('right-tools'), audioControls = $('volume-control');
const displayLabel = $('display').parentElement;
const touchSettings = $('touch-settings');
let noticeTimer;
function restoreControlFocus(control) {
  // Resizing can move the opener into or out of More while a dialog is open.
  if (options.open && !options.contains(control)) control = options.querySelector('[autofocus]');
  else if (!options.open && options.contains(control)) control = more;
  control.focus({ preventScroll: true });
}
function openOptions() {
  clearInput();
  options.querySelector('.save-dialog-header').after(fullscreenFeedback);
  extras.append(displayLabel, touchSettings);
  options.showModal();
}
more.addEventListener('click', openOptions);
options.addEventListener('close', () => {
  if (options.open) return;
  if (options.contains(fullscreenFeedback)) presentation.append(fullscreenFeedback);
  if (options.contains(displayLabel)) document.querySelector('.display-controls').append(displayLabel);
  if (options.contains(touchSettings)) toolbarSettings.append(touchSettings);
});
options.addEventListener('click', event => {
  if (event.target !== options) return;
  const box = options.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right ||
      event.clientY < box.top || event.clientY > box.bottom) options.close();
});

// Keep the original live regions and full error text available in More even
// after the non-interactive notification disappears.
function showNotice(changes) {
  const status = $('save-status').textContent;
  const warning = Boolean(retentionNotice.textContent || $('error').textContent ||
    $('audio-status').textContent || $('display-status').textContent ||
    (status && !['State saved.', 'State loaded.'].includes(status)));
  more.classList.toggle('warning', warning);
  more.ariaLabel = warning ? 'More controls, check messages' : 'More controls';
  // Keep an earlier ROM warning in More without crowding out later messages.
  fullscreenFeedback.classList.toggle('rom-notice', changes.some(change => change.target === retentionNotice));
  fullscreenFeedback.classList.add('notice');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => fullscreenFeedback.classList.remove('notice'), 3000);
}
const notices = new MutationObserver(showNotice);

function layoutLandscape() {
  if (!mobile.matches) return;
  const style = getComputedStyle(presentation);
  const width = presentation.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const height = presentation.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  const landscape = landscapeOrientation.matches;
  const hidden = presentation.classList.contains('pads-hidden');
  // Fit the picture first. Two 44px targets plus 4px between them set the
  // minimum gutter. Below five rows a third column replaces the missing row.
  const short = landscape && !hidden && height < 220;
  const minimum = hidden ? 44 : short ? 140 : 92;
  const picture = Math.min(width - 2 * minimum, height * 256 / 224);
  const gutter = landscape ? (width - picture) / 2 : width / 2;
  const side = Math.min(220, Math.max(minimum, Math.floor(gutter) - (gutter >= 104 ? 4 : 0)));
  // In portrait the compact diamond fits seven rows and a 12px gap
  // below a width-fitted picture, with no extra row for the holds.
  const available = landscape ? height : Math.max(hidden ? 148 : 320, height - width * 224 / 256);
  const lines = Math.max(4, Math.floor((available - (hidden ? 0 : 12)) / 44));
  const low = !hidden && (available < 276 || (available < 320 && side < 100));
  // A wide gutter can fit fullscreen, More, mute and slider on one
  // line. That frees a full row for the system buttons even at 320px.
  const compact = !hidden && (available < 276 ||
    (available < 364 && side >= 100 && (available < 320 || side < 202)));
  // Count the taller side. In five rows the right uses two tool rows
  // and two face rows while the left keeps the full three-row D-pad.
  const pads = hidden ? 0 : compact ? 4 : 5;
  const stacked = side < 92;
  const rows = low ? (short ? 0 : 1) : Math.min(lines - pads, stacked ? 6 : 4);
  const spare = Math.max(0, available - (rows + pads) * 44);
  // Start shares the shoulder row in compact mode. Reserve space on both
  // sides of it before distributing any remaining height to the tool rows.
  const holdGap = compact ? Math.min(12, low ? spare / 2 : spare - 12) : 0;
  const tight = compact && !low && holdGap < 12;
  const separation = hidden ? 0 : Math.min(24, spare - holdGap, Math.max(12, spare * .7));
  // Three grid gaps, row dividers and the shoulder gap. With the holds
  // inside the right pad, count their divider as well.
  const dividers = rows + 3 + Number(low && !compact);
  const gap = Math.min(6, Math.floor((spare - separation - holdGap) / dividers));
  document.querySelector('main').style.setProperty('--picture-width', picture + 'px');
  presentation.style.setProperty('--hold-gap', holdGap + 'px');
  presentation.style.setProperty('--tools-width', side + 'px');
  presentation.style.setProperty('--tool-gap', gap + 'px');
  presentation.style.setProperty('--system-gap', separation + 'px');
  presentation.classList.toggle('landscape', landscape);
  presentation.classList.toggle('compact', compact);
  presentation.classList.toggle('tight', tight);
  presentation.classList.toggle('two-face-rows', low || (tight && side < 132));
  presentation.classList.toggle('low', low);
  presentation.classList.toggle('short', short);

  // Reserve a row for both holds. Keep audio on the right, using a
  // separate row when the slider won't fit beside the fullscreen button.
  const holds = low ? document.querySelector('.right-controls') : rightTools;
  if (speedControls.parentElement !== holds) holds.append(speedControls);
  const rightRows = low ? rows + 1 : rows;
  const inlineSpeed = side >= 158; // 44 + 44 + 62 and two gaps
  const audioRow = !stacked && rightRows >= 3 && side >= 106;
  const rateWithExit = audioRow && !inlineSpeed && side >= 110;
  // Fullscreen, mute and the slider need 154px without More. If the
  // picker needs its own row, More can still fit beside Save and Load.
  const single = side >= 192;
  const shareStates = !audioRow && rows >= 1 && !single && side >= 154;
  const shareManagement = !audioRow && rows >= 2 && single && side < 202;
  const moreInManagement = stacked || rateWithExit || shareManagement ||
    (!audioRow && rightRows >= 3 && side < 140 && !low);
  const moveMore = short || shareStates || moreInManagement;
  const audioWithExit = !short && !stacked && !audioRow && (moveMore || side >= 140);
  const separateRate = !inlineSpeed && !rateWithExit && side >= 62 &&
    rightRows >= (stacked ? 6 : 4);
  const mute = audioRow || audioWithExit || (stacked && rightRows >= 4);
  const sliderRow = audioWithExit && side < 106 && rightRows >= 3;
  const slider = audioRow || (audioWithExit && side >= (moveMore ? 154 : 202)) ||
    (stacked && side >= 58 && rightRows >= 5);
  const focused = document.activeElement;
  // :fullscreen changes before fullscreenchange. Keep both buttons in
  // the same slot so the first touch cannot land on a transient layout.
  (short ? document.querySelector('.right-controls') : actions).prepend(fullscreenButton, exit);
  if (audioWithExit) actions.append(audioControls);
  else if (mute) speedControls.before(audioControls);
  else extras.append(audioControls);
  if (sliderRow) speedControls.before($('volume'));
  else (slider ? audioControls : extras).append($('volume'));
  (rateWithExit ? actions : inlineSpeed || separateRate ? speedControls : extras).append(speedSelect);
  speedControls.classList.toggle('separate-rate', separateRate);

  // The left can use its extra row for playback and save profiles. In a
  // single narrow column Save and Load themselves take two rows.
  const quick = rows >= (stacked ? 3 : 1);
  const target = !stacked && quick && (single || rows >= (moreInManagement ? 3 : 2));
  const stateRows = stacked || (target && !single) ? 2 : 1;
  const free = rows - (quick ? stateRows : 0);
  const playback = free > 0 && !stacked;
  if (short) document.querySelector('.left-controls').prepend(more);
  else if (shareStates) stateControls.append(more);
  else (moreInManagement ? management : actions).append(more);
  (playback ? management : extras).prepend($('play'));
  (playback && side >= (moreInManagement ? 160 : 112) ? management : extras).append($('save-data'));
  (free > 1 && side >= 100 ? leftTools : extras).append(padToggle);
  (quick ? leftTools : extras).append(stateControls);
  (target ? stateControls : extras).prepend(stateToggle);
  leftTools.classList.toggle('compact-states', single);
  if (!loaded) {
    // Measure after the tools have wrapped. Leave Insert in its slot if the picture is too short.
    const screen = presentation.querySelector('.screen');
    const insert = $('change-cartridge');
    insert.classList.toggle('over-screen', landscape || screen.clientHeight >= insert.offsetHeight);
    if (!landscape) insert.style.setProperty('--screen-center-y', `${screen.offsetTop + screen.clientHeight / 2}px`);
  }
  if (focused !== document.body && document.activeElement !== focused) {
    restoreControlFocus(focused.getClientRects().length ? focused : more);
  }
}

// Safe insets can move the pads without a window resize or rotation event.
const landscapeSize = new ResizeObserver(() => {
  clearVirtualInput(); clearModifiers();
  layoutLandscape();
});
function showTouchPreferences() {
  face.classList.toggle('no-pairs', !adjacentButtons.checked);
  const useStick = mobile.matches && directionSelect.value !== 'dpad';
  dpad.hidden = useStick;
  joystick.hidden = !useStick;
  joystick.classList.toggle('floating', directionSelect.value === 'floating');
  joystick.ariaLabel = directionSelect.selectedOptions[0].textContent;
}
for (const control of [directionSelect, slideInput, adjacentButtons]) {
  const key = 'snes-rust:' + control.id;
  function restore(value) {
    if (control === directionSelect) {
      control.value = [...control.options].some(option => option.value === value) ? value : 'fixed';
    } else control.checked = value !== 'false';
  }
  try { restore(localStorage.getItem(key)); } catch { /* Keep the HTML defaults. */ }
  control.addEventListener('change', () => {
    clearVirtualInput();
    showTouchPreferences();
    const value = control === directionSelect ? control.value : String(control.checked);
    try { localStorage.setItem(key, value); } catch { /* Keep the live choice. */ }
  });
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return;
    clearVirtualInput();
    restore(event.newValue);
    showTouchPreferences();
  });
}
function placePlayerControls() {
  const touch = mobile.matches;
  showTouchPreferences();
  presentation.classList.toggle('mobile', touch);
  placeTouchControls();
  if (touch) {
    extras.append(retrySave);
    retrySave.inert = false;
    if (!fullscreenFeedback.contains(fullscreenStatus)) {
      fullscreenFeedback.append($('error'), $('rom-retention-notice'), $('save-status'),
        fullscreenStatus, $('audio-status'), $('display-status'));
    }
    notices.observe(fullscreenFeedback, { childList: true, subtree: true });
    layoutLandscape();
    landscapeSize.observe(presentation);
    // Swapping equal insets moves the content origin without resizing the content box.
    landscapeSize.observe($('safe-area-origin'), { box: 'border-box' });
    return;
  }
  landscapeSize.disconnect();
  notices.disconnect();
  presentation.classList.remove('landscape', 'low', 'short', 'compact', 'tight', 'two-face-rows');
  if (gameplayFullscreen) fullscreenControls.append(more);
  else document.querySelector('.display-controls').prepend(more);
  extras.append(padToggle);
  options.close();
  if (options.contains(fullscreenFeedback)) presentation.append(fullscreenFeedback);
  document.querySelector('header').append($('rom-retention-notice'));
  fullscreenControls.prepend(exit);
  playbackStatusRow.before(fullscreenButton);
  playbackStatusRow.append(fullscreenStatus);
  $('reset').before($('play'));
  document.querySelector('.display-controls').append(displayLabel);
  document.querySelector('.cartridge-value').append($('save-data'));
  document.querySelector('main').append($('audio-status'), $('display-status'), retrySave);
  audioControls.append($('volume'));
  toolbarSettings.prepend(audioControls);
  stateControls.prepend(stateToggle);
  speedControls.append(speedSelect);
  if (gameplayFullscreen) {
    fullscreenControls.append(stateControls, speedControls);
    fullscreenFeedback.append($('error'), $('save-status'));
  } else {
    fullscreenButton.before(stateControls);
    toolbarSettings.prepend(speedControls);
    playbackStatusRow.append($('save-status'));
    $('audio-status').before($('error'));
  }
}
mobile.addEventListener('change', () => {
  clearVirtualInput(); clearModifiers();
  placePlayerControls();
});
padToggle.addEventListener('click', () => {
  options.close();
  clearVirtualInput();
  const hidden = presentation.classList.toggle('pads-hidden');
  padToggle.textContent = hidden ? 'Show touch pads' : 'Hide touch pads';
  layoutLandscape();
  (padToggle.getClientRects().length ? padToggle : more).focus({ preventScroll: true });
});
shortLandscape.addEventListener('change', placeTouchControls);
document.addEventListener('fullscreenchange', () => {
  const active = document.fullscreenElement === presentation;
  if (active === gameplayFullscreen) return;
  gameplayFullscreen = active;
  const label = active ? 'Exit fullscreen' : 'Fullscreen';
  fullscreenLabel.textContent = label;
  fullscreenButton.ariaLabel = label;
  fullscreenButton.title = label;
  clearModifiers();
  clearVirtualInput();
  if (!active && statePicker.open && !stateView.importing) closeStatePicker();
  for (const element of playerChrome) element.inert = active;
  placePlayerControls();
  if (statePicker.open || profileDialog.open || options.open) return;
  if (!active && fullscreenEnteredWithKeyboard) fullscreenButton.focus();
  else canvas.focus({ preventScroll: true });
});
const help = $('help');
help.addEventListener('toggle', () => { if (help.open) clearVirtualInputAndModifiers(); });
document.addEventListener('pointerdown', (event) => {
  if (help.open && !help.contains(event.target)) help.open = false;
});
help.addEventListener('focusout', (event) => {
  if (!help.contains(event.relatedTarget)) help.open = false;
});
function focusFromSpeedSelect() {
  if (document.activeElement === speedSelect) canvas.focus({ preventScroll: true });
}
// Browsers can retarget a touch in a gap to a nearby control. Check the
// start before claiming a hold or drag, then allow sliding outside.
function insideControl(event, rect) {
  return event.clientX >= rect.left && event.clientX < rect.right &&
    event.clientY >= rect.top && event.clientY < rect.bottom;
}
// Cancel native taps and range drags before the browser uses the lift
// position for a click. Controls moved into dialogs keep native behavior.
for (const area of [player.querySelector('.toolbar'), fullscreenControls, touchControls]) {
  area.addEventListener('touchstart', event => {
    const control = event.target.closest('button:not([data-button]), #volume, #speed-multiplier');
    if (!control || event.defaultPrevented) return;
    const rect = control.getBoundingClientRect();
    for (const touch of event.changedTouches) {
      if (!insideControl(touch, rect)) event.preventDefault();
    }
  }, { passive: false });
}
// touchend keeps the original target, but the browser can send a click to
// a neighbor even when the finger lifts in the gap between controls.
player.addEventListener('touchend', event => {
  if (!event.cancelable) return;
  // In gameplay, allow a native speed picker tap only if it ends on the select.
  const native = event.target.closest(selectable);
  if (native && (native !== speedSelect || native.closest('dialog'))) return;
  const start = native ?? event.target.closest('button, canvas');
  for (const touch of event.changedTouches) {
    const end = document.elementFromPoint(touch.clientX, touch.clientY);
    if (!start || !start.contains(end)) event.preventDefault();
  }
}, { passive: false });
for (const control of modifiers) {
  const { button, keys, pointers } = control;
  // A menu can release capture and receive the compatibility click on lift.
  button.addEventListener('touchstart', event => event.preventDefault(), { passive: false });
  button.addEventListener('pointerdown', event => {
    if (button.disabled || event.button !== 0) return;
    event.preventDefault();
    if (!insideControl(event, button.getBoundingClientRect())) return;
    button.setPointerCapture(event.pointerId);
    focusFromSpeedSelect();
    pointers.add(event.pointerId);
    updateHolds();
  });
  button.addEventListener('blur', () => {
    keys.delete('Space'); keys.delete('Enter'); updateHolds();
  });
}
for (const type of ['keydown', 'keyup']) window.addEventListener(type, (event) => {
  const target = event.target;
  const inHelp = target.closest?.('#help');
  if (type === 'keydown' && event.key === 'Escape' && statePicker.open) {
    event.preventDefault();
    if (removeStateDialog.open) removeStateDialog.close('cancel');
    else if (!event.repeat) closeStatePicker();
    return;
  }
  if (type === 'keydown' && event.key === 'Escape' && pendingStateLoad) {
    pendingStateLoad.cancelled = true;
    event.preventDefault();
    return;
  }
  if (type === 'keydown' && event.key === 'Escape' && (options.open || (gameplayFullscreen && profileDialog.open))) {
    event.preventDefault();
    if (!event.repeat) (profileDialog.open ? profileDialog : options).close();
    return;
  }
  if (type === 'keydown' && event.key === 'Escape' && document.fullscreenElement === presentation) {
    event.preventDefault();
    if (!event.repeat) void toggleFullscreen();
    return;
  }
  if (type === 'keydown' && event.key === 'Escape' && help.open) {
    help.open = false;
    if (inHelp) {
      event.preventDefault();
      help.querySelector('summary').focus({ preventScroll: true });
    }
    return;
  }
  if (type === 'keyup' && modifiers.some(control => control.keys.delete(event.code))) {
    event.preventDefault(); updateHolds(); return;
  }
  const modifier = modifiers.find(control => event.code === control.code ||
    (target === control.button && ['Enter', 'Space'].includes(event.code)));
  if (type === 'keydown' && modifier && !modifier.button.disabled) {
    if (event.ctrlKey || event.altKey || event.metaKey || options.open || statePicker.open || (inHelp && help.open) ||
        target.closest?.('input, textarea, dialog, #cartridge-picker, [contenteditable]') ||
        (target.tagName === 'SELECT' && target !== speedSelect)) return;
    event.preventDefault();
    if (!event.repeat) {
      focusFromSpeedSelect();
      modifier.keys.add(event.code); updateHolds();
    }
    return;
  }
  if (!isRunning() || !keys[event.code]) return;
  const inControl = statePicker.open || options.open || (inHelp && help.open) ||
    target.closest?.('#cartridge-picker, .save-dialog, .fullscreen-feedback, #choose-state, #save-state, #load-state') ||
    ['INPUT', 'SELECT'].includes(target.tagName) ||
    (['BUTTON', 'A', 'SUMMARY'].includes(target.tagName) && ['Enter', 'Space'].includes(event.code));
  if (inControl && !(type === 'keyup' && held.has(event.code))) return;
  event.preventDefault();
  if (type === 'keydown' && event.repeat) return;
  if (type === 'keydown') held.add(event.code); else held.delete(event.code);
  keyboard = [...held].reduce((value, code) => value | keys[code], 0);
});
window.addEventListener('blur', clearInput);
for (const type of ['resize', 'orientationchange']) window.addEventListener(type, () => {
  clearVirtualInput(); clearModifiers();
});
// Each pointer owns its own mask. Releasing it never clears another pointer,
// a keyboard key or a physical gamepad button.
function virtualButtons() {
  let value = 0;
  for (const pointer of virtualPointers.values()) value |= pointer.bits;
  for (const bits of virtualKeys.values()) value |= bits;
  return value;
}
function paintVirtualInput() {
  const value = virtualButtons();
  for (const button of touchButtons) {
    const pressed = Boolean(value & Number(button.dataset.button));
    button.classList.toggle('pressed', pressed);
  }
  const stick = virtualPointers.get(stickOwner);
  joystick.classList.toggle('active', Boolean(stick?.engaged));
  joystick.classList.toggle('pressed', Boolean(stick?.bits));
  if (!stick) joystick.removeAttribute('style');
}
function clearVirtualInput() {
  for (const [id, pointer] of virtualPointers) {
    if (pointer.element.hasPointerCapture(id)) pointer.element.releasePointerCapture(id);
  }
  stickOwner = undefined;
  virtualPointers.clear(); virtualKeys.clear(); paintVirtualInput();
}
// Resolve one circle, never the union of nearby hits. The marked gap
// takes precedence over the rims of compact buttons even when disabled.
function faceAt(event, previous = 0) {
  if (!insideControl(event, face.getBoundingClientRect())) return 0;
  let edge = 0;
  for (const { element, bits } of faceRegions) {
    const r = element.getBoundingClientRect();
    const distance = Math.hypot(event.clientX - r.left - r.width / 2, event.clientY - r.top - r.height / 2);
    if (distance <= r.width / 2) return element.dataset.pair && !adjacentButtons.checked ? 0 : bits;
    // Allow 1px of jitter into neutral space, never delay another hit.
    if (bits === previous && distance <= r.width / 2 + 1) edge = bits;
  }
  return edge;
}
function directionAt(event, element) {
  const rect = element.getBoundingClientRect();
  if (!insideControl(event, rect)) return 0;
  const x = (event.clientX - rect.left) / rect.width, y = (event.clientY - rect.top) / rect.height;
  // Compact fullscreen columns can place a button across the D-pad's thirds.
  const button = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-button]');
  if (button && element.contains(button)) return Number(button.dataset.button);
  return (x < 1/3 ? 0x200 : x > 2/3 ? 0x100 : 0) | (y < 1/3 ? 0x800 : y > 2/3 ? 0x400 : 0);
}
// Clockwise from right in screen coordinates. Enter at 12 CSS pixels, release
// below 8. Retain the previous 45° sector for 5° past either boundary.
const sectors = [0x100, 0x500, 0x400, 0x600, 0x200, 0xa00, 0x800, 0x900];
export function joystickMask(dx, dy, previous = 0) {
  if (Math.hypot(dx, dy) < (previous ? 8 : 12)) return 0;
  const angle = Math.atan2(dy, dx) * 180 / Math.PI;
  if (previous) {
    const delta = (angle - sectors.indexOf(previous) * 45 + 540) % 360 - 180;
    if (Math.abs(delta) <= 27.5) return previous;
  }
  return sectors[(Math.round(angle / 45) + 8) % 8];
}
let stickOwner;
function startStick(event) {
  const rect = joystick.getBoundingClientRect();
  const floating = directionSelect.value === 'floating';
  const x = floating ? event.clientX : rect.left + rect.width / 2;
  const y = floating ? event.clientY : rect.top + rect.height / 2;
  // Keep the knob visible even when the true floating origin is outside the pad.
  joystick.style.setProperty('--center-x', Math.max(22, Math.min(rect.width - 22, x - rect.left)) + 'px');
  joystick.style.setProperty('--center-y', Math.max(22, Math.min(rect.height - 22, y - rect.top)) + 'px');
  stickOwner = event.pointerId;
  return { element: joystick, x, y, engaged: floating, travel: Math.min(rect.width, 132) / 2 - 22, bits: 0 };
}
function moveStick(event, pointer) {
  // A fixed stick starts steering only on entry, then tracks beyond the pad.
  if (!pointer.engaged && !insideControl(event, joystick.getBoundingClientRect())) return;
  pointer.engaged = true;
  const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
  pointer.bits = joystickMask(dx, dy, pointer.bits);
  // Limit only the artwork. Captured drags keep their true direction outside the pad.
  const scale = pointer.travel / Math.max(pointer.travel, Math.hypot(dx, dy));
  joystick.style.setProperty('--dx', dx * scale + 'px');
  joystick.style.setProperty('--dy', dy * scale + 'px');
}
// Touch adjustment can send a gap to a nearby button or even the canvas.
// Only the surface under the actual contact may grant ownership.
function controlAt(contact) {
  const hit = document.elementFromPoint(contact.clientX, contact.clientY);
  const group = hit?.closest('.dpad, #joystick, .face-buttons');
  if (group) return group;
  const button = hit?.closest('[data-button]');
  if (button && insideControl(contact, button.getBoundingClientRect())) return button;

  const left = dpad.parentElement, right = face.parentElement;
  let side = hit;
  if (hit === presentation && mobile.matches) {
    // Include unused gutter space up to the safe edges and the portrait split.
    const box = presentation.getBoundingClientRect(), style = getComputedStyle(presentation);
    const start = box.left + parseFloat(style.paddingLeft), end = box.right - parseFloat(style.paddingRight);
    if (contact.clientX < start || contact.clientX >= end) return;
    side = contact.clientX < (start + end) / 2 ? left : right;
  }
  if (side !== left && side !== right) return;
  const pad = side === right ? face : (joystick.hidden ? dpad : joystick);
  const rect = pad.getBoundingClientRect();
  if (!rect.width) return;
  // Borrow up to a quarter pad from blank space between the button rows.
  const margin = rect.width / 4;
  const shoulder = side.querySelector('.shoulder').getBoundingClientRect();
  const system = side.querySelector('.system').getBoundingClientRect();
  const { clientX: x, clientY: y } = contact;
  if (x < rect.left - margin || x >= rect.right + margin ||
      y < shoulder.bottom || y >= side.getBoundingClientRect().bottom ||
      y < rect.top - margin || y >= rect.bottom + margin) return;
  // Preserve the system button clearance whether it is above or below the pad.
  if (x >= system.left && x < system.right && y >= system.top - 12 && y < system.bottom + 12) return;
  return pad;
}
// Mark the entire pad as a click target so touch adjustment doesn't prefer
// the adjacent canvas. Only pointer events drive the controller.
for (const pad of [joystick, face]) pad.addEventListener('click', event => event.preventDefault());
// Releasing capture to open More can put a dialog action under the finger.
// Suppress the compatibility tap only on gameplay surfaces, never on More itself.
player.addEventListener('touchstart', event => {
  if (event.target.closest('.dpad, #joystick, .face-buttons, [data-button]') ||
      [...event.changedTouches].some(controlAt)) event.preventDefault();
}, { passive: false });
player.addEventListener('pointerdown', event => {
  if (!isRunning() || preview || (event.pointerType === 'mouse' && event.button !== 0)) return;
  const element = controlAt(event);
  if (!element) return;
  event.preventDefault();
  if (element === joystick && stickOwner !== undefined) return;
  let bits = 0;
  if (element === face) bits = faceAt(event);
  else if (element === dpad) bits = directionAt(event, dpad);
  else if (element !== joystick) bits = Number(element.dataset.button);
  if (element === face && !bits && !slideInput.checked) return;
  element.setPointerCapture(event.pointerId);
  if (element === joystick) {
    const pointer = startStick(event);
    moveStick(event, pointer);
    virtualPointers.set(event.pointerId, pointer);
  } else {
    virtualPointers.set(event.pointerId, { element, bits });
  }
  paintVirtualInput();
});
function releaseControlPointer({ pointerId }) {
  for (const { pointers } of modifiers) {
    if (pointers.delete(pointerId)) updateHolds();
  }
  if (!virtualPointers.delete(pointerId)) return;
  if (pointerId === stickOwner) stickOwner = undefined;
  paintVirtualInput();
}
// Capture can be revoked before the first move, before the browser sends
// gotpointercapture. In that case no lostpointercapture event is guaranteed.
window.addEventListener('pointermove', event => {
  const pointer = virtualPointers.get(event.pointerId);
  const owner = pointer?.element ?? modifiers.find(control => control.pointers.has(event.pointerId))?.button;
  if (owner && !owner.hasPointerCapture(event.pointerId)) return releaseControlPointer(event);
  if (!pointer) return;
  event.preventDefault();
  if (pointer.element === dpad) pointer.bits = directionAt(event, dpad);
  if (pointer.element === face && slideInput.checked) pointer.bits = faceAt(event, pointer.bits);
  if (pointer.element === joystick) moveStick(event, pointer);
  paintVirtualInput();
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) window.addEventListener(type, releaseControlPointer);
for (const button of touchButtons) {
  button.addEventListener('keydown', event => {
    if (!['Space', 'Enter'].includes(event.code)) return;
    event.preventDefault(); event.stopPropagation();
    if (!isRunning() || preview || event.repeat) return;
    virtualKeys.set(button, Number(button.dataset.button)); paintVirtualInput();
  });
  button.addEventListener('keyup', event => {
    if (!['Space', 'Enter'].includes(event.code)) return;
    event.preventDefault(); event.stopPropagation(); virtualKeys.delete(button); paintVirtualInput();
  });
  button.addEventListener('blur', () => { virtualKeys.delete(button); paintVirtualInput(); });
}
document.addEventListener('visibilitychange', event => {
  if (document.hidden) clearInput();
  const suspended = syncPlayback(true);
  if (document.hidden) checkpoint();
  if (!suspended) return;
  const saved = save(event);
  if (loading) loading.savedOnSuspend = saved;
});
window.addEventListener('pagehide', event => {
  pageShown = false;
  void syncWakeLock(true);
  clearInput(); flushAudio(); checkpoint(); void save(event);
});
window.addEventListener('pageshow', () => {
  pageShown = true;
  void syncWakeLock(true);
});

const profileDialog = $('save-data-dialog'), profileList = $('save-profiles');
const statePicker = $('state-picker'), stateToggle = $('choose-state'), newState = $('new-state');
const stateControls = stateToggle.parentElement;
const stateClose = $('close-state-picker'), importState = $('import-state'), stateFile = $('state-file');
const stateList = $('state-history'), stateMessage = $('state-message'), moreStates = $('more-states');
const removeStateDialog = $('remove-state-dialog');
for (const controls of [profileDialog, statePicker, stateControls, removeStateDialog]) {
  controls.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.repeat) event.preventDefault();
  });
}
let stateView, profileView, pendingStateLoad, saveNoticeTimer;
const saveDestinations = new Map();

function requireProfile(catalog, id) {
  const profile = catalog.profiles.find(profile => profile.id === id);
  if (!profile) throw new Error('This profile was removed. Export or duplicate any unsaved SRAM before reloading');
  return profile;
}

function updateSaveControls() {
  const disabled = !loaded || Boolean(loading) || restorePending || Boolean(preview);
  if (disabled && statePicker.open) closeStatePicker();
  const key = saveDestination(saveScope());
  updateStateTarget(key);
  $('save-data').hidden = !activeProfile;
  $('active-save-name').textContent = activeProfile?.name ?? '';
  for (const button of [$('save-data'), $('save-state'), stateToggle, $('load-state')]) {
    button.disabled = disabled || (button.id === 'load-state' && !key);
    if (saveBusy) button.setAttribute('aria-disabled', 'true');
    else button.removeAttribute('aria-disabled');
  }
}

async function saveAction(dialog, action) {
  if (!loaded || loading || restorePending || saveBusy) return;
  const message = dialog === profileDialog ? $('save-data-message') : dialog === statePicker ? stateMessage : $('save-status');
  saveBusy = true;
  updateSaveControls();
  clearError();
  message.textContent = '';
  try {
    await action();
  } catch (error) {
    if (dialog?.open) message.textContent = errorMessage(error);
    else report(error);
  } finally {
    core.discard_prepared_state();
    saveBusy = false;
    updateSaveControls();
  }
}

function finishSaveRestore(base, epoch) {
  check(core.commit_prepared_state());
  trackSram(base, epoch);
  clearInput();
  resetHistory();
  flushAudio();
  persistenceError = '';
  showErrors();
  lastTime = undefined;
  debt = 1;
  saveClock = performance.now();
  draw();
  setStatus(playbackStatus());
  updateSaveControls();
  newSession();
}

function button(label, click, accessibleName) {
  const control = document.createElement('button');
  control.type = 'button';
  control.textContent = label;
  if (accessibleName) control.setAttribute('aria-label', accessibleName);
  control.addEventListener('click', click);
  return control;
}

function downloadSave(data, name) {
  const url = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function liveSram() {
  return bytes(core.sram_buffer(), core.sram_len()).slice();
}

function preparedSram() {
  return bytes(core.prepared_state_sram_buffer(), core.sram_len()).slice();
}

function prepareProfile(data) {
  if (data !== null) copyInput(data);
  check(core.prepare_profile(data !== null ? 1 : 0));
}

function changeProfile(id, mode, data) {
  const view = profileView;
  return saveAction(profileDialog, () => lockSaves(activeHash, () => {
    if (!profileDialog.open || view !== profileView) return;
    if (id === activeProfile.id) { profileDialog.close(); return; }
    let catalog = readProfiles(activeHash);
    const retained = catalog.profiles.some(profile => profile.id === activeProfile.id);
    if (retained) {
      try { persistActiveSram(encodeSram(liveSram())); }
      catch (error) { finishSramSave(error); throw error; }
      catalog = readProfiles(activeHash);
    }
    if (!retained && mode !== 'duplicate') requireProfile(catalog, activeProfile.id);
    let profile, base;
    if (id) {
      profile = requireProfile(catalog, id);
      base = readSramData(activeHash, id);
      prepareProfile(decodeSram(base, core.sram_len()));
      catalog.selected = id;
      writeProfiles(activeHash, catalog);
    } else {
      prepareProfile(mode === 'duplicate' ? liveSram() : data ?? null);
      profile = addStoredProfile(activeHash, catalog, preparedSram());
      catalog.selected = profile.id;
      persistNewProfile(activeHash, catalog, profile);
      base = readSramData(activeHash, profile.id);
    }
    activeProfile = profile;
    finishSaveRestore(base, profile.epoch);
    profileDialog.close();
  }));
}

function deleteProfile(id) {
  return saveAction(profileDialog, () => lockSaves(activeHash, async () => {
    const hash = activeHash;
    const view = profileView;
    const inUse = await historyExists({ hash, profile: id });
    if (!profileDialog.open || view !== profileView) return;
    const catalog = readProfiles(hash);
    const profile = requireProfile(catalog, id);
    requireProfile(catalog, activeProfile.id);
    if (inUse) throw new Error(`Remove the saved states for ${profile.name} before deleting its save data.`);
    if (!confirm(`Delete ${profile.name} and its game save data?`)) return;
    const isActive = activeProfile.id === id;
    catalog.profiles = catalog.profiles.filter(item => item.id !== id);
    if (isActive) {
      const replacement = catalog.profiles.find(item => item.id === catalog.selected) ?? catalog.profiles[0];
      const base = replacement ? readSramData(hash, replacement.id) : null;
      prepareProfile(decodeSram(base, core.sram_len()));
      activeProfile = replacement ?? addStoredProfile(hash, catalog, preparedSram());
      catalog.selected = activeProfile.id;
      try {
        if (replacement) writeProfiles(hash, catalog);
        else persistNewProfile(hash, catalog, activeProfile);
      } catch (error) {
        activeProfile = profile;
        throw error;
      }
      finishSaveRestore(replacement ? base : readSramData(hash, activeProfile.id), activeProfile.epoch);
    } else {
      if (catalog.selected === id) catalog.selected = activeProfile.id;
      writeProfiles(hash, catalog);
    }
    removeSram(hash, id);
    renderProfiles();
    profileDialog.querySelector('[autofocus]').focus();
  }));
}

function renderProfiles() {
  const catalog = readProfiles(activeHash);
  profileList.replaceChildren();
  for (const profile of catalog.profiles) {
    const row = document.createElement('li');
    const selected = profile.id === activeProfile.id;
    const select = button(profile.name, () => void changeProfile(profile.id));
    if (selected) select.setAttribute('aria-current', 'true');
    row.append(select);
    const time = document.createElement('span');
    time.className = 'save-time';
    try {
      const timestamp = sramTimestamp(activeHash, profile.id);
      time.textContent = timestamp ? new Date(timestamp).toLocaleString() : 'No recorded save time';
    } catch { time.textContent = 'Save data unavailable'; }
    row.append(time, button('Delete', () => void deleteProfile(profile.id), `Delete ${profile.name}`));
    profileList.append(row);
  }
}

profileDialog.addEventListener('close', () => {
  // A resize can move Save data between the gutter and a closed More dialog.
  // Chromium may still focus the closing dialog until the next layout.
  const focused = document.activeElement;
  if (mobile.matches && !profileDialog.open && (focused === document.body || profileDialog.contains(focused))) {
    restoreControlFocus($('save-data'));
  }
});
$('save-data').addEventListener('click', () => {
  if (!activeProfile || loading || saveBusy || restorePending) return;
  clearInput();
  profileView = {};
  $('save-data-message').textContent = '';
  profileDialog.showModal();
  try {
    renderProfiles();
    if (hasPendingSram(activeHash)) {
      const view = profileView;
      void saveAction(profileDialog, () => lockSaves(activeHash, () => {
        if (!profileDialog.open || view !== profileView) return;
        settlePendingSram(activeHash, core.sram_len());
        renderProfiles();
      }));
    }
  }
  catch (error) { $('save-data-message').textContent = error.message; }
});
$('new-save-profile').addEventListener('click', () => void changeProfile());
$('duplicate-save-profile').addEventListener('click', () => void changeProfile(undefined, 'duplicate'));
$('export-sram').addEventListener('click', () => void saveAction(profileDialog, () => {
  downloadSave(liveSram(), `${activeHash.slice(0, 12)}-${activeProfile.id}.srm`);
}));
$('import-sram').addEventListener('click', () => { if (!saveBusy) $('sram-file').click(); });
$('sram-file').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file || !profileDialog.open) return;
  const view = profileView;
  await saveAction(profileDialog, async () => {
    if (file.size !== core.sram_len()) throw new Error(`Choose raw SRAM of exactly ${core.sram_len()} bytes for this cartridge.`);
    const data = new Uint8Array(await file.arrayBuffer());
    await lockSaves(activeHash, () => {
      if (!profileDialog.open || view !== profileView) return;
      const catalog = readProfiles(activeHash);
      const profile = addStoredProfile(activeHash, catalog, data);
      persistNewProfile(activeHash, catalog, profile);
      renderProfiles();
      $('save-data-message').textContent = `Imported as ${profile.name}. Select it to play.`;
    });
  });
});

function saveScope() {
  return { hash: activeHash, profile: activeProfile?.id ?? '' };
}

const destinationScope = ({ hash, profile }) => `${hash}:${profile}`;
const saveDestination = scope => saveDestinations.get(destinationScope(scope));
const stateTime = (key, short = false) => new Date(key[2]).toLocaleString(undefined, {
  year: short ? undefined : 'numeric', month: 'numeric', day: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

function updateStateTarget(key) {
  const label = $('state-target');
  label.textContent = key ? stateTime(key, true) : 'New state';
  label.title = key ? stateTime(key) : '';
}

function selectSaveDestination(scope, key) {
  if (key) saveDestinations.set(destinationScope(scope), key);
  else saveDestinations.delete(destinationScope(scope));
  updateSaveControls();
  checkpoint();
}

function ensureScope(scope) {
  if (scope.hash !== activeHash || scope.profile !== (activeProfile?.id ?? '')) {
    throw new Error('The cartridge or save data profile changed. Try again.');
  }
  if (scope.profile) requireProfile(readProfiles(scope.hash), scope.profile);
}

function thumbnail(pointer, width) {
  const raw = document.createElement('canvas');
  raw.width = width;
  raw.height = 224;
  const rawContext = raw.getContext('2d');
  const pixelData = rawContext.createImageData(width, raw.height);
  pixelData.data.set(bytes(pointer, pixelData.data.length));
  rawContext.putImageData(pixelData, 0, 0);
  const preview = document.createElement('canvas');
  preview.width = 128;
  preview.height = 112;
  preview.getContext('2d', { alpha: false }).drawImage(raw, 0, 0, preview.width, preview.height);
  return new Promise((resolve, reject) => preview.toBlob(blob => {
    if (blob) resolve(blob);
    else reject(new Error('Could not create a screenshot'));
  }, 'image/jpeg', .78));
}

$('save-state').addEventListener('click', () => void saveAction(null, async () => {
  void requestPersistentStorage();
  if (statePicker.open) closeStatePicker();
  const scope = saveScope();
  const destination = saveDestination(scope);
  const time = Date.now();
  const snapshot = snapshotBytes();
  const preview = await thumbnail(core.framebuffer(), core.framebuffer_width());
  const key = await lockSaves(scope.hash, () => {
    ensureScope(scope);
    return writeState(scope, time, snapshot, preview, destination);
  });
  selectSaveDestination(scope, key);
  if (!key) throw new Error('The save destination no longer exists. Save again to create a new state.');
  const message = $('save-status');
  message.textContent = 'State saved.';
  clearTimeout(saveNoticeTimer);
  saveNoticeTimer = setTimeout(() => {
    if (message.textContent === 'State saved.') message.textContent = '';
  }, 3000);
}));

function clearHistory(view) {
  if (!view) return;
  for (const url of view.previews) URL.revokeObjectURL(url);
  view.previews.clear();
  stateList.replaceChildren();
  moreStates.hidden = true;
  view.before = undefined;
}

function isHistoryOpen(view) {
  return view && view === stateView && statePicker.open;
}

async function showHistory(view, append = false) {
  const { entries, more } = await historyPage(view.scope, append ? view.before : undefined);
  if (!isHistoryOpen(view)) return;
  if (!append) clearHistory(view);
  stateMessage.textContent = stateList.children.length || entries.length ? '' : 'No saved states yet.';
  const selected = saveDestination(view.scope);
  newState.setAttribute('aria-current', String(!selected));
  let first;
  for (const { key, thumbnail } of entries) {
    view.before = key;
    const row = document.createElement('li');
    const time = stateTime(key);
    const action = button('', () => chooseState(view, key), `Select state from ${time}`);
    action.className = 'state-option';
    if (key[3] === selected?.[3]) action.setAttribute('aria-current', 'true');
    const image = document.createElement('img');
    image.alt = '';
    image.width = 128;
    image.height = 112;
    const url = URL.createObjectURL(thumbnail);
    image.src = url;
    view.previews.add(url);
    const timestamp = document.createElement('time');
    timestamp.dateTime = new Date(key[2]).toISOString();
    timestamp.textContent = time;
    const mark = document.createElement('span');
    mark.className = 'state-check';
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = '✓';
    action.append(image, timestamp, mark);
    const remove = button('Remove', () => {
      if (saveBusy) return;
      $('remove-state-message').textContent = `Saved state from ${time}`;
      removeStateDialog.returnValue = '';
      removeStateDialog.addEventListener('close', () => {
        if (removeStateDialog.returnValue === 'remove' && isHistoryOpen(view)) {
          void deleteHistoryState(view, key, row, url);
        }
      }, { once: true });
      remove.focus({ preventScroll: true });
      // Browser confirmation prompts exit element fullscreen.
      removeStateDialog.showModal();
    }, `Remove state from ${time}`);
    row.append(
      action,
      button('Export', () => void exportHistoryState(view, key), `Export state from ${time}`),
      remove);
    stateList.append(row);
    first ??= action;
  }
  moreStates.hidden = !more;
  if (append) first?.focus();
}

function chooseState(view, key) {
  if (!isHistoryOpen(view) || saveBusy) return;
  selectSaveDestination(view.scope, key);
  closeStatePicker();
}

function closeStatePicker() {
  if (removeStateDialog.open) removeStateDialog.close('cancel');
  statePicker.close();
  clearHistory(stateView);
  stateView = undefined;
  restoreControlFocus(stateToggle);
}

stateToggle.addEventListener('click', () => {
  if (!loaded || loading || saveBusy || restorePending || statePicker.open) return;
  clearInput();
  const view = stateView = { scope: saveScope(), previews: new Set() };
  newState.setAttribute('aria-current', String(!saveDestination(view.scope)));
  stateMessage.textContent = 'Loading history…';
  statePicker.showModal();
  void showHistory(view).catch(error => {
    if (isHistoryOpen(view)) stateMessage.textContent = error.message;
  });
});
statePicker.addEventListener('cancel', event => {
  event.preventDefault();
  closeStatePicker();
});
statePicker.addEventListener('keydown', event => {
  if (event.key !== 'Tab') return;
  const last = moreStates.hidden ? importState : moreStates;
  if (event.target !== statePicker && event.target !== (event.shiftKey ? stateClose : last)) return;
  event.preventDefault();
  (event.shiftKey ? last : stateClose).focus();
});
stateClose.addEventListener('click', closeStatePicker);
$('state-picker-backdrop').addEventListener('click', closeStatePicker);
newState.addEventListener('click', () => chooseState(stateView));
moreStates.addEventListener('click', () => {
  if (isHistoryOpen(stateView)) void saveAction(statePicker, () => showHistory(stateView, true));
});

function prepareSnapshot(snapshot) {
  if (!(snapshot instanceof Uint8Array)) throw new Error('The saved state is missing or invalid.');
  if (snapshot.length > core.snapshot_max_len()) throw new Error('Save state exceeds the supported size.');
  copyInput(snapshot);
  check(core.prepare_snapshot());
}

function preserveSram(scope, rewind = false) {
  const { hash, profile } = scope;
  if (!profile) return;
  const current = liveSram(), incoming = preparedSram();
  const base = readSramData(hash, profile);
  const catalog = readProfiles(hash);
  const record = requireProfile(catalog, profile);
  if (rewind) {
    // A rewind intentionally discards our future, never another writer's.
    const { target } = activeSram;
    if (target.id !== profile || target.base !== base || target.epoch !== record.epoch ||
        !readPendingSram(hash, current.length, { profileId: profile }).next().done) {
      throw new Error('Save data changed or is pending. Reopen the game before rewinding.');
    }
    return replaceSram(hash, catalog, record, base, incoming);
  }
  const persisted = decodeSram(base, current.length);
  const priorImages = [{ data: current, source: 'Current game' }];
  if (persisted && !sameSram(current, persisted)) priorImages.push({ data: persisted, source: 'Last saved' });
  // The ROM lock serializes replay with this restore. Preserve journal images
  // alongside live and saved SRAM so replay cannot replace the selected bytes.
  const pending = [...readPendingSram(hash, current.length, { profileId: profile })];
  for (const { data } of pending) {
    if (!priorImages.some(image => sameSram(data, image.data))) priorImages.push({ data, source: 'Pending save' });
  }
  const recover = priorImages.filter(({ data }) => !sameSram(data, incoming));
  for (const { data, source } of recover) recoverSram(hash, profile, data, source);
  // Recovery may have changed the catalog.
  const updated = readProfiles(hash);
  const saved = replaceSram(hash, updated, requireProfile(updated, profile), base, incoming);
  for (const { storage, key } of pending) {
    // The new epoch protects the restored SRAM even if cleanup fails.
    try { storage.removeItem(key); } catch {}
  }
  return { ...saved, recovered: Boolean(recover.length) };
}

function replaceSram(hash, catalog, record, base, incoming) {
  const data = encodeSram(incoming);
  const previousEpoch = record.epoch;
  // Revoke old write claims even when the bytes match. A tab can stage an
  // exit save outside the lock or in session storage this tab cannot read.
  record.epoch = crypto.randomUUID();
  writeProfiles(hash, catalog);
  if (data !== base) {
    try {
      writeSramData(hash, record.id, data);
    } catch (error) {
      // The SRAM write was rejected. Restore the prior epoch under the same lock
      // so tabs with the unchanged SRAM can still save to this profile.
      record.epoch = previousEpoch;
      writeProfiles(hash, catalog);
      throw error;
    }
  }
  return { data, epoch: record.epoch };
}

$('load-state').addEventListener('click', () => void saveAction(null, async () => {
  const scope = saveScope();
  const key = saveDestination(scope);
  if (!key) return;
  if (statePicker.open) closeStatePicker();
  const load = pendingStateLoad = { cancelled: false };
  try {
    const snapshot = await readState(key);
    if (load.cancelled) return;
    await lockSaves(scope.hash, () => {
      if (load.cancelled) return;
      ensureScope(scope);
      if (snapshot === undefined) selectSaveDestination(scope);
      prepareSnapshot(snapshot);
      let protectedSram;
      try { protectedSram = preserveSram(scope); }
      catch (error) { throw new Error(`Could not protect SRAM before restoring: ${errorMessage(error)}. Retry when storage is available.`); }
      finishSaveRestore(protectedSram?.data, protectedSram?.epoch);
      $('save-status').textContent = protectedSram?.recovered ? 'State loaded. Previous SRAM is available in Save data.' : 'State loaded.';
    });
  } finally {
    pendingStateLoad = undefined;
  }
}));

function exportHistoryState(view, key) {
  return saveAction(statePicker, async () => {
    const snapshot = await readState(key);
    if (!isHistoryOpen(view)) return;
    prepareSnapshot(snapshot);
    downloadSave(snapshot, `${key[0].slice(0, 12)}-${key[2]}-${key[3]}.snesstate`);
  });
}

function deleteHistoryState(view, key, row, url) {
  return saveAction(statePicker, async () => {
    await lockSaves(view.scope.hash, () => removeState(key));
    if (saveDestination(view.scope)?.[3] === key[3]) selectSaveDestination(view.scope);
    if (!isHistoryOpen(view)) return;
    newState.setAttribute('aria-current', String(!saveDestination(view.scope)));
    const next = row.nextElementSibling ?? row.previousElementSibling;
    row.remove();
    URL.revokeObjectURL(url);
    view.previews.delete(url);
    if (!stateList.children.length && moreStates.hidden) stateMessage.textContent = 'No saved states yet.';
    (next?.querySelector('button') ?? newState).focus();
  });
}

importState.addEventListener('click', () => {
  if (saveBusy || !isHistoryOpen(stateView)) return;
  stateView.importing = true;
  stateFile.click();
});
stateFile.addEventListener('cancel', () => {
  if (stateView) stateView.importing = false;
});
stateFile.addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  const view = stateView;
  if (!file || !isHistoryOpen(view)) return;
  await saveAction(statePicker, async () => {
    if (file.size > core.snapshot_max_len()) throw new Error('Save state exceeds the supported size.');
    const time = Date.now();
    const snapshot = new Uint8Array(await file.arrayBuffer());
    if (!isHistoryOpen(view)) return;
    ensureScope(view.scope);
    prepareSnapshot(snapshot);
    const preview = await thumbnail(core.prepared_state_framebuffer(), core.prepared_state_framebuffer_width());
    await lockSaves(view.scope.hash, () => {
      if (!isHistoryOpen(view)) return;
      ensureScope(view.scope);
      return writeState(view.scope, time, snapshot, preview);
    });
    await showHistory(view);
    if (isHistoryOpen(view)) stateMessage.textContent = 'State imported.';
  }).finally(() => {
    view.importing = false;
  });
});

// Keep the small selection synchronously, even if the page closes before
// IndexedDB commits. A new timeline invalidates an older in-flight snapshot.
const sessionKey = 'snes-rust:session';
let timeline, writingCheckpoint = false, checkpointRequested = false;

function newSession() {
  timeline = crypto.randomUUID();
  checkpoint();
}

async function checkpoint() {
  if (!timeline || loading || restorePending) return;
  const scope = saveScope();
  const session = { ...scope, timeline, playing: playRequested, target: saveDestination(scope) };
  try {
    localStorage.setItem(sessionKey, JSON.stringify(session));
    if (writingCheckpoint) {
      checkpointRequested = true;
      return;
    }
    writingCheckpoint = true;
    try {
      await writeCheckpoint({ ...scope, timeline, epoch: activeSram?.target.epoch, snapshot: snapshotBytes() });
    } finally {
      writingCheckpoint = false;
      if (checkpointRequested) {
        checkpointRequested = false;
        void checkpoint();
      }
    }
  } catch {
    if (timeline === session.timeline && !$('save-status').textContent) {
      $('save-status').textContent = 'Automatic resume could not be saved.';
    }
  }
}

// Called under the cartridge lock after native journal replay and insertion.
// Only the validated machine changes. Resume never writes to a profile.
function resumeMachine(session, pendingError) {
  const { hash, profile } = saveScope();
  const { saved, target } = session;
  const sameProfile = session.profile === profile;
  if (sameProfile && target) saveDestinations.set(destinationScope(session), target);
  if (session.missingTarget && !pendingError) $('save-status').textContent = 'Selected state unavailable. New state selected.';
  timeline = session.timeline;
  try {
    if (pendingError || !sameProfile || saved?.hash !== hash || saved.profile !== profile ||
        saved.timeline !== timeline || saved.epoch !== activeProfile?.epoch) throw new Error();
    prepareSnapshot(saved.snapshot);
    if (profile && !sameSram(preparedSram(), liveSram())) throw new Error();
    check(core.commit_prepared_state());
  } catch {
    timeline = crypto.randomUUID();
    if (!pendingError) $('save-status').textContent = 'Could not resume the checkpoint. Opened with current save data.';
  } finally {
    core.discard_prepared_state();
  }
}

async function reopenSession() {
  const session = JSON.parse(localStorage.getItem(sessionKey));
  if (!session) return;
  const { hash, profile, target } = session;
  if (!isRomHash(hash) || typeof session.playing !== 'boolean' || typeof session.timeline !== 'string') throw new Error();
  const demo = Object.values(demos).find(item => item.hash === hash);
  const game = demo ?? await libraryTransaction('cartridges', 'readonly', tx => tx.objectStore('cartridges').get(hash));
  if (!game || !hasCartridgeName(game)) throw new Error();
  session.saved = await readCheckpoint().catch(() => undefined);
  if (target && !(Array.isArray(target) && target.length === 4 && target[0] === hash && target[1] === profile &&
      Number.isSafeInteger(target[2]) && typeof target[3] === 'string' && await stateExists(target).catch(() => false))) {
    session.target = undefined;
    session.missingTarget = true;
  }
  await loadCartridge(game.name, () => demo ? readDemo(demo) : readCartridge(hash),
    { demo, savedHash: demo ? undefined : hash, session });
  // A reload can restore the scroll position of the controls below the player.
  if (mobile.matches && playRequested) presentation.scrollIntoView();
  const unlock = () => {
    if (volume && isRunning() && audio?.state !== 'running') void activateAudio();
  };
  // Touch activation can arrive on release. Capture key presses before
  // focused controller buttons consume them.
  document.addEventListener('pointerup', unlock, true);
  document.addEventListener('keydown', unlock, true);
}

placePlayerControls();

try {
  const response = await fetch('snes_wasm.wasm'); if (!response.ok) throw new Error(`Wasm download failed: HTTP ${response.status}`);
  const result = await WebAssembly.instantiate(await response.arrayBuffer(), {}); core = result.instance.exports;
  try { await reopenSession(); }
  catch { $('save-status').textContent = 'Could not reopen the last game. Insert a cartridge to play.'; }
  if (!loaded) setStatus('Ready');
  enableSources(true);
  requestAnimationFrame(animate);
} catch (e) { report(e); setStatus('Emulator unavailable'); enableSources(false); }

navigator.serviceWorker?.register('./service-worker.js', { scope: './' })
  .catch(error => console.warn('Could not prepare offline play:', error));
