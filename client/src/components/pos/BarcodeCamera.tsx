import { Fragment, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { CameraOff, Check, Flashlight, FlashlightOff, Loader2, ScanBarcode, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { barcodeReader, cameraInPage, readPhoto, readPicture, type Found } from "@/lib/barcodeReader";

/* Selling from a phone: its camera is the scanner.

   `ScanButton` opens the camera. It looks for a barcode by itself, takes the first one the shop knows and
   closes. Where the page may not show a camera (no https) the phone's own camera takes a photo of the tag,
   and the code is read from it. */

/** What a code is good for: the thing to do once the camera has closed, false when nothing has that code,
    "wait" while the till can't tell yet. */
type OnCode = (code: string) => (() => void) | false | "wait";
type CameraProps = {
  ar: boolean;
  /** Said under the frame while it looks. */
  title: string;
  onCode: OnCode;
  onPhoto: () => void;
  onClose: () => void;
};

let beeper: AudioContext | null = null;
/** Phones only let a sound out once a press has started it. */
function readyBeep() {
  try {
    beeper ??= new (window.AudioContext || (window as any).webkitAudioContext)();
    void beeper.resume();
  } catch { /* no sound on this phone */ }
}
function beep() {
  try { navigator.vibrate?.(60); } catch { /* not a phone that buzzes */ }
  if (!beeper) return;
  try {
    const tone = beeper.createOscillator(), volume = beeper.createGain(), now = beeper.currentTime;
    tone.frequency.value = 1900;
    volume.gain.setValueAtTime(0.18, now);
    volume.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    tone.connect(volume).connect(beeper.destination);
    tone.start(now);
    tone.stop(now + 0.12);
  } catch { /* silent then */ }
}

/** The bars of a real barcode: where each one starts and how wide it is, out of 95. The two at either end stay whole. */
const BARS: [at: number, wide: number][] = [
  [0, 1], [2, 1], [6, 1], [8, 2], [11, 1], [14, 3], [18, 2], [22, 2], [26, 1], [29, 2], [32, 4], [37, 1], [40, 3], [44, 1], [46, 1],
  [48, 1], [50, 2], [54, 2], [57, 2], [60, 2], [64, 1], [69, 1], [71, 1], [73, 3], [78, 1], [81, 3], [85, 1], [89, 1], [92, 1], [94, 1],
];
/** From the catch until the camera makes way for what it found, and until it is gone. */
const SHOWN_MS = 560, GONE_MS = 720;
/** After this many looks at an empty frame, the rest of the picture is looked at too. */
const LOOKS_IN_FRAME = 6;

function BarcodeCamera({ ar, title, onCode, onPhoto, onClose }: CameraProps) {
  const t = (arabic: string, english: string) => (ar ? arabic : english);
  const video = useRef<HTMLVideoElement>(null), frame = useRef<HTMLDivElement>(null), closeButton = useRef<HTMLButtonElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const [state, setState] = useState<"starting" | "on" | "refused" | "none" | "failed">("starting");
  const [light, setLight] = useState<boolean | null>(null); // null: this camera has none
  const [unknown, setUnknown] = useState("");
  /** The code it has, and how the frame gets from its place to there. */
  const [caught, setCaught] = useState<{ code: string; over: string; turn: number } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const live = useRef({ onCode, onClose });
  live.current = { onCode, onClose };

  // The camera, for as long as this is open and the page is in front.
  useEffect(() => {
    let gone = false, stream: MediaStream | null = null, turn = 0;
    const stop = () => {
      turn += 1;
      stream?.getTracks().forEach((one) => one.stop());
      stream = null;
      track.current = null;
    };
    const start = async () => {
      stop();
      const mine = turn;
      try {
        const opened = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (gone || mine !== turn || !video.current) return opened.getTracks().forEach((one) => one.stop());
        stream = opened;
        track.current = opened.getVideoTracks()[0] ?? null;
        video.current.srcObject = opened;
        await video.current.play().catch(() => {});
        const can = (track.current?.getCapabilities?.() ?? {}) as { torch?: boolean; focusMode?: string[] };
        if (can.focusMode?.includes("continuous")) track.current?.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => {});
        setLight(can.torch ? false : null);
        setState("on");
      } catch (err: any) {
        if (gone || mine !== turn) return;
        setState(err?.name === "NotAllowedError" || err?.name === "SecurityError" ? "refused" : err?.name === "NotFoundError" || err?.name === "OverconstrainedError" ? "none" : "failed");
      }
    };
    const seen = () => (document.hidden ? stop() : void start());
    barcodeReader().catch(() => {});
    void start();
    document.addEventListener("visibilitychange", seen);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", seen);
      stop();
    };
  }, []);

  // Looking for a code, one picture after the other, until there is one.
  useEffect(() => {
    if (state !== "on") return;
    let over = false, looks = 0, stranger = { text: "", times: 0 }, aside = "";
    const timers: Record<string, number> = {};
    const picture = document.createElement("canvas"), draw = picture.getContext("2d", { willReadFrequently: true })!;
    const say = (code: string) => {
      window.clearTimeout(timers.quiet);
      setUnknown(code);
      timers.quiet = window.setTimeout(() => setUnknown(""), 1800);
    };
    /** Copies what is in the frame (and a little around it), or all that shows. Says how the copy lies on the screen; null while there is no picture yet. */
    const take = (all: boolean) => {
      const from = video.current, home = frame.current?.getBoundingClientRect();
      if (!from?.videoWidth || !home) return null;
      const v = from.getBoundingClientRect(), scale = Math.max(v.width / from.videoWidth, v.height / from.videoHeight);
      const zero = { x: v.left + (v.width - from.videoWidth * scale) / 2, y: v.top + (v.height - from.videoHeight * scale) / 2 };
      const part = all ? v : { left: home.left - home.width * 0.08, top: home.top - home.height * 0.3, width: home.width * 1.16, height: home.height * 1.6 };
      const left = Math.max(0, (part.left - zero.x) / scale), top = Math.max(0, (part.top - zero.y) / scale);
      const w = Math.min(from.videoWidth - left, part.width / scale), h = Math.min(from.videoHeight - top, part.height / scale);
      if (w < 40 || h < 20) return null;
      picture.width = Math.min(all ? 1000 : 1280, Math.round(w));
      picture.height = Math.round((h * picture.width) / w);
      draw.drawImage(from, left, top, w, h, 0, 0, picture.width, picture.height);
      return { x: zero.x + left * scale, y: zero.y + top * scale, scale: (w * scale) / picture.width, home };
    };
    /** It is there: the picture stops, the frame closes over the code, and the camera makes way for what it is. */
    const hold = (code: Found, copy: NonNullable<ReturnType<typeof take>>, act: () => void) => {
      over = true;
      const { home } = copy, { turn } = code, size = Math.min(1.1, (window.innerWidth - 16) / (home.width * 1.14), Math.max(0.5, (code.wide * copy.scale) / home.width));
      // Over the code, and never beyond the screen's edge.
      const w = home.width * size * 1.14, h = home.height * size * 1.2, cos = Math.abs(Math.cos(turn)), sin = Math.abs(Math.sin(turn));
      const within = (at: number, long: number, room: number) => (long >= room ? room / 2 : Math.min(room - long / 2, Math.max(long / 2, at)));
      const x = within(copy.x + code.x * copy.scale, w * cos + h * sin, window.innerWidth) - home.left - home.width / 2;
      const y = within(copy.y + code.y * copy.scale, w * sin + h * cos, window.innerHeight) - home.top - home.height / 2;
      video.current?.pause();
      beep();
      setUnknown("");
      setCaught({ code: code.text, over: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${turn.toFixed(3)}rad) scale(${size.toFixed(3)})`, turn });
      timers.shown = window.setTimeout(() => {
        setLeaving(true);
        act();
      }, SHOWN_MS);
      timers.gone = window.setTimeout(() => live.current.onClose(), GONE_MS);
    };
    const look = async () => {
      if (over) return;
      let wait = 60;
      try {
        const all = looks >= LOOKS_IN_FRAME && looks % 2 === 0, copy = document.hidden ? null : take(all);
        if (copy) {
          const code = await readPicture(picture);
          if (over) return;
          looks = code && !all ? 0 : looks + 1;
          // Beside the frame it has to be seen twice: she may only be passing over it.
          const sure = !!code && (!all || aside === code.text);
          if (all) aside = code?.text ?? "";
          if (code && sure) {
            const act = live.current.onCode(code.text);
            if (typeof act === "function") return hold(code, copy, act);
            if (act === false) {
              // Said after it was read the same way three times, so a blurred picture says nothing.
              stranger = { text: code.text, times: stranger.text === code.text ? stranger.times + 1 : 1 };
              if (stranger.times >= 3) say(code.text);
            }
          }
        }
      } catch {
        wait = 1500; // the reader could not be fetched: it is asked for again
      }
      if (!over) timers.next = window.setTimeout(look, wait);
    };
    void look();
    return () => {
      over = true;
      Object.values(timers).forEach((timer) => window.clearTimeout(timer));
    };
  }, [state]);

  useEffect(() => {
    closeButton.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") live.current.onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const switchLight = async () => {
    try {
      await track.current?.applyConstraints({ advanced: [{ torch: !light } as MediaTrackConstraintSet] });
      setLight(!light);
    } catch {
      setLight(null);
    }
  };

  const round = "flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md transition-colors active:bg-black/70";
  const problem = state === "refused"
    ? [t("الكاميرا غير مسموحة لهذا الموقع", "The camera isn't allowed for this site"), t("اسمح باستخدامها من إعدادات المتصفح، أو التقط صورة للباركود.", "Allow it in the browser's settings, or take a photo of the barcode.")]
    : state === "none"
      ? [t("لا توجد كاميرا على هذا الجهاز", "This device has no camera"), t("التقط صورة للباركود، أو اكتب رقمه في خانة البحث.", "Take a photo of the barcode, or type it in the search box.")]
      : state === "failed"
        ? [t("تعذّر فتح الكاميرا", "The camera didn't open"), t("أغلق أي تطبيق آخر يستخدمها ثم حاول، أو التقط صورة للباركود.", "Close any other app that is using it and try again, or take a photo of the barcode.")]
        : null;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title} dir={ar ? "rtl" : "ltr"} className={`fixed inset-0 z-[90] overflow-hidden bg-[#111] text-white transition-opacity duration-150 ${leaving ? "pointer-events-none opacity-0" : ""}`} data-testid="barcode-camera" data-state={state}>
      <video ref={video} playsInline muted autoPlay className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${state === "on" ? "opacity-100" : "opacity-0"}`} />
      <div className="absolute inset-0 flex flex-col pb-[calc(1rem+env(safe-area-inset-bottom))] pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <div className="relative z-10 flex items-center justify-between gap-3 px-4">
          <button ref={closeButton} type="button" onClick={onClose} className={round} aria-label={t("إغلاق الكاميرا", "Close the camera")} data-testid="button-camera-close"><X className="h-6 w-6" /></button>
          {light !== null && state === "on" && (
            <button type="button" onClick={() => void switchLight()} aria-pressed={light} className={`${round} ${light ? "!bg-white !text-black" : ""}`} aria-label={light ? t("إطفاء الإضاءة", "Light off") : t("تشغيل الإضاءة", "Light on")} data-testid="button-camera-light">
              {light ? <Flashlight className="h-5 w-5" /> : <FlashlightOff className="h-5 w-5" />}
            </button>
          )}
        </div>

        <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center px-8">
          {problem ? (
            <div className="max-w-xs text-center" role="alert" data-testid="camera-problem">
              <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-white/10"><CameraOff className="h-7 w-7" /></span>
              <p className="mt-5 text-lg font-bold leading-snug">{problem[0]}</p>
              <p className="mt-2 text-[15px] leading-relaxed text-white/75">{problem[1]}</p>
              <button type="button" onClick={onPhoto} className="mt-6 h-12 rounded-full bg-white px-7 text-[15px] font-bold text-black" data-testid="button-camera-photo">{t("التقاط صورة", "Take a photo")}</button>
            </div>
          ) : (
            <>
              <div ref={frame} className="relative aspect-[1.65/1] w-full max-w-[21rem]" data-testid="camera-frame">
                {/* Dim all around, and behind the bars too: on a white tag they would be lost */}
                <span className="scan-dim" />
                <span className={`absolute -inset-[60vmax] bg-black transition-opacity duration-200 ${caught ? "opacity-40" : "opacity-0"}`} />
                <div className="scan-code absolute inset-0" dir="ltr" style={{ transform: caught?.over }} data-scan={caught ? "caught" : state !== "on" ? "starting" : unknown ? "unknown" : "looking"} data-code={caught?.code} data-testid="camera-bars" aria-hidden="true">
                  <span className="scan-label" />
                  {BARS.map(([at, wide], i) => {
                    const place = { left: `${(at / 95) * 100}%`, width: `${(wide / 95) * 100}%`, "--at": (at / 95).toFixed(3), "--sway": Math.sin((at / 95) * 2 * Math.PI).toFixed(3), "--off": Math.abs(at / 47.5 - 1).toFixed(3) } as CSSProperties;
                    return i < 2 || i > BARS.length - 3 ? <span key={at} className="scan-bar whole" style={place} /> : <Fragment key={at}><span className="scan-bar" style={place} /><span className="scan-bar low" style={place} /></Fragment>;
                  })}
                  <span className="scan-beam" />
                  <span className="scan-check"><Check className="h-9 w-9" strokeWidth={3.5} style={{ transform: `rotate(${-(caught?.turn ?? 0)}rad)` }} /></span>
                </div>
              </div>
              <p className={`relative mt-9 flex min-h-[2.75rem] items-start justify-center text-center text-[17px] font-bold transition-opacity duration-150 ${caught ? "opacity-0" : ""}`} aria-live="polite">
                {unknown ? <span className="rounded-2xl bg-[#d92d20] px-4 py-2 text-[15px] leading-snug" data-testid="camera-told">{t("لا يوجد منتج بهذا الباركود:", "No product has this barcode:")} <bdi>{unknown}</bdi></span> : title}
              </p>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Opens the camera, or asks the phone for a photo where the page may not show one. */
export function ScanButton({ ar, title, onCode, className, testId }: Pick<CameraProps, "ar" | "title" | "onCode"> & { className: string; testId: string }) {
  const t = (arabic: string, english: string) => (ar ? arabic : english);
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const photo = useRef<HTMLInputElement>(null);
  const latest = useRef(onCode);
  latest.current = onCode;

  const press = () => {
    readyBeep();
    if (cameraInPage()) return setOpen(true);
    barcodeReader().catch(() => {}); // comes while she takes the photo
    photo.current?.click();
  };
  const took = async (file: File | undefined) => {
    if (!file) return;
    setOpen(false);
    setReading(true);
    try {
      const code = await readPhoto(file);
      if (!code) return void toast({ title: t("تعذّرت قراءة الباركود", "The barcode couldn't be read"), description: t("قرّب الهاتف من الباركود والتقط صورة واضحة له وحده.", "Hold the phone close to the barcode, on its own and in focus."), variant: "destructive", duration: 4000 });
      let act = latest.current(code);
      for (let i = 0; act === "wait" && i < 40; i++) {
        await new Promise((done) => setTimeout(done, 250));
        act = latest.current(code);
      }
      if (typeof act !== "function") return void toast({ title: t("لم يُعثر على المنتج", "Product not found"), description: t(`لا يوجد منتج بهذا الباركود: ${code}`, `No product has this barcode: ${code}`), variant: "destructive", duration: 4000 });
      beep();
      act();
    } catch {
      toast({ title: t("تعذّرت قراءة الباركود", "The barcode couldn't be read"), description: t("تأكد من الاتصال بالإنترنت وحاول مرة أخرى.", "Check the connection and try again."), variant: "destructive", duration: 4000 });
    } finally {
      setReading(false);
    }
  };

  return (
    <>
      <button type="button" onClick={press} disabled={reading} className={className} aria-label={t("امسح الباركود بالكاميرا", "Scan the barcode with the camera")} data-testid={testId}>
        {reading ? <Loader2 className="h-6 w-6 shrink-0 animate-spin" /> : <ScanBarcode className="h-6 w-6 shrink-0" />}
      </button>
      <input
        ref={photo}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // the same photo can be taken again
          void took(file);
        }}
        data-testid={`${testId}-photo`}
      />
      {open && <BarcodeCamera ar={ar} title={title} onCode={onCode} onPhoto={() => photo.current?.click()} onClose={() => setOpen(false)} />}
    </>
  );
}
