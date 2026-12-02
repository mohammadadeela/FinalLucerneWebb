import { useEffect, useRef, type RefObject, type VideoHTMLAttributes } from "react";

type AutoplayVideoProps = VideoHTMLAttributes<HTMLVideoElement>;

/**
 * Keeps a silent, looping video playing — on the first visit too.
 *
 * A plain `autoPlay` attribute is not enough:
 *   - React does not reliably write `muted` into the page, and browsers only autoplay a
 *     video they can see is muted; so it is set on the element itself.
 *   - Our video addresses arrive after the first paint (they come from the API), and some
 *     phone browsers look at `autoPlay` only once.
 *   - A phone in power-saving mode refuses to start a video until the first touch.
 *   - A slow connection can make the first attempt fail, which leaves a "broken video"
 *     picture for good unless the video is asked for again.
 *
 * So the video is started again at every chance: when it has data, when it comes into
 * view, when the tab comes back, at the shopper's first touch, after a failed load (a few
 * times, with a growing wait), and whenever it stops although it should be playing.
 */
export function useAutoplay(ref: RefObject<HTMLVideoElement>, src: string | undefined | null) {
  useEffect(() => {
    const vid = ref.current;
    if (!vid || !src) return;

    let stopped = false;
    let inView = true;
    let failures = 0;
    let lastResume = 0;
    const timers: number[] = [];
    const later = (fn: () => void, ms: number) => { timers.push(window.setTimeout(() => { if (!stopped) fn(); }, ms)); };

    vid.muted = true;
    vid.defaultMuted = true;
    vid.loop = true;
    vid.playsInline = true;
    vid.setAttribute("muted", "");
    vid.setAttribute("playsinline", "");
    vid.setAttribute("webkit-playsinline", "");

    const tryPlay = () => {
      if (stopped || !vid.isConnected) return;
      if (!vid.paused && !vid.ended) return;
      try {
        const attempt = vid.play();
        if (attempt && typeof attempt.catch === "function") attempt.catch(() => {});
      } catch {
        /* the browser said no for now; the next chance will try again */
      }
    };

    const onError = () => {
      if (failures >= 6) return;
      failures++;
      later(() => { vid.load(); tryPlay(); }, 700 * failures);
    };
    const onEnded = () => { try { vid.currentTime = 0; } catch { /* not seekable yet */ } tryPlay(); };
    // Stopped by the browser (tab was hidden, power saving, memory): start again when it may.
    const onPause = () => {
      if (!inView || document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastResume < 1500) return;
      lastResume = now;
      later(tryPlay, 350);
    };
    const onVisible = () => { if (document.visibilityState === "visible") tryPlay(); };
    const onGesture = () => tryPlay();

    vid.addEventListener("loadeddata", tryPlay);
    vid.addEventListener("canplay", tryPlay);
    vid.addEventListener("error", onError);
    vid.addEventListener("ended", onEnded);
    vid.addEventListener("pause", onPause);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onVisible);
    window.addEventListener("focus", onVisible);
    const gestures = ["touchstart", "pointerdown", "scroll", "keydown"] as const;
    gestures.forEach((type) => window.addEventListener(type, onGesture, { passive: true }));

    let observer: IntersectionObserver | undefined;
    if ("IntersectionObserver" in window) {
      observer = new IntersectionObserver(
        (entries) => {
          inView = entries.some((entry) => entry.isIntersecting);
          if (inView) tryPlay();
        },
        { threshold: 0.01 },
      );
      observer.observe(vid);
    }

    tryPlay();
    later(tryPlay, 600);
    later(tryPlay, 2500);

    return () => {
      stopped = true;
      timers.forEach((timer) => window.clearTimeout(timer));
      observer?.disconnect();
      vid.removeEventListener("loadeddata", tryPlay);
      vid.removeEventListener("canplay", tryPlay);
      vid.removeEventListener("error", onError);
      vid.removeEventListener("ended", onEnded);
      vid.removeEventListener("pause", onPause);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onVisible);
      window.removeEventListener("focus", onVisible);
      gestures.forEach((type) => window.removeEventListener(type, onGesture));
    };
  }, [ref, src]);
}

/** A <video> that always plays: silent, looping, inline, started again whenever it stops. */
export function AutoplayVideo({ src, ...props }: AutoplayVideoProps) {
  const ref = useRef<HTMLVideoElement>(null);
  useAutoplay(ref, src);

  return (
    <video
      ref={ref}
      key={src}
      src={src}
      autoPlay
      loop
      playsInline
      preload="auto"
      {...props}
      // Always silent, whatever the caller passes.
      muted
      onVolumeChange={(event) => {
        if (!event.currentTarget.muted) event.currentTarget.muted = true;
        props.onVolumeChange?.(event);
      }}
    />
  );
}
