/* The sound of a barcode that the phone's camera has read: one short note, at the very moment it is read.

   It is made by the browser's own sound engine (Web Audio), which is made ready while the camera opens. A sound file
   takes a part of a second to start on a phone, and would be heard after the picture has already stopped. */

const NOTE = 1900, SECONDS = 0.12, LOUD = 0.655;

/** The note, which fades by itself. */
function note(engine: AudioContext): AudioBuffer {
  const rate = engine.sampleRate, samples = Math.round(rate * SECONDS);
  const sound = engine.createBuffer(1, samples, rate), wave = sound.getChannelData(0);
  for (let i = 0; i < samples; i++) {
    const t = i / rate;
    // (It comes in over 2 ms and is gone at the end, so it never clicks.)
    const edge = Math.min(1, t / 0.002, (SECONDS - t) / 0.012);
    wave[i] = LOUD * edge * Math.exp(-t / 0.024) * Math.sin(2 * Math.PI * NOTE * t);
  }
  return sound;
}

let engine: AudioContext | null = null;
let sound: AudioBuffer | null = null;

/** An iPhone keeps a page's sound engine quiet while the phone is on silent, unless the page says that it is playing. */
function playing(yes: boolean) {
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = yes ? "playback" : "auto";
}

/** For the press that opens the camera: a phone lets a page sound only from a press on. (A new engine each time: one that
    slept with the page can stay silent on an iPhone.) */
export function readyScanSound(): void {
  restScanSound();
  try {
    playing(true);
    engine = new (window.AudioContext || (window as any).webkitAudioContext)();
    engine.resume().catch(() => {});
    sound = note(engine);
  } catch {
    engine = null; // a browser that plays no sound
  }
}

/** A barcode was read: the note, and a short buzz on the phones that have it. */
export function scanSound(): void {
  try { navigator.vibrate?.(60); } catch { /* not a phone that buzzes */ }
  if (!engine || !sound) return;
  try {
    if (engine.state !== "running") engine.resume().catch(() => {});
    const player = engine.createBufferSource();
    player.buffer = sound;
    player.connect(engine.destination);
    player.start();
  } catch { /* silent then */ }
}

/** Nothing is being scanned any more: the engine is put away, once what it plays has been heard. */
export function restScanSound(): void {
  const done = engine;
  if (!done) return;
  engine = sound = null;
  window.setTimeout(() => {
    done.close().catch(() => {});
    if (!engine) playing(false);
  }, SECONDS * 1000 + 200);
}
