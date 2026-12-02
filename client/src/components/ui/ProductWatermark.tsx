import { isProtectedMediaUrl } from "@/lib/utils";

/**
 * The on-screen Lucerne mark laid over a photo or video.
 *
 * Shoppers receive media with the watermark already burned into the file itself
 * (see server/mediaProtect.ts), so the mark must not be drawn a second time on top.
 * It is drawn only where the file underneath is a clean one:
 *   - in the admin area (staff see the real, clean files), and
 *   - on the shop for a file that is not served through the protected route.
 * Pass `src` (the address of the media underneath) so the component can tell.
 */
export function ProductWatermark({
  className,
  size = "md",
  src,
}: {
  className?: string;
  size?: "thumb" | "sm" | "md" | "lg";
  src?: string | null;
}) {
  const inAdmin =
    typeof document !== "undefined" && document.documentElement.classList.contains("admin-theme");
  if (!inAdmin && (!src || isProtectedMediaUrl(src))) return null;

  // All sizes use container-relative units so they scale with the card,
  // not the viewport — this fixes the "too big on small mobile cards" issue.
  //
  // thumb — side thumbnail strip (~80-100px containers)
  // sm    — product listing cards (2-col on phone ~195px, larger on desktop)
  // md    — main product image viewer (always large, fixed responsive px)
  // lg    — best-sellers / featured cards (varies a lot: ~120px phone → 350px desktop)

  const logoSize =
    size === "thumb"
      // Slightly bigger on mobile for the horizontal thumbnail strip
      ? "w-[34%] h-auto"
      : size === "sm"
        // Fixed — prevents blowup on narrow desktop listing cards
        ? "w-10 h-auto"
        : size === "lg"
          // Mobile: 42% of the small best-seller card; desktop lg+: 44%
          ? "w-[28%] h-auto lg:w-[28%]"
          : // md — main product image: bigger on mobile, large on sm+
            "w-20 h-auto sm:w-28 sm:h-[78px]";

  const textSize =
    size === "thumb"
      // Min 5px so text is just visible on tiny phone thumbnails
      ? "text-[clamp(4px,1.1cqw,6px)]"
      : size === "sm"
        ? "text-[6px]"
        : size === "lg"
          // Min 8px on mobile (was 4px = invisible); 14px fixed on desktop
          ? "text-[clamp(6px,1.3cqw,10px)] lg:text-[10px]"
          : // md — bigger text on mobile
            "text-[9px] sm:text-[11px]";

  // md uses the container type too so text scales on mobile
  const useContainer = size !== "md";

  return (
    <div
      className={`absolute inset-0 flex flex-col items-center justify-center pointer-events-none select-none z-20 [container-type:inline-size] ${className ?? ""}`}
      aria-hidden="true"
    >
      <div className="flex flex-col items-center gap-0.5">
        <svg
          version="1.0"
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 393 297"
          preserveAspectRatio="xMidYMid meet"
          className={logoSize}
        >
          {/* Teal upper wing */}
          <ellipse
            cx="210"
            cy="120"
            rx="122"
            ry="50"
            transform="rotate(-42 246 132)"
            fill="#97d5d4"
          />

          {/* Pink lower wing */}
          <ellipse
            cx="169"
            cy="240"
            rx="67"
            ry="40"
            transform="rotate(35 176 240)"
            fill="#f4d3dc"
          />

          {/* Magenta overlap */}
          <ellipse
            cx="156"
            cy="200"
            rx="40"
            ry="15"
            transform="rotate(13 160 196)"
            fill="#f06ee8"
          />

          {/* Brand mark — stroke adds thickness at all display sizes */}
          <g
            transform="translate(0,297) scale(0.1,-0.1)"
            fill="#1a1a1a"
            stroke="#1a1a1a"
            strokeWidth="18"
            strokeLinejoin="round"
          >
            <path
              d="M2685 2594 c-179 -27 -296 -59 -490 -136 -259 -103 -609 -284 -965
-501 -126 -77 -160 -104 -160 -124 0 -26 34 -12 158 65 434 269 823 464 1138
571 167 57 252 73 379 75 100 1 115 -1 160 -25 105 -53 147 -157 126 -310 -15
-115 -53 -252 -108 -389 -114 -287 -230 -468 -408 -638 -133 -127 -246 -199
-407 -257 -76 -27 -77 -27 -101 -9 -113 89 -164 123 -242 160 -128 61 -190 76
-342 81 -115 5 -141 3 -201 -16 -114 -34 -167 -103 -125 -159 11 -15 37 -37
59 -49 52 -30 240 -89 334 -105 102 -17 356 -17 449 1 l74 15 49 -55 c67 -75
133 -175 176 -267 33 -70 37 -85 37 -163 0 -78 -2 -89 -27 -122 -16 -20 -53
-48 -85 -64 -55 -27 -64 -28 -198 -28 -145 0 -184 8 -345 66 -194 71 -407 241
-518 414 -151 234 -171 410 -152 1340 4 223 3 256 -13 301 -37 107 -122 196
-225 235 -71 26 -176 37 -187 19 -12 -19 23 -40 64 -40 69 0 161 -41 217 -96
57 -57 104 -160 104 -227 0 -39 -17 -49 -39 -24 -6 8 -35 19 -64 26 -103 23
-199 -28 -248 -133 -59 -124 -18 -252 87 -274 60 -13 151 6 196 40 18 14 37
26 42 27 6 0 10 -131 11 -337 2 -555 40 -725 211 -949 208 -272 589 -458 899
-440 163 10 250 52 298 146 64 128 4 322 -165 534 -32 39 -58 75 -58 80 0 4
10 12 23 17 12 5 56 23 99 40 222 90 465 318 620 583 130 221 234 512 257 716
20 186 -46 322 -179 366 -48 16 -166 26 -215 19z m-1854 -495 c30 -12 55 -50
64 -99 9 -50 -36 -135 -92 -174 -34 -23 -53 -29 -102 -30 -53 -1 -64 2 -87 26
-38 37 -44 107 -14 175 45 104 128 141 231 102z m759 -1010 c92 -23 220 -84
294 -139 100 -73 76 -85 -169 -85 -189 1 -281 15 -424 66 -113 39 -145 59
-149 91 -5 38 38 61 173 92 38 9 200 -6 275 -25z"
            />
          </g>
        </svg>

        <span
          className={`text-[#1a1a1a] font-black tracking-[0.28em] uppercase ${textSize} leading-none`}
        >
          LUCERNE BOUTIQUE
        </span>
      </div>
    </div>
  );
}
