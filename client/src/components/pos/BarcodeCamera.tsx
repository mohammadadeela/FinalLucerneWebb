import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CameraOff, Flashlight, FlashlightOff, Loader2, ScanBarcode, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { barcodeReader, cameraInPage, readPhoto, readPicture } from "@/lib/barcodeReader";

/* Selling from a phone: its camera is the scanner.

   `ScanButton` opens the camera over the till. Where the page may not show a camera (no https yet) the
   phone's own camera takes a photo of the tag, and the code is read from it. `onCode` answers whether
   the code is one the shop knows. */

type Told = { text: string; good: boolean };
type CameraProps = {
  ar: boolean;
  title: string;
  /** Takes a code. False when nothing has it, "wait" while the till can't tell yet. */
  onCode: (code: string) => boolean | "wait";
  /** Something is open over the camera (the piece's sizes): it waits. */
  paused?: boolean;
  /** Under the picture: the running invoice. */
  footer?: ReactNode;
  /** Under the windows it opens, or over the window it was opened from. */
  under?: boolean;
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

/** A code that stays in sight is taken once; it has to leave the picture this long to be taken again. */
const AWAY_MS = 1300;

function BarcodeCamera({ ar, title, onCode, paused = false, footer, under = false, onPhoto, onClose }: CameraProps) {
  const t = (arabic: string, english: string) => (ar ? arabic : english);
  const video = useRef<HTMLVideoElement>(null), frame = useRef<HTMLDivElement>(null), closeButton = useRef<HTMLButtonElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const [state, setState] = useState<"starting" | "on" | "refused" | "none" | "failed">("starting");
  const [light, setLight] = useState<boolean | null>(null); // null: this camera has none
  const [told, setTold] = useState<Told | null>(null);
  const live = useRef({ paused, onCode, onClose });
  live.current = { paused, onCode, onClose };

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

  // Looking for a code in the frame, one picture after the other.
  useEffect(() => {
    if (state !== "on") return;
    let over = false, timer: number | undefined, quiet: number | undefined;
    let last = { text: "", seen: 0 }, unknown = { text: "", times: 0 };
    const picture = document.createElement("canvas"), draw = picture.getContext("2d", { willReadFrequently: true })!;
    const tell = (next: Told) => {
      window.clearTimeout(quiet);
      setTold(next);
      quiet = window.setTimeout(() => setTold(null), 2600);
    };
    /** What is inside the frame on the screen, and a little around it. False while there is no picture yet. */
    const take = () => {
      const from = video.current, mark = frame.current;
      if (!from?.videoWidth || !mark) return false;
      const v = from.getBoundingClientRect(), f = mark.getBoundingClientRect(), scale = Math.max(v.width / from.videoWidth, v.height / from.videoHeight);
      const left = Math.max(0, (from.videoWidth - v.width / scale) / 2 + (f.left - v.left - f.width * 0.08) / scale);
      const top = Math.max(0, (from.videoHeight - v.height / scale) / 2 + (f.top - v.top - f.height * 0.3) / scale);
      const w = Math.min(from.videoWidth - left, (f.width * 1.16) / scale), h = Math.min(from.videoHeight - top, (f.height * 1.6) / scale);
      if (w < 40 || h < 20) return false;
      picture.width = Math.min(1280, Math.round(w));
      picture.height = Math.round((h * picture.width) / w);
      draw.drawImage(from, left, top, w, h, 0, 0, picture.width, picture.height);
      return true;
    };
    const look = async () => {
      if (over) return;
      let wait = 60;
      try {
        if (live.current.paused) last.seen = performance.now(); // whatever is in front when it goes on was just taken
        else if (!document.hidden && take()) {
          const code = await readPicture(picture), now = performance.now();
          if (over) return;
          if (code && !live.current.paused) {
            const known = code === last.text && now - last.seen < AWAY_MS ? "again" : live.current.onCode(code);
            if (known === "again") last.seen = now;
            else if (known === true) {
              beep();
              last = { text: code, seen: now };
              unknown = { text: "", times: 0 };
              window.clearTimeout(quiet);
              setTold(null);
            } else if (known === false) {
              // Said after it was read the same way three times, so a blurred picture says nothing.
              unknown = unknown.text === code ? { text: code, times: unknown.times + 1 } : { text: code, times: 1 };
              if (unknown.times >= 3) {
                last = { text: code, seen: now };
                tell({ text: t(`لا يوجد منتج بهذا الباركود: ${code}`, `No product has this barcode: ${code}`), good: false });
              }
            }
          }
        }
      } catch {
        // The reader could not be fetched: said once, and tried again.
        wait = 1500;
        if (!over) tell({ text: t("لا يوجد اتصال. ستُعاد المحاولة خلال لحظات.", "No connection. Trying again in a moment."), good: false });
      }
      if (!over) timer = window.setTimeout(look, wait);
    };
    void look();
    return () => {
      over = true;
      window.clearTimeout(timer);
      window.clearTimeout(quiet);
    };
  }, [state, ar]);

  useEffect(() => {
    closeButton.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !live.current.paused) live.current.onClose();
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
    <div role="dialog" aria-modal="true" aria-label={title} dir={ar ? "rtl" : "ltr"} className={`fixed inset-0 overflow-hidden bg-[#111] text-white ${under ? "z-[45]" : "z-[90]"}`} data-testid="barcode-camera" data-state={state}>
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

        <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center px-6">
          {problem ? (
            <div className="max-w-xs text-center" role="alert" data-testid="camera-problem">
              <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-white/10"><CameraOff className="h-7 w-7" /></span>
              <p className="mt-5 text-lg font-bold leading-snug">{problem[0]}</p>
              <p className="mt-2 text-[15px] leading-relaxed text-white/75">{problem[1]}</p>
              <button type="button" onClick={onPhoto} className="mt-6 h-12 rounded-full bg-white px-7 text-[15px] font-bold text-black" data-testid="button-camera-photo">{t("التقاط صورة", "Take a photo")}</button>
            </div>
          ) : (
            <>
              <p className="relative z-10 mb-5 text-center text-[17px] font-bold drop-shadow-[0_1px_3px_rgba(0,0,0,.7)]">{title}</p>
              <div ref={frame} className="relative aspect-[1.9/1] w-full max-w-[24rem] rounded-[1.75rem] shadow-[0_0_0_200vmax_rgba(0,0,0,.52)]" data-testid="camera-frame">
                <span className={`absolute inset-0 rounded-[1.75rem] border-[3px] transition-colors duration-200 ${paused ? "border-green-400" : "border-white"}`} />
                {state === "on" && !paused && <span className="scan-line absolute inset-x-6 top-1/2 h-[2px] rounded-full bg-red-500 shadow-[0_0_12px_2px_rgba(239,68,68,.65)] motion-reduce:!animate-none" />}
                {state === "starting" && <span className="absolute inset-0 flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin" /></span>}
              </div>
              <div className="relative z-10 mt-5 flex h-11 items-start justify-center" aria-live="polite">
                {told && <span className="rounded-full bg-red-600 px-4 py-2 text-center text-sm font-semibold" data-testid="camera-told"><bdi>{told.text}</bdi></span>}
              </div>
            </>
          )}
        </div>

        {footer && <div className="relative z-10 px-4">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

type ScanButtonProps = Pick<CameraProps, "ar" | "title" | "onCode" | "paused" | "footer" | "under"> & {
  /** The camera stays open for the next piece until she closes it (a sale); otherwise the first code closes it. */
  keepOpen?: boolean;
  /** Its own word when it is more than an icon. */
  label?: string;
  className: string;
  testId: string;
  /** Told whenever the camera opens or closes. */
  onOpenChange?: (open: boolean) => void;
  /** Set to close it from outside (the footer's own button). */
  closeRef?: React.MutableRefObject<() => void>;
};

/** Opens the camera, or asks the phone for a photo where the page may not show one. */
export function ScanButton({ ar, title, onCode, paused, footer, under, keepOpen = false, label, className, testId, onOpenChange, closeRef }: ScanButtonProps) {
  const t = (arabic: string, english: string) => (ar ? arabic : english);
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const photo = useRef<HTMLInputElement>(null);
  const change = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };
  if (closeRef) closeRef.current = () => change(false);

  const press = () => {
    readyBeep();
    if (cameraInPage()) return change(true);
    barcodeReader().catch(() => {}); // comes while she takes the photo
    photo.current?.click();
  };
  const took = async (file: File | undefined) => {
    if (!file) return;
    change(false);
    setReading(true);
    try {
      const code = await readPhoto(file);
      if (!code) toast({ title: t("تعذّرت قراءة الباركود", "The barcode couldn't be read"), description: t("قرّب الهاتف من الباركود والتقط صورة واضحة له وحده.", "Hold the phone close to the barcode, on its own and in focus."), variant: "destructive", duration: 4000 });
      else if (onCode(code) === true) beep();
      else toast({ title: t("لم يُعثر على المنتج", "Product not found"), description: t(`لا يوجد منتج بهذا الباركود: ${code}`, `No product has this barcode: ${code}`), variant: "destructive", duration: 4000 });
    } catch {
      toast({ title: t("تعذّرت قراءة الباركود", "The barcode couldn't be read"), description: t("تأكد من الاتصال بالإنترنت وحاول مرة أخرى.", "Check the connection and try again."), variant: "destructive", duration: 4000 });
    } finally {
      setReading(false);
    }
  };

  return (
    <>
      <button type="button" onClick={press} disabled={reading} className={className} aria-label={label ? undefined : t("امسح الباركود بالكاميرا", "Scan the barcode with the camera")} data-testid={testId}>
        {reading ? <Loader2 className="h-6 w-6 shrink-0 animate-spin" /> : <ScanBarcode className="h-6 w-6 shrink-0" />}
        {label}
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
      {open && (
        <BarcodeCamera
          ar={ar}
          title={title}
          onCode={(code) => {
            const known = onCode(code);
            if (known === true && !keepOpen) change(false);
            return known;
          }}
          paused={paused}
          footer={footer}
          under={under}
          onPhoto={() => photo.current?.click()}
          onClose={() => change(false)}
        />
      )}
    </>
  );
}
