// ── AI Product Photo Generation (Gemini "Nano Banana" image model) ─────────
// Takes an existing product photo (the exact item that will be sold) and
// generates premium campaign-style photos of it — new background, lighting,
// angle, styling, optionally worn by a model — while the physical product
// itself must remain pixel-for-pixel the same item: same shape, same color,
// same heel height, same hemline, same everything. This module owns the
// prompts and the call to the Gemini image-generation endpoint; callers just
// pass a source image URL + shot type and get back image bytes for the
// configured media provider (Cloudflare R2 in production).

const GEMINI_IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";
/** The banners, circles and tiles of the shop. This model draws in the banner's own shape (up to
 *  4 times wider than tall) and keeps to the product photos it is shown much more closely. */
const GEMINI_BANNER_MODEL = process.env.GEMINI_BANNER_MODEL || "gemini-3.1-flash-image";

export type PhotoShotType = "model" | "product";

// ── Randomized scene libraries ──────────────────────────────────────────────
// Every generation gets ONE of each relevant bucket picked at random, so that
// products never end up sharing an identical background/style, while every
// combination still reads as "premium fashion campaign".

// Used for the clean, model-free product shot (flat lay / floating product).
const PRODUCT_BACKGROUNDS = [
  "a real light-grey polished concrete floor with subtle natural mottling and texture, photographed indoors in soft daylight",
  "a warm off-white honed stone floor with faint natural speckle and tonal variation",
  "a pale travertine-tile floor with visible natural pores and slight color variation between tiles",
  "a smooth cream micro-cement floor with soft organic tonal patches, lit by window daylight",
  "a light beige limestone floor with gentle natural texture and a soft window-light gradient across the frame",
];

// Footwear product shots — copied from the store's real shoe photography:
// top-down flat lays of the pair directly on a textured stone/concrete floor,
// sometimes with one real-life prop (a chair leg) just entering the frame.
const FOOTWEAR_SURFACES = [
  "the pair resting directly on the floor, photographed from a low lateral side angle showing the full outer side profiles of both shoes, with the chrome leg of a modern chair partially entering the corner of the frame as a subtle real-life prop",
  "the pair resting directly on the floor, photographed from the side with one shoe slightly behind the other, both full side silhouettes unobstructed and toes pointing slightly apart",
  "the pair resting directly on the floor, shot from a low side-on angle showing both entire side profiles, with generous empty floor around them and nothing else in frame",
  "the pair resting directly on the floor near the soft out-of-focus edge of a sheer white curtain touching the floor, photographed from the side with the complete toe-to-heel silhouettes clearly visible",
  "the pair on a low honed-stone step, photographed from a low lateral side angle showing the full outer sides and heels, never straight from the front",
];

// Apparel product shots (no model) — the garment must still look real and
// dimensional, never like a floating cut-out.
const APPAREL_SURFACES = [
  "the garment hanging on a natural wooden hanger from a simple brass wall hook against the wall, draping naturally with realistic gravity and fabric folds",
  "the garment hanging on a thin matte-black clothing rail on wheels, shot straight-on, fabric falling naturally",
  "the garment laid flat on the floor, shot top-down as a styled flat lay, sleeves and skirt arranged naturally with soft realistic wrinkles — not perfectly smoothed",
  "the garment hanging on a wooden hanger in front of a sheer white curtain diffusing window daylight from behind",
];

const PRODUCT_COMPOSITIONS = [
  "product placed slightly off-center following the rule of thirds, generous negative space",
  "centered lower third of the frame with empty textured floor above, editorial catalog style",
  "top-down flat-lay composition, the pair arranged naturally and casually, not perfectly parallel",
  "tight editorial crop focusing on the product's silhouette with soft negative space around it",
];

// Used for the model-worn shot — REAL, styled boutique-interior sets copied
// from the store's actual reference photography. Plain seamless backdrops are
// deliberately avoided: an empty gradient wall is the #1 giveaway of an
// AI-generated image. Real fashion content is shot inside imperfect, lived-in
// interiors with real props, real floors, and real light falloff.
const MODEL_BACKGROUNDS = [
  "a bright boutique interior with white sheer curtain drapery gathered along the walls, a vintage brass chandelier with crystal drops hanging above, and a plain light grey concrete floor",
  "a white-walled showroom with an arched wall niche in the background containing a small gallery wall of antique gold-framed paintings, a brass candelabra, and a small white plaster bust on a side table draped with lace",
  "a warm cottage-style interior with a stone accent wall, a brass chandelier, an arched doorway with a linen curtain, a tall green cactus in a pot, and a dark upholstered accent chair with a cushion, on a faded vintage area rug over a concrete floor",
  "a bright minimal studio room with large potted banana-leaf plants, woven rattan basket planters, and a few matte white display plinths of different heights, on a smooth light concrete floor with a round woven jute rug",
  "a soft romantic set with a floral arch of real roses and greenery behind the model, loose flower petals scattered on the light floor, and white sheer fabric draped at the edges of the frame",
  "an airy white room with floor-to-ceiling sheer white curtains softly diffusing daylight, a low white pedestal with a stack of art books and a small candle, and a light polished concrete floor",
];

const LIGHTING = [
  "soft directional daylight from a large window, gentle natural shadow",
  "diffused overhead studio softbox lighting with a faint soft shadow",
  "warm golden-hour side lighting with a long soft shadow",
  "even, shadowless softbox lighting typical of e-commerce campaigns",
  "soft north-light window lighting with subtle contrast",
];

// Clean product shot angles — kept front/near-front so the product's front
// design (neckline, buttons, toe shape, etc.) is always the visible face.
const ANGLES = [
  "a straight-on eye-level product angle",
  "a slightly elevated three-quarter front angle",
  "a low, slightly upward front hero angle",
  "a direct front-facing angle with slight perspective",
];

// Poses for the footwear "legs only" shot — always mid-calf-down, always
// faceless, mirroring the Straswans-style reference: elegant legs in motion,
// one heel slightly lifted, close editorial crop.
const LEG_POSES = [
  "standing with one foot stepping slightly forward, heel of the back foot lifted off the ground",
  "standing naturally with weight on one leg, ankles gently crossed",
  "mid-step walking pose, one foot forward, the other on tiptoe behind",
  "standing still with feet slightly apart, weight evenly balanced",
  "one leg slightly bent, toes of the back foot pointed down for an elegant line",
];

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** Builds a randomized-but-structured scene brief for the clean product shot. */
export function buildProductScene(isFootwear = false) {
  return {
    background: pick(PRODUCT_BACKGROUNDS),
    surface: pick(isFootwear ? FOOTWEAR_SURFACES : APPAREL_SURFACES),
    lighting: pick(LIGHTING),
    angle: pick(ANGLES),
    composition: pick(PRODUCT_COMPOSITIONS),
  };
}

/** Builds a randomized-but-structured scene brief for the model-worn shot. */
export function buildModelScene() {
  return {
    background: pick(MODEL_BACKGROUNDS),
    lighting: pick(LIGHTING),
    angle: pick(ANGLES),
    pose: pick(LEG_POSES),
  };
}

export const FIDELITY_RULES = `Treat the uploaded photo as GROUND TRUTH. This is not a "create an image inspired by this" task — it is a re-photograph/re-shoot task. The garment or item in the photo has ALREADY been manufactured exactly as shown, and a real customer will compare the photo you generate side-by-side with the physical item before buying. If the generated photo does not match the real product, the business loses the sale and the customer's trust. Accuracy is not optional and is more important than making the image look impressive.

═══════════════════════════════════════
🚫 NEVER CHANGE — copy these EXACTLY from the source photo, do not reinterpret or "improve" any of them:
═══════════════════════════════════════
General (every product):
- Overall shape, silhouette, and proportions — copy the exact cut, not a similar-looking one
- Every color, exact hue and saturation — do not shift red toward pink/orange, do not shift burgundy toward brighter red, do not brighten, darken, or "correct" the color at all
- Fabric/material type, texture, sheen, weight, and finish (matte/gloss/satin/chiffon/knit, etc.)
- All stitching, seams, panel lines, hardware, buttons, zippers, buckles, laces, clasps
- All logos, branding, labels, prints, or patterns, in their exact original position
- Size and scale relationships between parts of the product

If the product is FOOTWEAR (shoes, heels, boots, sandals, flats):
- Exact heel height and heel shape/thickness
- Sole thickness, sole pattern, and sole color
- Toe shape (pointed, round, square, open)
- Strap placement, buckle position, upper cut/design

If the product is APPAREL (dresses, tops, skirts, pants, outerwear):
- Neckline/collar TYPE exactly as shown — e.g. a standing mock-neck/turtleneck collar must stay a standing mock-neck collar; a halter must stay a halter; a V-neck must stay a V-neck. Do NOT substitute a different collar shape.
- Exact garment length / hemline height (mini, midi, maxi, floor-length — do not shorten or lengthen)
- Sleeve length and cut (sleeveless, short, long, puff, fitted) — copy exactly
- Fit and silhouette (fitted, A-line, flowy, structured, asymmetric hem)
- The EXACT pleat pattern, fold count, and drape style of any pleated/gathered fabric — do not invent a different pleat style, spacing, or fullness
- Any ruffles, slits, embroidery, or embellishments, in their exact original position and quantity
- Where seams/panels join different sections of the garment (e.g. where a bodice meets a skirt) — keep the same join line and angle

🚫 DO NOT ADD ANYTHING THAT ISN'T IN THE SOURCE PHOTO:
- No invented shoes, sandals, or footwear unless footwear is already visible in the source photo
- No invented jewelry, belts, bags, hats, scarves, or any other accessory
- No invented fabric layers, linings, or trims that are not visible in the source

Do NOT: redesign, "improve", restyle, add or remove any physical detail, change the fit, alter proportions, invent new decorations, change the garment's length, neckline, or pleat style, or reinterpret the product in any way — even slightly. A customer receiving the real product must see ZERO difference between this photo and the item they ordered. Before finalizing, mentally compare your output against the source image feature-by-feature (neckline shape, hemline length, color, pleats, hardware) and correct anything that drifted.`;

export const TECH_QUALITY = `Technical quality: this must be indistinguishable from a REAL photograph taken on a full-frame camera (e.g. Canon EOS R5, 50mm or 85mm lens, f/2.8–f/4). Natural photographic depth of field with the background slightly and smoothly out of focus. Subtle, realistic fine photographic grain — NOT a perfectly clean digital-render look. True-to-life color, slightly muted like a real fashion editorial — never oversaturated, never HDR, never glowing. Sharp focus on the product, no text, no watermark, no added logos, no extra clutter.`;

// Rules that specifically fight the "obviously AI-generated" look. Appended to
// every prompt that includes a human model.
const REALISM_RULES = `═══════════════════════════════════════
📷 PHOTOREALISM — this must look like a REAL photo of a REAL person, not an AI render:
═══════════════════════════════════════
- Skin: real human skin with visible fine texture and pores, subtle natural unevenness in tone, and natural specular highlights. ABSOLUTELY NO airbrushed, waxy, plastic, porcelain-smooth, or glowing skin.
- Face: natural and slightly imperfect like a real person — subtly asymmetric features, realistic eyes with natural catchlights and moisture, real eyebrow hairs, natural lips. Not doll-like, not overly symmetrical, not "beauty-filter" perfect. Light, realistic everyday makeup only. The face is always sharp and fully in focus — never blurred, pixelated, mosaiced, or censored.
- Hair: individual hair strands with a few natural flyaways and realistic shine, casting real soft shadows on the face/shoulders. Never helmet-smooth or painted-looking hair.
- Hands and fingers: anatomically correct — exactly five fingers per hand, natural relaxed positions, correct proportions. Double-check the hands before finalizing.
- Body and pose: natural body proportions and a slightly relaxed, candid stance — real weight on the feet, natural shoulder drop, not a stiff perfectly-symmetrical mannequin pose.
- Light: one coherent light direction across the entire frame — the shadows on the model, the product, the props, and the floor must all agree. Soft, believable falloff, no floating subject, no halo/cutout edge around the model.
- Environment: the background is a real physical room with natural imperfections — slight texture on walls and floor, realistic perspective, believable contact shadows under every object. It must NOT look like an empty 3D-render void or a fake gradient backdrop.
- Overall: natural photographic contrast and white balance, like an unedited RAW photo lightly graded for a fashion catalog. If any part of the image looks "too perfect", make it more natural.`;

/**
 * Master prompt for the clean, model-free product shot (flat lay / floating
 * product on a premium neutral surface). Product-fidelity rules come FIRST
 * and are repeated at the end, because instruction-following models weight
 * the beginning and end of a prompt most heavily.
 */
export function buildProductShotPrompt(isFootwear = false, scene = buildProductScene(isFootwear)): string {
  return `You are editing a REAL commercial product photo for an e-commerce store. The uploaded image shows the EXACT physical item that will be shipped to a paying customer. Product accuracy is your HIGHEST PRIORITY — higher than aesthetics, higher than creativity.

${FIDELITY_RULES}

═══════════════════════════════════════
✅ ONLY CHANGE — the photography around the product:
═══════════════════════════════════════
⚠️ MANDATORY: ${isFootwear ? "Photograph the footwear from a CLEAR LATERAL SIDE PROFILE, like a side-view shoe catalog image. Show the complete outer sides of the shoes, with each full toe-to-heel silhouette, heel height, upper design and sole unobstructed. Camera is low and side-on, NEVER straight from the front, toe-on, head-on, overhead/top-down, or front three-quarter. Keep both shoes fully in frame and easy to inspect." : "Show the product from the FRONT. Never generate a back view, rear view, or an angle where the front design of the product is hidden or turned away from the camera."}
- This is a CLEAN PRODUCT-ONLY shot — absolutely NO person, model, hands, or body parts anywhere in the frame.
- Floor / background: ${scene.background}
- Placement: ${scene.surface}
- Lighting: ${scene.lighting}
- Composition: ${scene.composition}
- Realistic soft contact shadow grounded under the product (no floating, no cut-out halo edge)
- The floor/surface must have REAL photographic texture — visible stone/concrete grain, subtle tonal variation, natural light falloff across the frame. Never a smooth fake gradient, never a 3D-render void.
- The product itself must look physically real: true fabric/leather texture, natural micro-wrinkles or grain, realistic sheen where light hits it.
- Overall look: premium minimal e-commerce product photography, in the spirit of brands like Zara, Mango, Massimo Dutti, Charles & Keith — clean, elegant, neutral, and unmistakably a real photograph

═══════════════════════════════════════
${TECH_QUALITY} No human model or body part of any kind in this shot.

FINAL REMINDER — the single most important rule: every physical detail of the product (shape, color, heel height, garment length, materials, decorations) must remain perfectly unchanged from the source image. Only the background, lighting, angle, and styling may change, and this shot must contain the product ALONE with no person in it.${isFootwear ? " For footwear, use the same clear side-on lateral profile as the reference example: entire shoes visible from toe to heel, not a frontal or overhead view." : ""}`;
}

/**
 * Master prompt for the model-worn shot. Footwear gets a legs-only crop
 * (matching the reference "Straswans" style: elegant legs mid-step, no face,
 * no upper body). Apparel gets a model wearing the garment, cropped/posed so
 * the face is not the focus and no identifiable individual is depicted.
 */
export function buildModelShotPrompt(isFootwear: boolean, scene = buildModelScene()): string {
  const wornInstructions = isFootwear
    ? `- This is a shot of a woman's bare legs and feet, WEARING the exact shoes from the source photo — cropped from roughly mid-calf down. NO face, NO upper body, NO torso — legs and feet only, exactly like an editorial fashion close-up.
- The shoes MUST be photographed from a CLEAR LATERAL SIDE PROFILE, showing the full outer side of each shoe, from toe to heel, including the sole, side upper and heel shape. Keep the entire shoes visible and unobstructed. NEVER use a straight-on front/toe-on, front three-quarter, top-down, or rear-only view.
- Pose: ${scene.pose}
- Styling: ${pick([
        "bare legs, cropped from mid-calf down",
        "the model wears loose light-wash blue jeans with wide rolled cuffs ending just above the ankle, so the shoes are fully visible below the denim",
        "the model wears relaxed cream-colored trousers with a soft cuff ending above the ankle",
      ])}
- Skin: real human skin with natural texture, fine detail, and realistic tone variation — never smooth plastic CGI skin. Toes and feet anatomically correct with a natural neutral pedicure.
- The shoes must fit and sit on the feet exactly as this shoe would in real life, with correct heel angle and realistic ground contact and a true soft contact shadow — but the shoe itself (heel height, shape, color, materials) must not change at all from the source photo
- Floor: a real textured light concrete/stone floor exactly like a boutique interior — never a fake gradient void`
    : `- This is a full-length shot of a model wearing the exact garment from the source photo, framed head-to-floor like a real boutique Instagram photo (the model occupies roughly the middle 40–60% of the frame height, with visible styled room around her).
- The model has a fictional, invented face — a completely made-up person who does not exist and isn't based on any real individual — with a natural, softly confident expression, realistic and imperfect, fully human. See the photorealism rules: no plastic skin, no doll face.
- ⚠️ The face must be perfectly SHARP, CLEAR, and IN FOCUS — the same crisp focus level as the rest of the photo. NEVER blur, pixelate, mosaic, censor-bar, or obscure the face in any way, and never apply any face-anonymization effect. A blurred or pixelated face is a serious error and must not happen.
- The model FACES THE CAMERA (front view) so the front of the garment — its exact neckline/collar type, closures, print, and full silhouette — is clearly and fully visible.
- Do NOT show the model's back or a back-facing view under any circumstance — the front of the garment is what customers need to see.
- Pose: standing naturally with weight shifted slightly onto one leg, arms relaxed at the sides or one hand gently holding a small clutch — a candid, editorial stance, never a stiff symmetrical mannequin pose.
- The garment must drape and fit naturally on the body — with realistic gravity, natural fabric wrinkles and tension points at the waist/elbows/hips — while keeping its exact original length, cut, neckline/collar type, sleeves, pleats, and every decorative detail unchanged from the source photo
- Footwear: if the source photo does NOT show any shoes on the product, do not invent or add any shoes/sandals — instead crop the frame so the feet are not the focus (e.g. stop just above the floor, or let the hem/floor shadow naturally end the frame). If the source photo already shows the product with specific shoes, keep those exact shoes.
- The model must be believably standing IN the room: her feet cast a real soft contact shadow on the floor, the room's light wraps around her naturally, and she is never pasted/cut-out looking.`;

  return `You are editing a REAL commercial product photo for an e-commerce store. The uploaded image shows the EXACT physical item that will be shipped to a paying customer. Product accuracy is your HIGHEST PRIORITY — higher than aesthetics, higher than creativity.

${FIDELITY_RULES}

═══════════════════════════════════════
✅ ONLY CHANGE — the photography and styling around the product:
═══════════════════════════════════════
⚠️ MANDATORY: ${isFootwear ? "Show the shoes from a clear side-on LATERAL PROFILE. The full toe-to-heel silhouette of each shoe must be visible and easy for a customer to inspect. No front-facing, toe-on, front three-quarter, top-down or rear-only views." : "The product must be shown from the FRONT. Never generate a back view, rear view, or a view where the front design of the product is hidden or turned away from the camera."}
${wornInstructions}
- Background / set: ${scene.background}
- Lighting: ${scene.lighting}
- Camera angle: ${isFootwear ? "a clear low side-on LATERAL camera angle at shoe height, showing the full side silhouette of the shoes, never a frontal or overhead perspective" : scene.angle}
- Realistic soft contact shadow grounded on the floor
- Overall look: a real boutique's Instagram fashion photo — a styled interior set with real props, shot like premium fashion social content (in the spirit of Zara, Mango, Massimo Dutti lookbooks). Warm, elegant, believable. No other people in the frame.

${REALISM_RULES}

═══════════════════════════════════════
${TECH_QUALITY} Do not generate any readable text, watermark, or brand logo other than what already exists on the product itself. Do not depict any real, identifiable public figure — the model must be a completely fictional, invented person. The model's face must be sharp and clearly visible — never blurred, pixelated, or censored.

FINAL REMINDER — the single most important rule: every physical detail of the product (shape, color, heel height, garment length, materials, decorations) must remain perfectly unchanged from the source image${isFootwear ? ", AND the shoes must be seen from their full OUTER SIDES in a clear toe-to-heel lateral profile, never from the front, above or back." : ", AND the product must face the camera — front view only, never the back."}`;
}

/**
 * Generates a brand-new premium boutique-style image purely from a text
 * description — no source photo required. Used for category tiles, hero
 * banners, and subcategory thumbnails where there's no existing product
 * photo to work from, only a name/description the admin typed in.
 */
export async function generateImageFromPrompt(
  description: string,
  aspect: "square" | "portrait" | "landscape" = "landscape",
  /** When given, this exact prompt is sent instead of the editorial one built below. */
  fullPrompt?: string,
  /** Photos the picture is made of: the shop's own products. */
  references: InlinePhoto[] = [],
  /** The shape of the picture (width:height), e.g. "21:9". */
  ratio: string = aspect === "square" ? "1:1" : aspect === "portrait" ? "3:4" : "16:9",
): Promise<GeneratedPhoto> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err: any = new Error("GEMINI_API_KEY is not configured. Add it in Secrets.");
    err.noKey = true;
    throw err;
  }

  const aspectNote =
    aspect === "square"
      ? "Square 1:1 composition, subject centered, works as a circular crop."
      : aspect === "portrait"
        ? "Portrait/vertical composition (roughly 3:4 or 4:5)."
        : "Wide horizontal banner composition (roughly 16:9), with clear negative space where a headline could sit.";

  const prompt = `Create a premium, editorial-quality photograph for a women's fashion boutique e-commerce website.

Subject / concept: ${description}

Style requirements:
- Real, photorealistic fashion photography — never illustration, cartoon, 3D render, or CGI look
- Soft, natural daylight or warm studio lighting, elegant and minimal, in the spirit of Zara, Mango, Massimo Dutti, Charles & Keith campaign photography
- Neutral, tasteful color palette (creams, warm neutrals, soft earth tones) unless the subject implies otherwise
- Clean, uncluttered composition with a real physical setting (real floor/wall texture, natural shadows) — never a flat gradient or empty 3D-render void
- ${aspectNote}
- No visible text, no watermark, no logos, no brand names anywhere in the image
- If depicting a person: a completely fictional, invented individual (not a real, identifiable public figure), photographed candidly, natural skin texture, in focus, tasteful and modest styling appropriate for a general retail audience
- Technical quality: indistinguishable from a real photograph shot on a full-frame camera, shallow natural depth of field, true-to-life color grading — never oversaturated or HDR

Generate only the image.`;

  let model = GEMINI_BANNER_MODEL;
  // The older model has no shape wider than 21:9.
  const shape = () => (model === GEMINI_BANNER_MODEL ? ratio : /^(4|8):1$/.test(ratio) ? "21:9" : ratio);

  const body = () => ({
    contents: [{
      parts: [
        { text: fullPrompt || prompt },
        ...references.map((ref) => ({ inlineData: { mimeType: ref.mimeType, data: ref.data } })),
      ],
    }],
    generationConfig: {
      responseModalities: ["TEXT", "IMAGE"],
      // A new starting point every time, so asking again gives another picture.
      seed: Math.floor(Math.random() * 2_000_000_000),
      imageConfig: { aspectRatio: shape() },
    },
  });

  const MAX_ATTEMPTS = 4;
  const MAX_DELAY = 8000;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let res: Response;
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(body()),
      });
    } catch (networkErr: any) {
      if (attempt < MAX_ATTEMPTS) {
        await sleep(Math.min(1500 * attempt, MAX_DELAY));
        continue;
      }
      throw new Error(`Network error contacting Gemini: ${networkErr?.message || networkErr}`);
    }

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      // The key has no access to the newer model: draw with the older one instead.
      if ((res.status === 404 || res.status === 403) && model !== GEMINI_IMAGE_MODEL) {
        console.warn(`[ai-image] ${model} is not available (${res.status}), using ${GEMINI_IMAGE_MODEL}`);
        model = GEMINI_IMAGE_MODEL;
        continue;
      }
      await stopWithoutCredit(res.status, text);
      const isRateLimit = res.status === 429 || /quota|rate limit/i.test(text);
      if (isRateLimit && attempt < MAX_ATTEMPTS) {
        const retryMatch = text.match(/retryDelay"?\s*[:=]\s*"?(\d+(?:\.\d+)?)s/i);
        const suggested = retryMatch ? Math.ceil(parseFloat(retryMatch[1]) * 1000) : 2000 * 2 ** (attempt - 1);
        await sleep(Math.min(suggested, MAX_DELAY));
        continue;
      }
      throw new Error(
        isRateLimit
          ? "Gemini rate limit / quota reached. Wait a minute and try again."
          : `Gemini image generation failed (${res.status}): ${text.slice(0, 300)}`,
      );
    }

    const json: any = await res.json();
    const parts: any[] = json?.candidates?.[0]?.content?.parts || [];
    const imagePart = parts.find((p) => p.inlineData || p.inline_data);
    const inline = imagePart?.inlineData || imagePart?.inline_data;

    if (!inline?.data) {
      const textPart = parts.find((p) => typeof p.text === "string")?.text;
      const finishReason = json?.candidates?.[0]?.finishReason;
      throw new Error(
        textPart
          ? `Gemini did not return an image: ${textPart.slice(0, 200)}`
          : `Gemini did not return an image${finishReason ? ` (${finishReason})` : ""}.`,
      );
    }

    return {
      buffer: Buffer.from(inline.data, "base64"),
      mimeType: inline.mimeType || inline.mime_type || "image/png",
    };
  }

  throw new Error("AI image generation failed after retries");
}

interface GeneratedPhoto {
  buffer: Buffer;
  mimeType: string;
}

/** An account with no money left: nothing more is sent, and the page is told so. */
async function stopWithoutCredit(status: number, answer: string) {
  const { isBillingProblem, noCreditError } = await import("./aiStudio");
  if (isBillingProblem(status, answer)) throw noCreditError();
}

type InlinePhoto = { data: string; mimeType: string };

/** Added to a prompt when photos of the shop's own products are attached: the picture shows those very products. */
const REFERENCE_RULES = (count: number) => `

The products (the most important rule): the ${count === 1 ? "attached photo shows one real product" : `${count} attached photos each show one real product`} this shop sells. ${count === 1 ? "The picture shows exactly this product" : `The picture shows exactly these ${count} products, each of them once,`} and no other: the same design, cut, silhouette, length, neckline, sleeves, heel, sole, colours, pattern, fabric, stitching, buckles and trims. A customer who sees the picture must find the very same product in the shop. Never redesign, simplify or recolour ${count === 1 ? "it" : "them, and never mix two of them"}. Where a photo shows only one shoe of a pair, the other shoe is the same.
Take only the products from the photos. Leave out everything else in them: their backgrounds, stands, hangers, floors, props and light, any person, and any text, logo or watermark printed over the photo. The products are photographed afresh on the set described above, following every art direction and composition rule above.`;

/**
 * A picture that stands on the site already, made again with the shop's own product in the place of the one it shows:
 * the first photo sent is that picture, the second the product. Everything around the product stays as it is.
 */
export function buildSamePicturePrompt(subject: string): string {
  return `Two photos are attached. The FIRST is a picture of a women's fashion web store (${subject}). The SECOND shows one real product that the store sells.

Make the first picture again, with the product of the second photo in the place of the product it shows.

- Keep the first picture exactly as it is in everything else: the same background with its colours, shades and shapes, the same light and shadow, the same framing, the same empty space, and the product standing, hanging or lying in the same way, in the same place and as large.
- The product is exactly the real one of the second photo: the same design, cut, silhouette, length, colours, pattern, materials, stitching and trims. A customer who sees the picture must find the very same product in the shop. Never redesign, simplify or recolour it, and leave nothing of the first picture's product. Where the first picture shows a pair and the photo only one shoe of it, the other shoe is the same.
- Take only the product from the second photo. Leave out everything else in it: its background, stand, floor, props and light, any person, and any text, logo or watermark printed over the photo.
- One real, photorealistic studio photograph, sharp and clean, with true material detail. No text, no logos, no watermarks, no people, nothing added.

Generate only the image.`;
}

/** Loads a few product photos as inline data for the image model; a photo that fails is skipped. */
export async function loadReferencePhotos(urls: string[], limit = 3): Promise<InlinePhoto[]> {
  const loaded = await Promise.all(
    urls.slice(0, limit).map(async (url) => {
      try {
        const ref = await fetchAsBase64(url);
        return /^image\//i.test(ref.mimeType) ? ref : { ...ref, mimeType: "image/webp" };
      } catch {
        return null;
      }
    }),
  );
  return loaded.filter((ref): ref is InlinePhoto => !!ref);
}

async function fetchAsBase64(url: string): Promise<{ data: string; mimeType: string }> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch source image: ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const mimeType = res.headers.get("content-type") || "image/jpeg";
  return { data: buf.toString("base64"), mimeType };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Generates a new campaign-style photo of the exact product shown in
 * `sourceImageUrl`, using Google's Gemini image-generation model
 * ("Nano Banana"). Throws a descriptive error on failure (missing key,
 * rate limit after retries, model refusal, etc.).
 *
 * `shotType`:
 *  - "product": clean, model-free product-only shot
 *  - "model": product worn by an anonymized model (legs-only for footwear)
 * `isFootwear` only matters when shotType === "model".
 */
export async function generateAiProductPhoto(
  sourceImageUrl: string,
  shotType: PhotoShotType = "product",
  isFootwear = false,
): Promise<GeneratedPhoto> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err: any = new Error("GEMINI_API_KEY is not configured. Add it in Secrets.");
    err.noKey = true;
    throw err;
  }

  const { data, mimeType } = await fetchAsBase64(sourceImageUrl);
  const prompt =
    shotType === "model" ? buildModelShotPrompt(isFootwear) : buildProductShotPrompt(isFootwear);

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_IMAGE_MODEL}:generateContent`;

  const body = {
    contents: [
      {
        parts: [
          { text: prompt },
          { inline_data: { mime_type: mimeType, data } },
        ],
      },
    ],
    generationConfig: {
      responseModalities: ["TEXT", "IMAGE"],
    },
  };

  const MAX_ATTEMPTS = 3;
  const MAX_DELAY = 8000;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(body),
      });
    } catch (networkErr: any) {
      if (attempt < MAX_ATTEMPTS) {
        await sleep(Math.min(1500 * attempt, MAX_DELAY));
        continue;
      }
      throw new Error(`Network error contacting Gemini: ${networkErr?.message || networkErr}`);
    }

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      const isRateLimit = res.status === 429 || /quota|rate limit/i.test(text);
      if (isRateLimit && attempt < MAX_ATTEMPTS) {
        const retryMatch = text.match(/retryDelay"?\s*[:=]\s*"?(\d+(?:\.\d+)?)s/i);
        const suggested = retryMatch ? Math.ceil(parseFloat(retryMatch[1]) * 1000) : 2000 * 2 ** (attempt - 1);
        await sleep(Math.min(suggested, MAX_DELAY));
        continue;
      }
      throw new Error(
        isRateLimit
          ? "Gemini rate limit / quota reached. Wait a minute and try again."
          : `Gemini image generation failed (${res.status}): ${text.slice(0, 300)}`,
      );
    }

    const json: any = await res.json();
    const parts: any[] = json?.candidates?.[0]?.content?.parts || [];
    const imagePart = parts.find((p) => p.inlineData || p.inline_data);
    const inline = imagePart?.inlineData || imagePart?.inline_data;

    if (!inline?.data) {
      // The model may refuse (safety) and return only text explaining why.
      const textPart = parts.find((p) => typeof p.text === "string")?.text;
      const finishReason = json?.candidates?.[0]?.finishReason;
      throw new Error(
        textPart
          ? `Gemini did not return an image: ${textPart.slice(0, 200)}`
          : `Gemini did not return an image${finishReason ? ` (${finishReason})` : ""}.`,
      );
    }

    return {
      buffer: Buffer.from(inline.data, "base64"),
      mimeType: inline.mimeType || inline.mime_type || "image/png",
    };
  }

  throw new Error("AI photo generation failed after retries");
}


/* ───────────────────────── Storefront theme prompts ─────────────────────────
   Every generated storefront photo shares one clean look: a real studio product photo on a
   plain soft colour. Each photo slot on the site adds its own composition rule, written from
   the slot's measured shape, so the subject survives the desktop and the phone crop. */

// One signature set for every photo, so the tiles, banners and circles on a page look like
// they were shot in the same studio on the same day — and sit naturally on the site's own
// blush-pink panels and plum text. (It used to pick one of five colours at random, which is
// why neighbouring tiles came out pink, mauve and beige.)
export const THEME_SET =
  "a seamless matte backdrop in a clean, light, cool pastel pink — a true baby pink / rose-quartz pink, the soft pink #F9DCEA of the web store — curving smoothly into a floor of the same colour (no visible corner, seam or horizon line). The pink is bright, fresh and evenly lit across the whole frame. It is NOT peach, NOT salmon, NOT coral, NOT watermelon, NOT orange-tinted, NOT beige, NOT brown, and NOT a dark, dusty or mauve rose. White balance is neutral daylight, with no warm or golden tint and no dark vignette";
/** Kept for the video prompt and any older caller: every entry is now the same signature set. */
export const THEME_BACKGROUNDS = [THEME_SET];
const pickOne = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)];

const THEME_RULES = (background: string, real: boolean) => `Art direction — the Lucerne Boutique look, identical for every photo on the site:
- Real, photorealistic studio fashion photography, as in a Zara / Mango / Massimo Dutti lookbook. Never an illustration, drawing, icon, 3D render or CGI.
- Set: ${background}. The whole frame is this one light pink, lit evenly from edge to edge, staying bright in the corners. No props, no furniture, no room, no window, no plants, no scenery, no second colour in the background.
- Light: large soft daylight from the upper left, like a north-facing studio window; a soft, short, light shadow falling to the lower right of the subject (a slightly deeper pink, never brown or grey). No hard shadows, no glow, no spotlight, no lens flare.
- ${real ? "Colour of the products: their own, exactly as they are." : "Colour of the subject: chosen to sit beautifully on the pink — ivory, cream, champagne, warm beige, camel, dusty rose, deep burgundy, plum (#2D0F24) or black, with small brushed-gold details. Never neon, never bright blue or green, never the same pink as the background."}
- When several pieces are shown, ${real ? "each keeps its own colours" : "give each a different colour from that list"} and they are the same size, evenly spaced and perfectly aligned.
- Hangers are slim brushed gold. Surfaces are the same pink as the backdrop.
- Mood: calm, feminine, refined and airy, with generous empty pink space around the subject.
- Sharp focus on the subject, true fabric and material detail (weave, stitching, sheen), natural proportions, true-to-life colour — never oversaturated, never airbrushed.
- If a person appears: a fictional elegant woman, calm natural pose and expression, real skin texture, simple classy styling that leaves all the attention to the product, standing on the same pink set.
- No text, letters, numbers, logos, watermarks, labels or price tags anywhere.`;

/** What a picture shows, how many different products that takes and, for a clip, how it moves. `leads`: it ends elsewhere than it began. */
export type Scene = { products: number; idea: string; motion?: string; leads?: boolean };
const shows = (products: number, idea: string, motion?: string, leads?: boolean): Scene => ({ products, idea, motion, leads });

export type PhotoSlot =
  | "homeHero" | "pageHero" | "promo" | "editorialCenter" | "editorialTile" | "pill" | "menu" | "circle" | "clip";

const SLOT_RULES: Record<PhotoSlot, { ratio: string; scenes: Scene[]; composition: string }> = {
  homeHero: {
    ratio: "21:9",
    scenes: [shows(1, "a model wearing the piece, full length"), shows(3, "a styled group of three pieces"), shows(1, "a model with the piece, seen from the waist up")],
    composition:
      "Very wide horizontal picture. The website shows it almost whole on computers, and only the central half of its width on phones. Place the subject in the exact centre, whole, about 80% as tall as the picture and no wider than 40% of it. To its left and right the same empty set simply continues to the edges. Nothing important in the lower corners.",
  },
  pageHero: {
    ratio: "21:9",
    scenes: [shows(1, "one hero piece"), shows(2, "two pieces side by side"), shows(3, "a small group of three pieces"), shows(1, "a model wearing the piece, three-quarter length")],
    composition:
      "Very wide horizontal picture. The website shows the middle 80% of its height on computers, and only the central 60% of its width on phones. Place the subject in the exact centre, whole, about 65% as tall as the picture and no wider than 50% of it, with empty set above and below it. Several pieces stand or hang close together, overlapping a little, so that the whole group keeps to this width. To its left and right the same empty set simply continues to the edges.",
  },
  promo: {
    ratio: "4:1",
    scenes: [shows(5, "a neat row of five pieces"), shows(3, "a row of three pieces with generous spacing")],
    composition:
      "Extremely wide horizontal picture (4 times wider than tall), shown whole on computers; phones show only the central 44% of its width. Arrange the pieces as one straight row along the horizontal centre line, about 75% of the picture's height, with the most important pieces inside the central 40% of the width.",
  },
  editorialCenter: {
    ratio: "5:4",
    scenes: [shows(1, "a model wearing the piece, full length, standing straight"), shows(1, "the piece on its own as one tall arrangement")],
    composition:
      "The website shows this photo nearly whole on desktop, but phones show only a tall narrow column from the centre (the central 30% of the width). Build one tall vertical arrangement inside that central column, at most 28% of the image width and 75% of the image height. Keep the top fifth and the bottom sixth of the column simple, because a headline and a button are printed there.",
  },
  editorialTile: {
    ratio: "16:9",
    scenes: [shows(1, "one piece on its own"), shows(1, "a model with the piece, waist up")],
    composition:
      "Wide horizontal image. On desktop the website shows most of it; phones show only a tall narrow column from the centre (the central third of the width). Place ONE subject in the exact centre, at most 30% of the image width and 60% of the image height. Keep the lowest fifth of the image simple and slightly darker, because the name is printed there in white.",
  },
  pill: {
    ratio: "4:3",
    scenes: [shows(1, "one single product"), shows(1, "a pair of the product")],
    composition:
      "The website shows this as a small photo beside a button label, cut slightly wide on desktop and slightly tall on phones. Place ONE subject in the exact centre, at most 55% of the image width and 70% of the image height, with plain background all around it.",
  },
  menu: {
    ratio: "1:1",
    scenes: [shows(1, "one single product"), shows(1, "a pair of the product"), shows(3, "a small neat group of three")],
    composition:
      "Square image. The website shows it almost whole in the phone menu, sometimes cut to a wide strip through the middle. Place the subject in the exact centre, at most 70% of the image width and 50% of the image height. Keep the lowest quarter simple and slightly darker, because the name is printed there in white.",
  },
  circle: {
    ratio: "1:1",
    scenes: [shows(1, "one single product"), shows(1, "a pair of the product")],
    composition:
      "Square image, shown on the website as a small circle, so the product must be large and easy to recognise at a glance. Show ONE product (or one pair), seen from its clearest side, sharp and well lit, in the exact centre, filling about 76% of the picture, with only plain backdrop in the four corners. Show the whole product, nothing cut off. Do not draw a circle.",
  },
  clip: {
    ratio: "16:9",
    scenes: [], // see clipScenes
    composition:
      "Wide horizontal picture, the first moment of a banner's clip. The website shows the middle 80% of its height on computers, and only the central 60% of its width on phones. The product is the star: clearly visible, in sharp focus, whole and never cut, in the exact centre of the picture with empty backdrop on both sides.",
  },
};

/** The shapes the image model draws in, and the one of them that is closest to a picture's own. */
const RATIOS = ["1:1", "5:4", "4:5", "4:3", "3:4", "3:2", "2:3", "16:9", "9:16", "21:9", "4:1"];
export async function ratioOf(photo: { data: string }): Promise<string> {
  const sharp = (await import("sharp")).default;
  const { width = 1, height = 1 } = await sharp(Buffer.from(photo.data, "base64")).metadata();
  const away = (ratio: string) => { const [w, h] = ratio.split(":").map(Number); return Math.abs(Math.log((w / h) / (width / height))); };
  return RATIOS.reduce((best, ratio) => (away(ratio) < away(best) ? ratio : best));
}

/** The picture's shape for a slot. */
export const slotRatio = (slot: PhotoSlot): string => (SLOT_RULES[slot] || SLOT_RULES.pageHero).ratio;

/**
 * One way of filling a slot, among those the shop has enough products for. (With no product at all
 * the picture is made from the category's name alone, so any of them will do.)
 * `everyOne` = the products were chosen: the picture has to show all of them.
 */
export function sceneFor(slot: PhotoSlot, subject: string, available = 0, everyOne = false): Scene {
  const scenes = slot === "clip" ? clipScenes(subject) : (SLOT_RULES[slot] || SLOT_RULES.pageHero).scenes;
  if (available === 0) return pickOne(scenes);
  const enough = scenes.filter((scene) => scene.products <= available);
  const most = Math.max(0, ...enough.map((scene) => scene.products));
  if (enough.length) return pickOne(everyOne ? enough.filter((scene) => scene.products === most) : enough);
  return scenes.reduce((least, scene) => (scene.products < least.products ? scene : least));
}

/** A banner's clip: one model with one product, because movement on a person shows it far better than a row of pieces. */
function clipScenes(subject: string): Scene[] {
  if (canHang(subject) && /walk|تمشي|مشي/i.test(subject)) {
    return [shows(1, "a model wearing the piece, full length from head to toe, facing the camera and about to walk",
      "She walks slowly and gracefully towards the camera, four or five unhurried steps like a runway walk, the fabric flowing naturally with each step, then slows to a stop and looks at the camera with a soft smile. The camera stays still and level, and she is always whole in the picture.", true)];
  }
  if (canHang(subject)) {
    return [
      shows(1, "a model wearing the piece, full length from head to toe, standing and facing the camera", "She turns slowly a quarter turn so that the cut and the fabric show, and turns back to where she began with a soft smile."),
      shows(1, "a model wearing the piece, three-quarter length, calm and confident", "She gently smooths the fabric with one hand and shifts her weight, the fabric moves softly, and she comes back to where she began."),
    ];
  }
  if (/bag|clutch|purse|wallet|حقيب|شنط|كلتش|محفظ/i.test(subject)) {
    return [shows(1, "a model holding the bag at her side, seen from shoulder to knee", "She turns the bag slowly a little towards the camera, so that its shape, handle and clasp show clearly, and back again.")];
  }
  if (/shoe|heel|boot|sneaker|sandal|flat|loafer|حذاء|أحذية|شوز|كعب|بوت|صندل|سنيكر/i.test(subject)) {
    return [shows(1, "a model's legs from the knee down, standing side-on and wearing the pair, one foot half a step ahead", "She slowly lifts the heel of the front foot, turns the foot a little so that the shoe catches the light, and sets it down again exactly where it was. Nothing above her knees comes into the picture.")];
  }
  return [shows(1, "a model seen from the shoulders to the hips, wearing the piece over a plain, simple outfit", "She turns slowly a little to one side so that the piece catches the light, and turns back to where she began.")];
}

/** Things that are worn on the body hang on a hanger; shoes, belts, bags and jewellery never do. */
const HANGS_RE =
  /dress|abaya|gown|blouse|shirt|blazer|jacket|coat|cardigan|sweater|knit|top\b|tunic|skirt|pants|trouser|jeans|suit|\bsets?\b|outfit|cloth|kaftan|jumpsuit|فستان|فساتين|عباي|عباء|بلوز|قميص|قمصان|بليزر|جاكيت|معطف|تنور|بنطل|بناطيل|طقم|أطقم|ملابس/i;
const NEVER_HANGS_RE =
  /shoe|heel|boot|sneaker|sandal|ballerina|accessor|perfume|flat\b|loafer|slipper|belt|bag|clutch|purse|wallet|jewel|necklace|earring|bracelet|ring\b|watch|scarf pin|sunglass|حذاء|أحذية|شوز|كعب|جزم|بوت|بسطار|صندل|باليرينا|سنيكرز|قشاط|أقشطة|قشط|حزام|حقيب|شنط|كلتش|إكسسوار|اكسسوار|مجوهر|نظار/i;
export function canHang(subject: string): boolean {
  if (NEVER_HANGS_RE.test(subject)) return false;
  return HANGS_RE.test(subject);
}

/** How this kind of product is presented, so nothing is shown in a way that makes no sense. */
export function displayRule(subject: string): string {
  if (canHang(subject)) {
    return "Garments may hang on a slim gold hanger (no rail or pole), be worn by a model, or be neatly folded.";
  }
  return "Never use a hanger, hook, rail or mannequin for this product — hangers are only for garments. Shoes and boots stand on the surface, seen from the side. Belts are neatly coiled or laid flat. Bags stand upright on the surface. Jewellery and small accessories lie flat on the surface.";
}

/** Full prompt for one storefront photo slot. `shown` = how many of the shop's own products are attached. */
export function buildThemedPrompt(slot: PhotoSlot, subject: string, scene: Scene = sceneFor(slot, subject), shown = 0): string {
  const rules = SLOT_RULES[slot] || SLOT_RULES.pageHero;
  return `Create one photograph for a women's fashion web store, Lucerne Boutique.

Subject: ${subject}
Show it as: ${scene.idea}${shown ? ", seen from the same side as in its photo" : ""}.
Presentation: ${displayRule(subject)}

${THEME_RULES(THEME_SET, shown > 0)}

Composition (important — the website crops this photo):
${rules.composition}
${shown ? REFERENCE_RULES(shown) : ""}
Generate only the image.`;
}

/** The backdrop a row of products is drawn on, so that liftOffPink can take it away. It is never seen on the site. */
const LIFT_OFF_PINK = "#E8257D";

/**
 * Prompt for a category's banner: one straight row of the category's own products on a strong pink. The pink is
 * then lifted off (see liftOffPink), so the products stand on the banner itself.
 */
export function buildProductRowPrompt(subject: string, shown = 0): string {
  const what = shown > 0
    ? `${shown === 1 ? "The attached photo shows one real product" : `The ${shown} attached photos each show one real product`} this shop sells. Re-photograph exactly ${shown === 1 ? "this product" : `these ${shown} products`} — same design, same cut, same length, same colours, same pattern, same materials${shown === 1 ? "" : " — next to each other in one row, each of them once"}. Take only the products from the photos: ignore their backgrounds, stands, floors, props, any person wearing them, and any logo, text or watermark printed over them.`
    : `Five different products: ${subject}. Each a different design and colour: nude, camel, burgundy, black, cream, with small gold details. Nothing pink.`;
  return `Create one photorealistic product photograph for a category banner of a women's fashion web store.

${what}

Rules:
- Extremely wide horizontal picture, 4 times wider than tall.
- Background: one perfectly flat, solid colour, the strong pink ${LIFT_OFF_PINK}, from edge to edge. No gradient, no texture, no floor line, no horizon, no vignette, no spotlight, no reflections, no backdrop shadows.
- ONE single straight row, never a second one above or below it, spread evenly across the whole width with a small margin at both ends, the products not touching each other and as large as the picture allows.
- ${canHang(subject) ? "Each garment hangs by itself on a slim gold hanger, seen from the front, whole, with no rail, no body and no mannequin." : `${displayRule(subject)} Each shoe is one single shoe, all seen exactly from the side with the toe pointing to the left, standing on the same invisible line.`}
- Only a small, soft contact shadow directly under what stands, in a slightly deeper pink.
- Real product photography: sharp, clean, true materials, soft even studio light. Never an illustration, icon, drawing or 3D render.
- Nothing else in the picture: no text, no logos, no watermarks, no labels, no people, no legs, no boxes.

Generate only the image.`;
}

/**
 * Lifts the products of a row off their flat pink background: what is the background's colour
 * becomes see-through, a shadow stays as a soft darker veil, and the empty space around the row is
 * cut away. The row can then stand on the banner's pink with no edge to be seen, whatever small
 * difference there is between the pink that was asked for and the one that was drawn.
 */
export async function liftOffPink(raw: Buffer): Promise<{ buffer: Buffer; ar: number }> {
  const sharp = (await import("sharp")).default;
  const { data, info } = await sharp(raw).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width;
  const H = info.height;
  // The background as it was drawn: the middle value of a ring along the four edges.
  const ring: number[][] = [[], [], []];
  const sample = (x: number, y: number) => { const i = (y * W + x) * 3; for (let c = 0; c < 3; c++) ring[c].push(data[i + c]); };
  for (let x = 0; x < W; x += 3) for (const y of [1, 4, H - 5, H - 2]) sample(x, y);
  for (let y = 0; y < H; y += 3) for (const x of [1, 4, W - 5, W - 2]) sample(x, y);
  const bg = ring.map((list) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)]);
  // Not a strong, flat pink: the picture is no use as a banner row.
  if (!(bg[0] > 165 && bg[1] < 130 && bg[0] - bg[1] > 70)) throw new Error("The background came out in the wrong colour. Please generate it again.");

  // Near the background's colour, in brightness and in tint: part of the backdrop or of a shadow on it.
  const NEAR = 20;
  const FAR = 58;
  const see = new Float32Array(W * H); // 0 = see-through, 1 = solid
  const veil = new Float32Array(W * H); // how dark a shadow is
  const light = new Float32Array(W * H); // brightness beside the backdrop's (1 = the same)
  for (let p = 0; p < W * H; p++) {
    const r = data[p * 3], g = data[p * 3 + 1], b = data[p * 3 + 2];
    // How much light is left compared with the backdrop, and what differs beyond that.
    const k = (r * bg[0] + g * bg[1] + b * bg[2]) / (bg[0] * bg[0] + bg[1] * bg[1] + bg[2] * bg[2]);
    const off = Math.max(Math.abs(r - k * bg[0]), Math.abs(g - k * bg[1]), Math.abs(b - k * bg[2]));
    light[p] = k;
    // A shadow keeps the backdrop's tint closely; a red or burgundy shoe only comes near it.
    const tint = Math.min(1, Math.max(0, k >= 0.93 ? (off - NEAR * 0.6) / (FAR * 0.45) : (off - 9) / 12));
    if (k >= 0.93 && k <= 1.12) see[p] = tint;
    else if (k > 0.55 && k < 0.93) { see[p] = tint; veil[p] = (1 - tint) * (1 - k); }
    else see[p] = 1;
  }
  // Only what is joined to the outside is background; a pink strap inside a shoe stays as it is.
  // A shadow darkens little by little, a shoe begins with a jump: the flood does not cross a jump.
  const outside = new Uint8Array(W * H);
  const stack: number[] = [];
  const push = (p: number, from: number) => {
    if (outside[p] || see[p] >= 0.55 || (light[p] < 0.93 && Math.abs(light[p] - from) > 0.045)) return;
    outside[p] = 1;
    stack.push(p);
  };
  for (let x = 0; x < W; x++) { push(x, 1); push((H - 1) * W + x, 1); }
  for (let y = 0; y < H; y++) { push(y * W, 1); push(y * W + W - 1, 1); }
  while (stack.length) {
    const p = stack.pop()!;
    const x = p % W;
    const from = light[p];
    if (x > 0) push(p - 1, from);
    if (x < W - 1) push(p + 1, from);
    if (p >= W) push(p - W, from);
    if (p < W * (H - 1)) push(p + W, from);
  }
  // Openings that show the backdrop through a shoe (between a heel and its sole, under a strap).
  const seen = new Uint8Array(W * H);
  for (let start = 0; start < W * H; start++) {
    if (outside[start] || seen[start] || see[start] >= 0.2 || light[start] < 0.9) continue;
    const area: number[] = [start];
    seen[start] = 1;
    for (let n = 0; n < area.length; n++) {
      const p = area[n];
      const x = p % W;
      for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) {
        if (q < 0 || q >= W * H || outside[q] || seen[q] || see[q] >= 0.2 || light[q] < 0.82) continue;
        seen[q] = 1;
        area.push(q);
      }
    }
    if (area.length > 40) for (const p of area) outside[p] = 1;
  }

  const out = Buffer.alloc(W * H * 4);
  let minX = W, minY = H, maxX = -1, maxY = -1;
  for (let p = 0; p < W * H; p++) {
    const x = p % W;
    const y = (p - x) / W;
    let alpha = 1;
    let rgb = [data[p * 3], data[p * 3 + 1], data[p * 3 + 2]];
    if (outside[p]) {
      alpha = see[p];
      // Take the backdrop's pink out of a half-covered edge, so no pink rim is left round a product.
      if (alpha > 0.02) rgb = rgb.map((v, c) => Math.min(255, Math.max(0, (v - (1 - alpha) * bg[c]) / alpha)));
      if (alpha <= 0.02 && veil[p] > 0.02) { alpha = Math.min(0.5, veil[p] * 0.9); rgb = [96, 0, 44]; }
    }
    out[p * 4] = rgb[0]; out[p * 4 + 1] = rgb[1]; out[p * 4 + 2] = rgb[2]; out[p * 4 + 3] = Math.round(alpha * 255);
    if (alpha > 0.35) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  }
  if (maxX - minX < W * 0.08 || maxY - minY < H * 0.1) throw new Error("No products were found in the picture. Please generate it again.");
  const pad = Math.round(H * 0.03);
  const left = Math.max(0, minX - pad);
  const top = Math.max(0, minY - pad);
  const width = Math.min(W, maxX + pad + 1) - left;
  const height = Math.min(H, maxY + pad * 3 + 1) - top; // room for the shadow under the shoes
  // Whatever is left of a shadow at the cut fades out, so no straight edge shows.
  const soft = Math.max(4, pad);
  for (let y = top; y < top + height; y++) for (let x = left; x < left + width; x++) {
    const p = y * W + x;
    if (!outside[p]) continue;
    const edge = Math.min(x - left, left + width - 1 - x, y - top, top + height - 1 - y);
    if (edge < soft) out[p * 4 + 3] = Math.round((out[p * 4 + 3] * edge) / soft);
  }
  const buffer = await sharp(out, { raw: { width: W, height: H, channels: 4 } }).extract({ left, top, width, height }).png().toBuffer();
  return { buffer, ar: Number((width / height).toFixed(3)) };
}

/* ───────────────────────────── Video generation ─────────────────────────────
   A banner's clip is made in two steps. First a still is photographed on the shop's own pink, with one of its real
   products worn or held by a model; then Gemini Omni Flash (Interactions API) brings that still to life. Asked for a
   clip in words alone, the video model invents a product; starting from the still, the product and the colours stay. */

const GEMINI_VIDEO_MODEL = process.env.GEMINI_VIDEO_MODEL || "gemini-omni-1.1-flash";

export async function generateBannerClip(subject: string, products: InlinePhoto[] = []): Promise<Buffer> {
  const scene = sceneFor("clip", subject, products.length);
  const shown = products.slice(0, scene.products);
  const still = await generateImageFromPrompt(subject, "landscape", buildThemedPrompt("clip", subject, scene, shown.length), shown, slotRatio("clip"));
  return animatePhoto(still.buffer, scene.motion || STILL_LIFE, scene.leads);
}

/** How a photo that already stands on the site moves: what is in it stays, and the set comes to life. */
const STILL_LIFE = "Everyone and everything in it stays in place and moves only a very little: fabric stirs as in a soft breeze, and a soft light passes slowly across the products.";

/** A clip of a photo that already stands on the site, so the two are one and the same picture. */
export async function animateSitePhoto(url: string): Promise<Buffer> {
  return animatePhoto(Buffer.from((await fetchAsBase64(url)).data, "base64"), STILL_LIFE);
}

/** `leads`: the clip ends elsewhere than it began. Otherwise its last picture is its first, so it plays on with no jump. */
async function animatePhoto(picture: Buffer, motion: string, leads = false): Promise<Buffer> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err: any = new Error("GEMINI_API_KEY is not configured. Add it in Secrets.");
    err.noKey = true;
    throw err;
  }
  const sharp = (await import("sharp")).default;
  const photo = await sharp(picture).resize(1280, 720, { fit: "cover" }).jpeg({ quality: 95 }).toBuffer();
  const input = [
    { type: "image", data: photo.toString("base64"), mime_type: "image/jpeg" },
    {
      type: "text",
      text: `[# Sources <FIRST_FRAME>@Image1${leads ? "" : " <LAST_FRAME>@Image1"}]
Bring this exact photo to life as one short, smooth, silent clip for the banner of a women's fashion web store. ${motion}
Keep everything else exactly as in the photo for the whole clip: the product with its cut, colours, pattern and details, the person's face and hair, the pink of the set and the light. Slow, calm and elegant, like a fashion campaign; real footage, never animation. No cuts, no camera shake, no zoom, no new people or objects, no text, no voice, no music.
Use this image as the first frame${leads ? "" : " and the last frame"}.`,
    },
  ];

  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      model: GEMINI_VIDEO_MODEL,
      input,
      generation_config: { video_config: { task: "image_to_video" } },
      background: false,
      store: false,
      stream: false,
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    await stopWithoutCredit(res.status, text);
    const isRateLimit = res.status === 429 || /quota|rate limit/i.test(text);
    throw new Error(
      isRateLimit
        ? "Gemini rate limit / quota reached. Wait a minute and try again."
        : `Gemini video generation failed (${res.status}): ${text.slice(0, 300)}`,
    );
  }
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("Gemini returned an unreadable answer for the video.");
  }
  const steps: any[] = Array.isArray(json?.steps) ? json.steps : [];
  const contents: any[] = [
    ...steps.filter((st) => st?.type === "model_output").flatMap((st) => st?.content || []),
    ...(Array.isArray(json?.outputs) ? json.outputs : []),
  ];
  const video = contents.find((c) => c?.type === "video");
  if (video?.data) return Buffer.from(video.data, "base64");
  if (video?.uri) {
    const dl = await fetch(video.uri, { headers: { "x-goog-api-key": apiKey } });
    if (!dl.ok) throw new Error(`Could not download the generated video (${dl.status}).`);
    return Buffer.from(await dl.arrayBuffer());
  }
  throw new Error(`Gemini did not return a video${json?.status ? ` (status: ${json.status})` : ""}.`);
}
