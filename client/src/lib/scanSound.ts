/* The sound of a barcode that the phone's camera has read: one short, clear beep, as a shop's scanner makes.

   It is a recording that is played, not a tone of the browser's own sound engine (Web Audio): an iPhone keeps
   that engine quiet while the phone is on silent, and it can stay quiet once the camera was opened. A recording
   is heard like a song is, as loud as the phone's volume. */

const TONE = 2200, SECONDS = 0.14, RATE = 22050;

/** The beep as a sound file (WAV), written here so that there is nothing to fetch at the moment it is needed. */
function beepFile(): string {
  const samples = Math.round(RATE * SECONDS), file = new DataView(new ArrayBuffer(44 + samples * 2));
  const say = (at: number, word: string) => Array.from(word).forEach((letter, i) => file.setUint8(at + i, letter.charCodeAt(0)));
  say(0, "RIFF"); file.setUint32(4, 36 + samples * 2, true); say(8, "WAVEfmt ");
  file.setUint32(16, 16, true); file.setUint16(20, 1, true); file.setUint16(22, 1, true); // plain samples, one channel
  file.setUint32(24, RATE, true); file.setUint32(28, RATE * 2, true); file.setUint16(32, 2, true); file.setUint16(34, 16, true);
  say(36, "data"); file.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) {
    const turn = (2 * Math.PI * TONE * i) / RATE;
    // (It comes and goes softly, so it doesn't click. Its overtone is what small loudspeakers give best.)
    const level = Math.min(1, i / (RATE * 0.004), (samples - i) / (RATE * 0.03)) * 0.95;
    file.setInt16(44 + i * 2, Math.round(32767 * level * (Math.sin(turn) + 0.3 * Math.sin(3 * turn))), true);
  }
  return `data:audio/wav;base64,${btoa(String.fromCharCode(...Array.from(new Uint8Array(file.buffer))))}`;
}

let beep: HTMLAudioElement | null = null;

/** For the press that opens the camera: a phone lets a sound out later only if a press has started it once, so it is
    started here, unheard. */
export function readyScanSound(): void {
  try {
    const sound = (beep ??= new Audio(beepFile()));
    sound.muted = true;
    // (Not when the barcode was quicker, and it is being heard already.)
    sound.play().then(() => { if (sound.muted) sound.pause(); }).catch(() => {});
  } catch { /* a browser that plays no sound */ }
}

/** A barcode was read: the beep, and a short buzz on the phones that have it. */
export function scanSound(): void {
  try { navigator.vibrate?.(60); } catch { /* not a phone that buzzes */ }
  if (!beep) return;
  beep.muted = false;
  beep.currentTime = 0;
  beep.play().catch(() => {});
}
