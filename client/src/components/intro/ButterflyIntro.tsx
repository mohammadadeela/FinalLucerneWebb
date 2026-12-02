import { useLayoutEffect, useRef, useState } from "react";
import { BrandButterfly, ButterflyLine, WING_FILLS } from "@/components/ui/BrandButterfly";
import { useSiteSettings, getSetting } from "@/hooks/use-site-settings";
import { PEN_MAIN, PEN_EYE, PEN_MARKS } from "./butterflyPen";

/* The opening of the shop: the logo's butterfly draws itself in one line in the middle of the
   screen, opens its wings, flies up and lands on its own place in the header, where the real
   logo takes over.

   Shown once per visit (a new tab or a new visit, not every page or refresh), never in the admin
   area, never for people who asked their device for less motion, and it can be switched off from
   the admin (Site content → quick settings). Adding ?intro=1 to any shop link plays it again.

   Everything that moves is a browser animation (not a script moving things frame by frame), so
   it stays smooth while the shop loads behind it. */

const SEEN_KEY = "lucerne_intro_seen";
const BOX_W = 393;
const BOX_H = 297;
/** The body line of the butterfly: the wings turn about this vertical (in the logo's own units). */
const HINGE_X = 100;
/** Where the wings meet; the colours spread out from here. */
const WING_ROOT = { x: 203, y: 209 };

/* The timeline, in milliseconds from the first frame (all multiples of 10). */
const T_DRAW = 140; //   the pen starts
const D_DRAW = 920; //   …and takes this long to draw the whole butterfly
const T_RIG = T_DRAW + D_DRAW + 110; // the finished drawing becomes a butterfly with wings that move
const T_WAKE = T_RIG + 40; //         first, slow opening of the wings
const D_OPEN = 340;
const D_WAKE = 720; //                 opening, then a few quicker beats while it lifts
const T_FLY = T_WAKE + D_WAKE; //     take-off
const D_FLY = 1320; //                 the flight to the header
const D_SETTLE = 380; //               folding the wings on the logo's place
const HOVER_HZ = 5.4;
const SIM_STEP = 5;
const FRAME_STEP = 10;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (e0: number, e1: number, v: number) => {
  const t = clamp01((v - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

/** CSS cubic-bezier() as a function, so script-made keyframes can use the same curves. */
function bezierEase(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = ((ax * t + bx) * t + cx) * t - x;
      if (Math.abs(err) < 1e-5) break;
      const slope = (3 * ax * t + 2 * bx) * t + cx;
      if (Math.abs(slope) < 1e-6) break;
      t -= err / slope;
    }
    t = clamp01(t);
    return ((ay * t + by) * t + cy) * t;
  };
}

const PEN_CURVE: [number, number, number, number] = [0.45, 0.05, 0.3, 1];
const penEase = bezierEase(...PEN_CURVE);
const flightEase = bezierEase(0.48, 0, 0.4, 1);

/** When (ms) the pen has drawn this share of the line. */
function penTime(share: number) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (penEase(mid) < share) lo = mid;
    else hi = mid;
  }
  return T_DRAW + D_DRAW * hi;
}

/* The wing beat, worked out once: for every moment from the first opening to the landing, how far
   the wings are open (degrees away from the flat logo) and how much the body rises and falls
   (as a share of the butterfly's height). Before take-off it does not depend on the flight, and
   from take-off on it only depends on the time since take-off, so the flight can start late
   (a page whose header appears late) without a jump. */
function simulateWings() {
  const open: number[] = [];
  const bob: number[] = [];
  let phase = 0;
  let phaseAtTakeOff = 0;
  const end = T_FLY + D_FLY + D_SETTLE;
  for (let t = T_WAKE; t <= end; t += SIM_STEP) {
    const x = t - T_WAKE;
    if (t === T_FLY) phaseAtTakeOff = phase;
    if (x < D_OPEN) {
      open.push(56 * Math.pow(Math.sin((Math.PI * x) / D_OPEN), 1.2));
      bob.push(0);
      continue;
    }
    const y = x - D_OPEN;
    const tau = clamp01((t - T_FLY) / D_FLY);
    const sig = clamp01((t - T_FLY - D_FLY) / D_SETTLE);
    let hz = lerp(3.6, HOVER_HZ, smooth(0, 320, y));
    hz = lerp(hz, 6.3, smooth(0, 0.25, tau));
    hz *= lerp(1, 0.6, smooth(0.72, 1, tau));
    hz *= lerp(1, 0.8, sig);
    phase += (2 * Math.PI * hz * SIM_STEP) / 1000;
    const beat = 0.5 - 0.5 * Math.cos(phase);
    const least = 12 * smooth(0, 260, y);
    const most = lerp(60, 72, smooth(0, 320, y));
    const fold = 1 - smooth(0.15, 1, sig);
    open.push((least + (most - least) * beat) * fold);
    const lift = -0.06 * smooth(0, 380, y) * (1 - smooth(0, 0.5, tau));
    const push = 0.5 - 0.5 * Math.cos(phase - 1.1);
    bob.push(lift - 0.03 * (push - 0.5) * smooth(0, 260, y) * fold);
  }
  return { open, bob, phaseAtTakeOff };
}

function shouldPlay(): boolean {
  try {
    if (typeof window === "undefined" || typeof Element.prototype.animate !== "function") return false;
    /* Not in the admin area, and not on the pages a customer lands on in the middle of paying. */
    if (/^\/(admin|checkout|order-confirmation|copy-code)(\/|$)/.test(window.location.pathname)) return false;
    if (new URLSearchParams(window.location.search).get("intro") === "1") return true;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
    return sessionStorage.getItem(SEEN_KEY) !== "1";
  } catch {
    return false;
  }
}

function isForced(): boolean {
  try {
    return new URLSearchParams(window.location.search).get("intro") === "1";
  } catch {
    return false;
  }
}

export function ButterflyIntro() {
  const { data: settings } = useSiteSettings();
  const [playing, setPlaying] = useState(shouldPlay);
  const enabled = getSetting(settings, "intro_animation_enabled") !== "false" || isForced();
  if (!playing || !enabled) return null;
  return <IntroStage onDone={() => setPlaying(false)} />;
}

const layer: React.CSSProperties = { position: "absolute", left: 0, top: 0, width: "100%", height: "100%", display: "block" };
const hinge = `${(HINGE_X / BOX_W) * 100}% 50%`;
/* The two halves overlap by a hair so no seam shows where the wings join the body. */
const bodyClip = `inset(0 ${(1 - (HINGE_X + 1.5) / BOX_W) * 100}% 0 0)`;
const wingClip = `inset(0 0 0 ${((HINGE_X - 1.5) / BOX_W) * 100}%)`;
const wingRoot = `${(WING_ROOT.x / BOX_W) * 100}% ${(WING_ROOT.y / BOX_H) * 100}%`;

function IntroStage({ onDone }: { onDone: () => void }) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const probeRef = useRef<HTMLDivElement | null>(null);
  const veilRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const shiftRef = useRef<HTMLDivElement | null>(null);
  const flyRef = useRef<HTMLDivElement | null>(null);
  const bobRef = useRef<HTMLDivElement | null>(null);
  const drawRef = useRef<HTMLDivElement | null>(null);
  const fillRefs = useRef<(SVGSVGElement | null)[]>([]);
  const penMainRef = useRef<SVGPathElement | null>(null);
  const penEyeRef = useRef<SVGPathElement | null>(null);
  const rigRef = useRef<HTMLDivElement | null>(null);
  const farRef = useRef<HTMLDivElement | null>(null);
  const nearRef = useRef<HTMLDivElement | null>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useLayoutEffect(() => {
    const root = rootRef.current;
    const probe = probeRef.current;
    const veil = veilRef.current;
    const shadow = shadowRef.current;
    const anchor = anchorRef.current;
    const shift = shiftRef.current;
    const fly = flyRef.current;
    const bob = bobRef.current;
    const draw = drawRef.current;
    const penMain = penMainRef.current;
    const penEye = penEyeRef.current;
    const rig = rigRef.current;
    const far = farRef.current;
    const near = nearRef.current;
    if (!root || !probe || !veil || !shadow || !anchor || !shift || !fly || !bob || !draw || !penMain || !penEye || !rig || !far || !near) {
      doneRef.current();
      return;
    }

    const html = document.documentElement;
    html.setAttribute("data-lb-intro", "on");
    try {
      sessionStorage.setItem(SEEN_KEY, "1");
    } catch {
      /* private mode: it will simply play again next time */
    }

    /* Everything is measured in the overlay's own pixels. On wide screens some pages scale the
       whole document (CSS zoom on <html>, switched on just after the first paint), so screen
       measurements are converted through a 100px ruler that lives inside the overlay, and the
       butterfly's starting point is a spot placed in percentages, measured again at take-off. */
    const unit = () => probe.getBoundingClientRect().width / 100 || 1;
    const screen = () => {
      const o = root.getBoundingClientRect();
      const k = unit();
      const a = anchor.getBoundingClientRect();
      return { vw: o.width / k, vh: o.height / k, centre: { x: (a.left - o.left) / k, y: (a.top - o.top) / k } };
    };
    const first = screen();
    const bigW = 2 * Math.round(Math.min(Math.max(first.vw * 0.46, 150), 320, first.vh * 0.5) / 2);
    const bigH = 2 * Math.ceil((bigW * BOX_H) / BOX_W / 2);
    const rtl = html.dir === "rtl";

    fly.style.width = `${bigW}px`;
    fly.style.height = `${bigH}px`;
    fly.style.left = `${-bigW / 2}px`;
    fly.style.top = `${-bigH / 2}px`;
    shadow.style.width = `${bigW * 0.52}px`;
    shadow.style.height = `${bigW * 0.075}px`;
    shadow.style.left = `${bigW * 0.04 - bigW * 0.26}px`;
    shadow.style.top = `${bigH * 0.64}px`;
    const persp = `perspective(${Math.round(bigW * 3.2)}px)`;

    /** Where the header's butterfly is right now, in overlay pixels (null while there is no header). */
    const measure = () => {
      const el = document.querySelector("[data-intro-logo] svg");
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return null;
      const o = root.getBoundingClientRect();
      const k = unit();
      return { x: (r.left + r.width / 2 - o.left) / k, y: (r.top + r.height / 2 - o.top) / k, w: r.width / k };
    };

    let t0 = 0;
    let raf = 0;
    let finished = false;
    let frozen = false; // development only: the timeline is being stepped by hand
    let veilUp = true;
    let landing: { x: number; y: number } | null = null;
    let hover: Animation[] = [];
    const timers: number[] = [];
    const tracked: { a: Animation; at: number }[] = [];
    const clock = () => {
      const c = document.timeline?.currentTime;
      return typeof c === "number" ? c : performance.now();
    };

    /** Start a browser animation at an exact moment of the timeline, however late this code runs. */
    const play = (el: Element, frames: Keyframe[], at: number, duration: number, options?: KeyframeAnimationOptions) => {
      const a = el.animate(frames, { duration, fill: "both", easing: "linear", ...options });
      try {
        a.startTime = t0 + at;
      } catch {
        /* keeps the moment it was created */
      }
      tracked.push({ a, at });
      return a;
    };

    const wings = simulateWings();
    const index = (t: number) => Math.round((t - T_WAKE) / SIM_STEP);
    const nearAt = (deg: number) => `${persp} rotateY(${(-deg).toFixed(2)}deg)`;
    /* The far wing only shows while the wings are apart; closed, it is the same shape as the near one. */
    const farAt = (deg: number): Keyframe => ({ transform: `${persp} rotateY(${(deg * 0.6).toFixed(2)}deg)`, opacity: (0.78 * smooth(0, 9, deg)).toFixed(3) });
    const bobAt = (share: number) => `translateY(${(share * bigH).toFixed(2)}px)`;
    const wingFrames = (from: number, to: number) => {
      const n: Keyframe[] = [];
      const f: Keyframe[] = [];
      const b: Keyframe[] = [];
      for (let t = from; t <= to; t += FRAME_STEP) {
        const i = Math.min(index(t), wings.open.length - 1);
        n.push({ transform: nearAt(wings.open[i]) });
        f.push(farAt(wings.open[i]));
        b.push({ transform: bobAt(wings.bob[i]) });
      }
      return { n, f, b };
    };

    const finish = (landed: boolean) => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(raf);
      timers.forEach((id) => window.clearTimeout(id));
      if (!landed) {
        html.removeAttribute("data-lb-intro");
        doneRef.current();
        return;
      }
      /* Landed: the real logo appears underneath, exactly where the flying one sits, and the
         flying one melts into it. Then the logo gives its small dip (see index.css). */
      html.setAttribute("data-lb-intro", "landed");
      window.setTimeout(() => {
        if (html.getAttribute("data-lb-intro") === "landed") html.removeAttribute("data-lb-intro");
      }, 900);
      const out = root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: "ease-out", fill: "forwards" });
      out.onfinish = () => doneRef.current();
      window.setTimeout(() => doneRef.current(), 400);
    };

    /** Fade the whole thing away early (a tap during the opening, or a page without a header). */
    const leave = (ms: number) => {
      if (finished || !veilUp) return;
      veilUp = false;
      html.removeAttribute("data-lb-intro");
      root.style.pointerEvents = "none";
      const a = root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: "ease-out", fill: "forwards" });
      a.onfinish = () => finish(false);
      timers.push(window.setTimeout(() => finish(false), ms + 200));
    };

    /** The flight: from the middle of the screen to the logo's place, worked out for this screen. */
    const launch = (to: { x: number; y: number; w: number }, takeOff: number) => {
      landing = { x: to.x, y: to.y };
      const { vw, vh, centre } = screen();
      const scaleEnd = to.w / bigW;
      const above = { x: to.x, y: to.y - 5 }; // it arrives a touch high, then sinks onto the spot
      const dx = centre.x - above.x;
      const aside = clamp01(Math.abs(dx) / (vw * 0.4)); // 0: logo straight above (phones) … 1: off to one side
      const side = Math.abs(dx) > vw * 0.12 ? Math.sign(dx) : rtl ? -1 : 1;
      const reach = Math.min(vw * lerp(0.62, 0.25, aside), 360);
      const p1 = { x: centre.x + side * reach, y: centre.y - vh * 0.04 };
      const p2 = { x: above.x + side * vw * lerp(-0.75, 0.04, aside), y: above.y + vh * lerp(0.36, 0.4, aside) };
      const curve = (u: number) => {
        const m = 1 - u;
        const a = m * m * m, b = 3 * m * m * u, c = 3 * m * u * u, d = u * u * u;
        return { x: a * centre.x + b * p1.x + c * p2.x + d * above.x, y: a * centre.y + b * p1.y + c * p2.y + d * above.y };
      };
      const flutter = Math.min(Math.max(vw * 0.02, 8), 16);
      const total = D_FLY + D_SETTLE;
      const pts: { x: number; y: number; u: number }[] = [];
      for (let t = 0; t <= total; t += FRAME_STEP) {
        const u = flightEase(clamp01(t / D_FLY));
        const p = curve(u);
        const amp = flutter * Math.pow(Math.sin(Math.PI * u), 1.3);
        const ph = u * Math.PI * 2 * 2.4 + 0.5;
        const sink = 5 * (1 - Math.pow(1 - clamp01((t - D_FLY) / D_SETTLE), 3));
        pts.push({ x: p.x + Math.sin(ph) * amp, y: p.y + Math.cos(ph) * amp * 0.4 + sink, u });
      }
      /* It leans gently into the direction it is travelling, like a real one, and straightens to land. */
      const drift = pts.map((_, i) => {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(pts.length - 1, i + 1)];
        return { vx: b.x - a.x, v: Math.hypot(b.x - a.x, b.y - a.y) };
      });
      const fastest = Math.max(1, ...drift.map((d) => d.v));
      const lean = pts.map((p, i) => 24 * Math.tanh((2.4 * drift[i].vx) / fastest) * smooth(0, 0.12, p.u) * (1 - smooth(0.78, 1, p.u)));
      const frames: Keyframe[] = pts.map((p, i) => {
        let r = 0, n = 0;
        for (let j = Math.max(0, i - 9); j <= Math.min(pts.length - 1, i + 9); j++) {
          r += lean[j];
          n++;
        }
        const size = Math.exp(Math.log(scaleEnd) * smooth(0.03, 0.97, p.u)) * (1 + 0.07 * Math.sin(Math.PI * clamp01(p.u / 0.3)));
        return { transform: `translate(${(p.x - centre.x).toFixed(2)}px, ${(p.y - centre.y).toFixed(2)}px) rotate(${(r / n).toFixed(2)}deg) scale(${size.toFixed(4)})` };
      });

      const flight = play(fly, frames, takeOff, total, { fill: "forwards" });
      const w = wingFrames(T_FLY, T_FLY + total);
      play(near, w.n, takeOff, total, { fill: "forwards" });
      play(far, w.f, takeOff, total, { fill: "forwards" });
      play(bob, w.b, takeOff, total, { fill: "forwards" });
      play(shadow, [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.45)" }], takeOff - 40, 420, { easing: "ease-in", fill: "forwards" });
      play(veil, [{ opacity: 1 }, { opacity: 0 }], takeOff + 40, 640, { easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" });
      flight.onfinish = () => {
        if (!frozen) finish(true);
      };
      const wait = (ms: number, fn: () => void) => timers.push(window.setTimeout(() => !frozen && fn(), Math.max(0, t0 + ms - clock())));
      wait(takeOff + 60, () => {
        veilUp = false;
        root.style.pointerEvents = "none";
        hover.forEach((a) => a.cancel());
        hover = [];
      });
      wait(takeOff + total + 400, () => finish(true));
    };

    const begin = () => {
      t0 = clock();
      /* Whatever happens (a browser that stalls the animations, a frozen tab), the shop is never
         left covered: after this long the opening simply goes away. */
      timers.push(window.setTimeout(() => !frozen && finish(false), T_FLY + D_FLY + D_SETTLE + 3200));

      /* 1. One line draws the butterfly; the colours spread into each part as the pen closes it. */
      const [x1, y1, x2, y2] = PEN_CURVE;
      play(penMain, [{ strokeDashoffset: 101.5 }, { strokeDashoffset: 0 }], T_DRAW, D_DRAW, { easing: `cubic-bezier(${x1},${y1},${x2},${y2})` });
      play(penEye, [{ strokeDashoffset: 105 }, { strokeDashoffset: 0 }], penTime(PEN_MARKS.head), 260, { easing: "ease-in-out" });
      const blooms: Record<string, number> = { lower: penTime(PEN_MARKS.lowerWing) - 60, leaf: penTime(PEN_MARKS.leaf) - 40, top: penTime(PEN_MARKS.topWing - 0.13) };
      WING_FILLS.forEach((wing, i) => {
        const el = fillRefs.current[i];
        const at = Math.min(blooms[wing.id] ?? T_DRAW, T_RIG - 430);
        if (el) play(el, [{ opacity: 0, transform: "scale(.84)" }, { opacity: 1, transform: "scale(1)" }], at, 420, { easing: "cubic-bezier(.2,.7,.2,1)" });
      });
      play(shadow, [{ opacity: 0 }, { opacity: 1 }], T_DRAW + 260, 700, { easing: "ease-out" });

      /* 2. The drawing becomes a butterfly: body, a near wing and a far wing that turn about the body. */
      play(draw, [{ opacity: 1 }, { opacity: 0 }], T_RIG, 1, { easing: "steps(1, end)" });
      play(rig, [{ opacity: 0 }, { opacity: 1 }], T_RIG, 1, { easing: "steps(1, end)" });
      const wake = wingFrames(T_WAKE, T_FLY);
      play(near, wake.n, T_WAKE, D_WAKE);
      play(far, wake.f, T_WAKE, D_WAKE);
      play(bob, wake.b, T_WAKE, D_WAKE);

      /* If the header is not there yet at take-off time it keeps beating in place, and leaves on a
         whole beat, so the flight always starts from the same pose. */
      const period = 1000 / HOVER_HZ;
      const hn: Keyframe[] = [];
      const hf: Keyframe[] = [];
      const hb: Keyframe[] = [];
      for (let j = 0; j <= 12; j++) {
        const ph = wings.phaseAtTakeOff + (2 * Math.PI * j) / 12;
        const deg = 12 + 60 * (0.5 - 0.5 * Math.cos(ph));
        hn.push({ transform: nearAt(deg) });
        hf.push(farAt(deg));
        hb.push({ transform: bobAt(-0.06 - 0.03 * (0.5 - 0.5 * Math.cos(ph - 1.1) - 0.5)) });
      }
      const loop: KeyframeAnimationOptions = { fill: "forwards", iterations: Infinity };
      hover = [play(near, hn, T_FLY, period, loop), play(far, hf, T_FLY, period, loop), play(bob, hb, T_FLY, period, loop)];

      /* 3. The flight is worked out from where the header's butterfly really is on this screen. */
      let sx = 0, sy = 0;
      const tick = () => {
        if (finished) return;
        raf = requestAnimationFrame(tick);
        if (frozen) return;
        const elapsed = clock() - t0;
        const target = measure();
        if (!landing) {
          if (target && elapsed >= T_FLY - 380) {
            const late = elapsed > T_FLY - 30;
            launch(target, late ? T_FLY + Math.ceil((elapsed - T_FLY + 50) / period) * period : T_FLY);
          } else if (!target && elapsed > T_FLY + 1600) {
            leave(420);
          }
        } else if (target) {
          /* The header moved while it was in the air (a bar opened above it, a font arrived): follow it. */
          const dx = target.x - landing.x, dy = target.y - landing.y;
          if (Math.abs(dx - sx) > 0.4 || Math.abs(dy - sy) > 0.4) {
            sx = dx;
            sy = dy;
            shift.style.transform = `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px)`;
          }
        }
      };
      raf = requestAnimationFrame(tick);
    };

    /* A tap, a key or a scroll during the opening means "let me in": fade straight to the shop. */
    const skip = () => leave(240);
    const passive: AddEventListenerOptions = { passive: true, capture: true };
    window.addEventListener("pointerdown", skip, passive);
    window.addEventListener("keydown", skip, passive);
    window.addEventListener("wheel", skip, passive);
    window.addEventListener("touchmove", skip, passive);

    /* A tab opened in the background waits until it is looked at. */
    const onVisible = () => {
      if (document.hidden || t0) return;
      document.removeEventListener("visibilitychange", onVisible);
      begin();
    };
    if (document.hidden) document.addEventListener("visibilitychange", onVisible);
    else begin();

    if (import.meta.env.DEV) {
      /* For checking single frames while developing: window.__lucerneIntro.seek(ms). */
      (window as any).__lucerneIntro = {
        end: T_FLY + D_FLY + D_SETTLE,
        seek(ms: number) {
          frozen = true;
          if (!landing) {
            const target = measure();
            if (target) launch(target, T_FLY);
          }
          tracked.forEach(({ a, at }) => {
            a.pause();
            a.currentTime = ms - at;
          });
        },
      };
    }

    return () => {
      finished = true;
      cancelAnimationFrame(raf);
      timers.forEach((id) => window.clearTimeout(id));
      window.removeEventListener("pointerdown", skip, passive);
      window.removeEventListener("keydown", skip, passive);
      window.removeEventListener("wheel", skip, passive);
      window.removeEventListener("touchmove", skip, passive);
      document.removeEventListener("visibilitychange", onVisible);
      tracked.forEach(({ a }) => a.cancel());
      if (html.getAttribute("data-lb-intro") === "on") html.removeAttribute("data-lb-intro");
    };
  }, []);

  return (
    <div
      ref={rootRef}
      aria-hidden="true"
      data-testid="butterfly-intro"
      style={{ position: "fixed", top: 0, right: 0, bottom: 0, left: 0, zIndex: 2147483000, overflow: "hidden", direction: "ltr" }}
    >
      <div ref={probeRef} style={{ position: "absolute", left: 0, top: 0, width: 100, height: 1, visibility: "hidden" }} />
      <div
        ref={veilRef}
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          willChange: "opacity",
          background:
            "radial-gradient(110% 85% at 50% 44%, hsl(var(--background)) 0%, hsl(var(--background)) 42%, hsl(var(--blush, 332 72% 92%)) 135%)",
        }}
      />
      {/* The spot in the middle of the screen where it is drawn and takes off from. */}
      <div ref={anchorRef} style={{ position: "absolute", left: "50%", top: "46%", width: 0, height: 0 }}>
        <div
          ref={shadowRef}
          style={{
            position: "absolute",
            opacity: 0,
            borderRadius: "50%",
            background: "radial-gradient(closest-side, rgba(74,24,43,.2), rgba(74,24,43,0))",
          }}
        />
        <div ref={shiftRef} style={{ position: "absolute", left: 0, top: 0, transition: "transform 240ms ease-out" }}>
          <div ref={flyRef} style={{ position: "absolute", transformOrigin: "50% 50%", willChange: "transform" }}>
            <div ref={bobRef} style={{ ...layer, willChange: "transform" }}>
              {/* The drawing: three colour fills and the line, uncovered by the pen. */}
              <div ref={drawRef} style={layer}>
                {WING_FILLS.map((w, i) => (
                  <svg
                    key={w.id}
                    ref={(el) => {
                      fillRefs.current[i] = el;
                    }}
                    viewBox={`0 0 ${BOX_W} ${BOX_H}`}
                    style={{ ...layer, opacity: 0, transformOrigin: wingRoot }}
                  >
                    <ellipse cx={w.cx} cy={w.cy} rx={w.rx} ry={w.ry} transform={w.transform} fill={w.fill} />
                  </svg>
                ))}
                <svg viewBox={`0 0 ${BOX_W} ${BOX_H}`} style={layer}>
                  <defs>
                    <mask id="lb-intro-pen" maskUnits="userSpaceOnUse" x="0" y="0" width={BOX_W} height={BOX_H}>
                      <path ref={penMainRef} d={PEN_MAIN} pathLength={100} fill="none" stroke="#fff" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="100 120" strokeDashoffset="101.5" />
                      <path ref={penEyeRef} d={PEN_EYE} pathLength={100} fill="none" stroke="#fff" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="100 130" strokeDashoffset="105" />
                    </mask>
                  </defs>
                  <g mask="url(#lb-intro-pen)">
                    <ButterflyLine />
                  </g>
                </svg>
              </div>
              {/* The butterfly that moves: far wing, body, near wing — the same artwork cut along the body. */}
              <div ref={rigRef} style={{ ...layer, opacity: 0 }}>
                <div ref={farRef} style={{ ...layer, clipPath: wingClip, transformOrigin: hinge, opacity: 0, willChange: "transform, opacity" }}>
                  <BrandButterfly style={layer} />
                </div>
                <div style={{ ...layer, clipPath: bodyClip }}>
                  <BrandButterfly style={layer} />
                </div>
                <div ref={nearRef} style={{ ...layer, clipPath: wingClip, transformOrigin: hinge, willChange: "transform" }}>
                  <BrandButterfly style={layer} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
