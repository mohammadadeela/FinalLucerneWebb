import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CameraOff, Check, Flashlight, FlashlightOff, Loader2, ScanBarcode, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { barcodeReader, cameraInPage, readPhoto, readPicture } from "@/lib/barcodeReader";

/* Selling from a phone: its camera is the scanner.

   `ScanButton` opens the camera. It looks for a barcode by itself, takes the first one the shop knows and
   closes. Where the page may not show a camera (no https) the phone's own camera takes a photo of the tag,
   and the code is read from it. `NewCodeButton` is the same for a barcode the shop doesn't have yet. */

/** What a code is good for: the thing to do once the camera has closed, false when nothing has that code,
    "wait" while the till can't tell yet. */
type OnCode = (code: string) => (() => void) | false | "wait";
type CameraProps = {
  ar: boolean;
  /** Said while it looks. */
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

/** The frame's four corners. */
const CORNERS = [
  "left-0 top-0 rounded-tl-[1.25rem] border-l-4 border-t-4",
  "right-0 top-0 rounded-tr-[1.25rem] border-r-4 border-t-4",
  "bottom-0 left-0 rounded-bl-[1.25rem] border-b-4 border-l-4",
  "bottom-0 right-0 rounded-br-[1.25rem] border-b-4 border-r-4",
];
/** From the catch until the camera makes way for what it found, and until it is gone. */
const SHOWN_MS = 380, GONE_MS = 530;

function BarcodeCamera({ ar, title, onCode, onPhoto, onClose }: CameraProps) {
  const t = (arabic: string, english: string) => (ar ? arabic : english);
  const video = useRef<HTMLVideoElement>(null), frame = useRef<HTMLDivElement>(null), closeButton = useRef<HTMLButtonElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const [state, setState] = useState<"starting" | "on" | "refused" | "none" | "failed">("starting");
  const [light, setLight] = useState<boolean | null>(null); // null: this camera has none
  const [unknown, setUnknown] = useState("");
  /** The code it has. */
  const [caught, setCaught] = useState("");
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
    let over = false, stranger = { text: "", times: 0 };
    const timers: Record<string, number> = {};
    const picture = document.createElement("canvas"), draw = picture.getContext("2d", { willReadFrequently: true })!;
    const say = (code: string) => {
      window.clearTimeout(timers.quiet);
      setUnknown(code);
      timers.quiet = window.setTimeout(() => setUnknown(""), 1800);
    };
    /** Copies what is in the frame and close around it. False while there is no picture yet. */
    const take = () => {
      const from = video.current, home = frame.current?.getBoundingClientRect();
      if (!from?.videoWidth || !home) return false;
      const v = from.getBoundingClientRect(), scale = Math.max(v.width / from.videoWidth, v.height / from.videoHeight);
      const zero = { x: v.left + (v.width - from.videoWidth * scale) / 2, y: v.top + (v.height - from.videoHeight * scale) / 2 };
      const left = Math.max(0, (home.left - home.width * 0.1 - zero.x) / scale), top = Math.max(0, (home.top - home.height * 0.3 - zero.y) / scale);
      const w = Math.min(from.videoWidth - left, (home.width * 1.2) / scale), h = Math.min(from.videoHeight - top, (home.height * 1.6) / scale);
      if (w < 40 || h < 20) return false;
      picture.width = Math.min(1280, Math.round(w));
      picture.height = Math.round((h * picture.width) / w);
      draw.drawImage(from, left, top, w, h, 0, 0, picture.width, picture.height);
      return true;
    };
    /** It is there: the picture stops, the frame turns green, and the camera makes way for what it is. */
    const hold = (code: string, act: () => void) => {
      over = true;
      video.current?.pause();
      beep();
      setUnknown("");
      setCaught(code);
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
        if (!document.hidden && take()) {
          const code = await readPicture(picture);
          if (over) return;
          if (code) {
            const act = live.current.onCode(code);
            if (typeof act === "function") return hold(code, act);
            if (act === false) {
              // Said after it was read the same way three times, so a blurred picture says nothing.
              stranger = { text: code, times: stranger.text === code ? stranger.times + 1 : 1 };
              if (stranger.times >= 3) say(code);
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
    // A window under it (a product's) keeps the cursor to itself: it would put it back in its last field, and the phone's
    // keyboard would come up over the picture.
    if (document.querySelector("[data-window]")) (document.activeElement as HTMLElement | null)?.blur();
    else closeButton.current?.focus({ preventScroll: true });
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
      ? [t("لا توجد كاميرا على هذا الجهاز", "This device has no camera"), t("التقط صورة للباركود، أو اكتب رقمه.", "Take a photo of the barcode, or type its number.")]
      : state === "failed"
        ? [t("تعذّر فتح الكاميرا", "The camera didn't open"), t("أغلق أي تطبيق آخر يستخدمها ثم حاول، أو التقط صورة للباركود.", "Close any other app that is using it and try again, or take a photo of the barcode.")]
        : null;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title} dir={ar ? "rtl" : "ltr"} onMouseDown={(e) => e.preventDefault()} className={`fixed inset-0 z-[110] overflow-hidden bg-[#111] text-white transition-opacity duration-150 ${leaving ? "pointer-events-none opacity-0" : "pointer-events-auto"}`} data-testid="barcode-camera" data-state={state}>
      <video ref={video} playsInline muted autoPlay className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${state === "on" ? "opacity-100" : "opacity-0"}`} />
      <div className="absolute inset-0 flex flex-col pb-[calc(1rem+env(safe-area-inset-bottom))] pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <div className="relative z-10 flex items-center gap-3 px-4">
          <button ref={closeButton} type="button" onClick={onClose} className={round} aria-label={t("إغلاق الكاميرا", "Close the camera")} data-testid="button-camera-close"><X className="h-6 w-6" /></button>
          {/* What it is doing is said up here, off the tag */}
          <span className="flex min-w-0 flex-1 justify-center">
            {!problem && <span className={`rounded-3xl bg-black/45 px-5 py-2.5 text-center text-[15px] font-bold leading-snug backdrop-blur-md ${caught ? "invisible" : ""}`} data-testid="camera-title">{title}</span>}
          </span>
          {light !== null && state === "on" ? (
            <button type="button" onClick={() => void switchLight()} aria-pressed={light} className={`${round} ${light ? "!bg-white !text-black" : ""}`} aria-label={light ? t("إطفاء الإضاءة", "Light off") : t("تشغيل الإضاءة", "Light on")} data-testid="button-camera-light">
              {light ? <Flashlight className="h-5 w-5" /> : <FlashlightOff className="h-5 w-5" />}
            </button>
          ) : (
            <span className="w-12 shrink-0" />
          )}
        </div>

        <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center px-5">
          {problem ? (
            <div className="max-w-xs text-center" role="alert" data-testid="camera-problem">
              <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-white/10"><CameraOff className="h-7 w-7" /></span>
              <p className="mt-5 text-lg font-bold leading-snug">{problem[0]}</p>
              <p className="mt-2 text-[15px] leading-relaxed text-white/75">{problem[1]}</p>
              <button type="button" onClick={onPhoto} className="mt-6 h-12 rounded-full bg-white px-7 text-[15px] font-bold text-black" data-testid="button-camera-photo">{t("التقاط صورة", "Take a photo")}</button>
            </div>
          ) : (
            <>
              {/* Nothing lies over the picture inside the frame but the thin line to put on the barcode */}
              <div ref={frame} className={`relative w-full max-w-[min(24rem,72vh)] rounded-[1.25rem] shadow-[0_0_0_100vmax_rgba(0,0,0,.42)] transition-colors duration-100 ${caught ? "text-green-500" : unknown ? "text-red-500" : "text-white"}`} data-scan={caught ? "caught" : state !== "on" ? "starting" : unknown ? "unknown" : "looking"} data-code={caught || undefined} data-testid="camera-frame">
                <span className="block pb-[66%]" />
                {!caught && CORNERS.map((corner) => <span key={corner} className={`absolute h-9 w-9 border-current drop-shadow-[0_0_1.5px_rgba(0,0,0,.6)] ${corner}`} />)}
                {state === "on" && !caught && <span className="absolute inset-x-[7%] top-1/2 -mt-px h-0.5 rounded-full bg-red-500" />}
                {caught && (
                  <>
                    <span className="absolute inset-0 rounded-[1.25rem] border-4 border-current" />
                    <span className="absolute -bottom-6 left-1/2 -ml-6 flex h-12 w-12 items-center justify-center rounded-full bg-green-500 text-white"><Check className="h-7 w-7" strokeWidth={3.5} /></span>
                  </>
                )}
              </div>
              <p className="relative mt-6 flex min-h-[2.75rem] items-start justify-center text-center" role="status">
                {unknown && <span className="rounded-2xl bg-[#d92d20] px-4 py-2 text-[15px] font-bold leading-snug" data-testid="camera-told">{t("لا يوجد منتج بهذا الباركود:", "No product has this barcode:")} <bdi>{unknown}</bdi></span>}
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
export function ScanButton({ ar, title, onCode, className, testId, children }: Pick<CameraProps, "ar" | "title" | "onCode"> & { className: string; testId: string; children?: ReactNode }) {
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
        {reading ? <Loader2 className="h-6 w-6 shrink-0 animate-spin" /> : children ?? <ScanBarcode className="h-6 w-6 shrink-0" />}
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

/** For a product's own barcode, before the shop has it: there is nothing to check it against, so it is taken once two
    pictures in a row read the same. */
export function NewCodeButton({ ar, onCode, className, testId, children }: { ar: boolean; onCode: (code: string) => void; className: string; testId: string; children: ReactNode }) {
  const last = useRef("");
  return (
    <ScanButton
      ar={ar}
      title={ar ? "جارٍ البحث عن الباركود" : "Looking for the barcode"}
      onCode={(code) => {
        const sure = last.current === code;
        last.current = sure ? "" : code;
        return sure ? () => onCode(code) : "wait";
      }}
      className={className}
      testId={testId}
    >
      {children}
    </ScanButton>
  );
}
