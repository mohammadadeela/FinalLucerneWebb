import { copyText } from "@/lib/copy-text";
import { Fragment, memo, useState, useRef, useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useQuery } from "@tanstack/react-query";
import { tx, useLanguage } from "@/i18n";
import { COLOR_FAMILIES, isColorNamed, nameOfColorCode, resolveColorFamily, type ColorMember } from "@/lib/colorFamilies";
import { ColorFilterChips } from "@/components/admin/ColorFilterChips";
import { SizeStrip, toNextCell } from "@/components/admin/SizeStrip";
import { typedAmount } from "@/lib/typedAmount";
import { counted } from "@/lib/counted";
import {
  Info,
  CloudUpload,
  Download,
  Upload,
  CheckSquare,
  Square,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Loader2,
  ImageIcon,
  Wand2,
  Package,
  RefreshCw,
  AlertCircle,
  Check,
  X,
  Plus,
  Key,
  Hash,
  Trash2,
  Bot,
  Copy,
  Link2,
  Unlink,
  Layers,
  Film,
  Play,
  Images,
  ZoomIn,
} from "lucide-react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ToastAction } from "@/components/ui/toast";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { cn, optimizeCloudinaryUrl } from "@/lib/utils";
import { R2MediaUploader } from "@/components/admin/R2MediaUploader";
import { useDraftState } from "@/lib/adminDraft";
import { r2BulkDraft } from "@/lib/r2BulkDraft";
import { FullCostIls } from "@/components/admin/SuggestedPrice";
import { VideoPreviewDialog } from "@/components/admin/R2VideoPicker";
import { parseCostUsd, suggestedPriceIls } from "@shared/pricing";
import { normalizeAiNames } from "@shared/productNames";

/* ─── Types ─── */
interface SizeRow { size: string; qty: number }
interface ColorVariant {
  name: string;
  colorCode: string;
  colorTags: string[];
  sizeRows: SizeRow[];
  newSizeName: string;
  mainImage?: string;
}
interface GeneratedProduct {
  imageUrl: string;
  name: string;
  nameAr: string;
  /** English name and description for the English shop (written by the AI, editable). */
  nameEn?: string;
  descriptionEn?: string;
  description: string;
  price: string;
  /** What one piece is bought for, in dollars (optional). The selling price is suggested from it. */
  costPrice?: string;
  categoryId: string;
  subcategoryId: string;
  isFeatured: boolean;
  isNewArrival: boolean;
  isBestSeller: boolean;
  variants: ColorVariant[];
  aiGenerated: boolean;
  styleKey?: string;
  extraImages?: string[];
  videoUrl?: string;
}

/**
 * One AI run, saved as it goes: the photos asked for, the ones already answered, and their
 * results. A run stopped half way (the page was left, the browser dropped it) goes on with
 * the photos not answered yet; answered photos are never paid for twice.
 */
interface AiRun {
  urls: string[];
  done: string[];
  raw: GeneratedProduct[];
  autoGroup: boolean;
}

/* The AI run keeps going while the admin is on another page; a page that comes back sees it. */
let aiLoopActive = false;
const aiLoopListeners = new Set<() => void>();
function setAiLoopActive(on: boolean) {
  aiLoopActive = on;
  aiLoopListeners.forEach((listener) => listener());
}
function useAiLoopActive(): boolean {
  return useSyncExternalStore(
    (listener) => {
      aiLoopListeners.add(listener);
      return () => aiLoopListeners.delete(listener);
    },
    () => aiLoopActive,
    () => false,
  );
}

/** Resolves once the page is in front and online again (a phone browser that was left). */
function waitForConnection(): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (document.visibilityState === "visible" && navigator.onLine !== false) {
        document.removeEventListener("visibilitychange", check);
        window.removeEventListener("online", check);
        clearInterval(timer);
        setTimeout(resolve, 1500);
      }
    };
    const timer = setInterval(check, 5000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    check();
  });
}

/* ─── Constants ─── */
const STEPS = [
  { id: 1, label: "Browse", labelAr: "الصور", icon: ImageIcon },
  { id: 2, label: "Select", labelAr: "الاختيار", icon: CheckSquare },
  { id: 3, label: "AI Generate", labelAr: "تعبئة تلقائية", icon: Wand2 },
  { id: 4, label: "Publish", labelAr: "النشر", icon: Package },
];
const CLOTHES_SIZES = ["XS", "S", "M", "L", "XL", "XXL"];
const SHOES_SIZES   = ["35", "36", "37", "38", "39", "40", "41", "42", "43"];

/** Extract the stable public-id key from any legacy Cloudinary URL by stripping:
 *  - transformation segments (e.g. f_auto,q_auto / w_400 / so_0)
 *  - version segments (v followed by digits only, e.g. v1780234551)
 *  so URLs stored with/without transforms or version still compare equal. */
function legacyCloudinaryKey(url: string): string {
  if (!url) return "";
  const i = url.indexOf("/upload/");
  if (i === -1) return url;
  return url.slice(i + 8)
    .replace(/\?.*$/, "")
    .split("/")
    .filter(seg =>
      seg.length > 0 &&
      !/,/.test(seg) &&              // comma-separated transforms e.g. f_auto,q_auto
      !/^v\d+$/.test(seg) &&         // version segment e.g. v1780234551
      !/^[a-z]{1,4}_[a-z0-9]/.test(seg)   // named transform e.g. f_auto w_400 so_0 (always lowercase)
    )
    .join("/");
}

/** Same as cloudinaryKey but also strips the file extension, matching the
 *  publicId format used by the legacy Cloudinary rollback API (no extension). */
function mediaPublicId(url: string): string {
  if (!url) return "";

  try {
    const parsed = new URL(url);
    if (parsed.hostname === "media.lucerne-boutique.com") {
      const parts = parsed.pathname.split("/").filter(Boolean);
      if (parts.length >= 3 && parts[0] === "media" && (parts[1] === "images" || parts[1] === "videos")) {
        return parts.slice(0, 3).join("/");
      }
      return parts.join("/");
    }
  } catch {}

  // Emergency rollback compatibility for legacy Cloudinary URLs.
  return legacyCloudinaryKey(url).replace(/\.[^/.]+$/, "");
}

function buildKitPrompt(exampleFile: string): string {
  return `You are a fashion product data generator for a women's boutique.

The ZIP contains product photos and template.json.

IMPORTANT:
template.json already contains the EXACT live Cloudflare R2 URL for each image.
Do NOT rebuild, rewrite, shorten, transform, or guess any media URL.
Do NOT change mainImage or any existing media URL.
Match every photo to its template entry using imageFile.

Example image file:
${exampleFile}

Fill only the product information requested by the template, including name, nameAr, description, colors, and styleKey.
Keep all existing media URLs and store settings unchanged.
Return valid JSON only using the same template structure.`;
}

/* ─── Helpers ─── */
function formatEta(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem ? `${m}m ${rem}s` : `${m}m`;
}
/** It can go to the shop: it has a name and a price. */
const isReady = (p: { name: string; price: string }) => Boolean(p.name.trim()) && Number(p.price) > 0;
function catLabel(c: any) { return c.nameAr ? `${c.name} / ${c.nameAr}` : c.name; }
function subLabel(s: any) { return s.nameAr ? `${s.name} / ${s.nameAr}` : s.name; }
function isLight(hex: string) {
  const r = parseInt(hex.slice(1,3),16);
  const g = parseInt(hex.slice(3,5),16);
  const b = parseInt(hex.slice(5,7),16);
  return (r*299+g*587+b*114)/1000 > 200;
}
// Match Add Product's existing presets exactly (Products.tsx/getDefaultSizes).
// Categories 5+ (bags, accessories, etc.) have no default inventory sizes.
function defaultSizeRows(catId: string | number): SizeRow[] {
  const id = Number(catId);
  if (id === 4) return [
    { size: "36", qty: 1 }, { size: "37", qty: 2 }, { size: "38", qty: 2 },
    { size: "39", qty: 2 }, { size: "40", qty: 1 },
  ];
  if ([1, 2, 3].includes(id)) return [
    { size: "S", qty: 2 }, { size: "M", qty: 2 }, { size: "L", qty: 2 },
  ];
  return [];
}
function copySizeRows(rows: SizeRow[]): SizeRow[] {
  return rows.map(({ size, qty }) => ({ size, qty }));
}
function makeVariant(hex = "#000000", catId: string | number = "", sizeTemplate?: SizeRow[], colorName?: string): ColorVariant {
  // The colour's name decides its filter family first (بني → Brown, بيج → Neutral),
  // then its hue; this is what the customer colour filter reads.
  const family = resolveColorFamily(hex, colorName);
  return {
    name: (colorName && colorName.trim()) || nameOfColorCode(hex, "ar"),
    colorCode: hex,
    colorTags: family ? [family.key] : [],
    sizeRows: copySizeRows(sizeTemplate ?? defaultSizeRows(catId)),
    newSizeName: "",
  };
}
function getQuickSizes(catId: string): string[] {
  const id = Number(catId);
  return id === 4 ? SHOES_SIZES : CLOTHES_SIZES;
}

/** Editable size template for this bulk-import batch, not a change to live inventory. */
function CategorySizeEditor({
  categoryId, rows, onChange, onReset,
}: {
  categoryId: string;
  rows: SizeRow[];
  onChange: (rows: SizeRow[]) => void;
  onReset: () => void;
}) {
  const [customSize, setCustomSize] = useState("");
  if (!categoryId) return null;

  const availableSizes = getQuickSizes(categoryId).filter(
    size => !rows.some(row => row.size === size),
  );
  const addSize = (name: string) => {
    const size = name.trim().toUpperCase();
    if (!size || rows.some(row => row.size.toUpperCase() === size)) return;
    onChange([...rows, { size, qty: 1 }]);
    setCustomSize("");
  };

  return (
    <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-3" data-testid="bulk-category-size-presets">
      <div className="flex items-start justify-between gap-2">
        <div>
          <Label className="text-sm font-semibold">Default Sizes &amp; Quantities</Label>
          <p className="text-xs text-muted-foreground mt-1">
            These sizes and quantities will be added to every generated product color. You can still edit individual products later.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" className="h-7 text-xs shrink-0" onClick={onReset}>
          <RefreshCw className="w-3 h-3 me-1" /> Defaults
        </Button>
      </div>
      {rows.length ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {rows.map((row, i) => (
            <div key={row.size} className="flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1.5">
              <span className="text-xs font-semibold min-w-7">{row.size}</span>
              <Input
                type="number" min={0} step={1} inputMode="numeric"
                aria-label={`Quantity for size ${row.size}`}
                value={row.qty}
                onChange={e => onChange(rows.map((r, j) =>
                  j === i ? { ...r, qty: Math.max(0, Math.floor(Number(e.target.value) || 0)) } : r,
                ))}
                className="h-8 min-w-0 w-full text-center text-xs"
              />
              <button type="button" onClick={() => onChange(rows.filter((_, j) => j !== i))}
                title={`Remove size ${row.size}`} aria-label={`Remove size ${row.size}`}
                className="shrink-0 rounded p-1 text-muted-foreground hover:text-destructive hover:bg-destructive/10">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          No default sizes for this category in Add Product. Add sizes below if this product needs them.
        </p>
      )}
      {availableSizes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground me-1">Add sizes:</span>
          {availableSizes.map(size => (
            <button key={size} type="button" onClick={() => addSize(size)}
              className="rounded border border-border bg-background px-2.5 py-1 text-xs hover:border-primary hover:text-primary">
              +{size}
            </button>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <Input
          value={customSize} onChange={e => setCustomSize(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addSize(customSize); } }}
          placeholder="Custom size (e.g. ONE SIZE)" className="h-8 flex-1 text-xs"
          aria-label="Custom size for bulk products"
        />
        <Button type="button" size="sm" variant="outline" className="h-8" disabled={!customSize.trim()} onClick={() => addSize(customSize)}>
          <Plus className="w-3.5 h-3.5 me-1" /> Add
        </Button>
      </div>
    </div>
  );
}

/* ── Same-product grouping ──────────────────────────────────────────────
   Merge photos that are clearly the SAME garment in a different colour into
   ONE product carrying several colour variants. High accuracy on purpose:
   we only merge when the AI's structural styleKey matches very strongly AND
   the products share a category — never on colour or name alone. The merged
   result still shows as editable cards before publishing, so any rare wrong
   merge can be split by hand. */
const COLOR_WORDS = new Set([
  "black","white","red","blue","green","yellow","pink","purple","orange","brown",
  "grey","gray","beige","cream","ivory","navy","gold","silver","maroon","burgundy",
  "teal","turquoise","olive","mint","coral","peach","lavender","violet","khaki",
  "tan","nude","wine","rose","light","dark","bright","pale","deep","neon","pastel",
  "color","colour","colored","coloured","shade","tone",
]);
function styleTokens(s: string): string[] {
  return (s || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !COLOR_WORDS.has(w));
}
function tokenSimilarity(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const sa = new Set(a);
  const sb = new Set(b);
  let inter = 0;
  sa.forEach((x) => { if (sb.has(x)) inter++; });
  return inter / (sa.size + sb.size - inter);
}
// Fold the colour variants + photos of `members` into the `base` product.
function mergeInto(base: GeneratedProduct, members: GeneratedProduct[]) {
  const extra: string[] = base.extraImages ? [...base.extraImages] : [];
  for (const m of members) {
    for (const v of m.variants) {
      if (!base.variants.some((bv) => bv.colorCode.toLowerCase() === v.colorCode.toLowerCase())) {
        base.variants.push(v);
      }
    }
    extra.push(m.imageUrl);
  }
  if (extra.length) base.extraImages = extra;
}

// Apply index groups (from the AI visual grouping pass) to the product list.
// Each group's first index becomes the product; the rest fold into it.
// A real product rarely ships in more than ~10 colors. An AI cluster bigger than
// this almost certainly means the model over-merged distinct products.
const MAX_AI_GROUP = 10;

function applyGroups(items: GeneratedProduct[], groups: number[][], trusted = false): GeneratedProduct[] {
  // Safety gate: refuse oversized AI clusters and keep those photos separate
  // instead of collapsing distinct products. `trusted` groups (admin's manual
  // links, or already-guarded AI groups) bypass the gate — they're explicit.
  const out: GeneratedProduct[] = [];
  const taken = new Set<number>();
  for (const g of groups) {
    let valid = g.filter((i) => Number.isInteger(i) && i >= 0 && i < items.length && !taken.has(i));
    if (!valid.length) continue;
    if (!trusted && valid.length > MAX_AI_GROUP) {
      // Suspicious over-merge → treat every member as its own product.
      valid.forEach((i) => { taken.add(i); out.push(items[i]); });
      continue;
    }
    valid.forEach((i) => taken.add(i));
    const base = items[valid[0]];
    const members = valid.slice(1).map((i) => items[i]);
    if (members.length) mergeInto(base, members);
    out.push(base);
  }
  // Safety net: any item the AI never mentioned stays on its own.
  for (let i = 0; i < items.length; i++) if (!taken.has(i)) out.push(items[i]);
  return out;
}

// Merge several index-group sets (e.g. manual links + AI visual groups) into one
// consistent set of components via union-find, so both sources are honored.
function combineIndexGroups(n: number, sources: number[][][]): number[][] {
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const union = (a: number, b: number) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; };
  for (const groups of sources)
    for (const g of groups)
      for (let k = 1; k < g.length; k++)
        if (g[0] >= 0 && g[0] < n && g[k] >= 0 && g[k] < n) union(g[0], g[k]);
  const byRoot = new Map<number, number[]>();
  for (let i = 0; i < n; i++) { const r = find(i); if (!byRoot.has(r)) byRoot.set(r, []); byRoot.get(r)!.push(i); }
  return Array.from(byRoot.values());
}

// A distinct, stable color per manual group id (for the thumbnail badges).
function groupColor(id: number): string { return `hsl(${(id * 67) % 360} 72% 45%)`; }

// ── Problem 2: Multi-color caption helpers ──────────────────────────────────
const ARABIC_COLOR_WORDS = [
  // Basic colors
  "أحمر","أسود","أبيض","أزرق","أخضر","أصفر","وردي","بنفسجي","برتقالي",
  "بيج","رمادي","ذهبي","فضي","بني","زيتي","كحلي","تركواز","كريمي",
  // Extended fashion colors
  "خمري","عنابي","نيلي","قرمزي","مشمشي","فيروزي","ليلكي","بلاتيني",
  "نحاسي","برونزي","خردلي","زهري","سلمون","فحمي","ترابي","سماوي",
  "رصاصي","قهوي","توتي","عقيقي","لبني","قرنفلي","ليموني","موف",
  "مارون","لافندر","بيرل","شامبين","أوف وايت","أوف-وايت","تيفاني",
  "صدئ","خوخي","أرجواني","نعناعي","كاراميل","شوكولاتي","طوبي","دموي",
];
function extractArabicColors(text: string): string[] {
  return ARABIC_COLOR_WORDS.filter(c => text.includes(c));
}
function stripArabicColors(text: string): string {
  // Sort longest first so compound words like "أوف وايت" are removed before "أبيض"
  const sorted = [...ARABIC_COLOR_WORDS].sort((a, b) => b.length - a.length);
  let result = text || "";
  for (const c of sorted) result = result.split(c).join("");
  return result.replace(/\s{2,}/g, " ").trim();
}
function injectColorsAfterNWords(text: string, colors: string[], n = 12): string {
  if (!colors.length || !text) return text;
  const words = text.split(/\s+/);
  const phrase = `متوفر باللون ${colors.join(" و")}`;
  if (words.length <= n) return text + " " + phrase;
  words.splice(n, 0, phrase);
  return words.join(" ");
}
function applyMultiColorFix(products: GeneratedProduct[]): GeneratedProduct[] {
  return products.map(p => {
    if (p.variants.length < 2) return p;
    // Collect colors from variant names AND from the product name itself
    const allColors: string[] = [];
    const scanTargets = [
      ...p.variants.map(v => v.name || ""),
      p.name || "",
      p.nameAr || "",
    ];
    for (const text of scanTargets) {
      for (const c of extractArabicColors(text)) {
        if (!allColors.includes(c)) allColors.push(c);
      }
    }
    // Always strip colors from name/nameAr for multi-variant products;
    // only inject color list into description when we found actual colors.
    const stripped = {
      ...p,
      name: stripArabicColors(p.name),
      nameAr: stripArabicColors(p.nameAr),
    };
    if (!allColors.length) return stripped;
    return {
      ...stripped,
      description: injectColorsAfterNWords(p.description, allColors),
    };
  });
}

// Text-only fallback grouping (used when the visual pass is unavailable).
// Merges only on the AI's structural styleKey — never on name — to stay safe.
function groupSameProducts(items: GeneratedProduct[]): GeneratedProduct[] {
  const SIM_THRESHOLD = 0.85; // strict — avoids merging different products
  const MIN_TOKENS = 4;       // need enough structural signal to be confident
  const used = new Array(items.length).fill(false);
  const out: GeneratedProduct[] = [];

  for (let i = 0; i < items.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const base = items[i];
    const baseTokens = styleTokens(base.styleKey || "");
    out.push(base);
    // Not enough structural signal → keep this product on its own.
    if (!base.aiGenerated || !base.styleKey || baseTokens.length < MIN_TOKENS) continue;

    const members: GeneratedProduct[] = [];
    for (let j = i + 1; j < items.length; j++) {
      if (used[j]) continue;
      const cand = items[j];
      if (!cand.aiGenerated || !cand.styleKey) continue;
      if (String(cand.categoryId) !== String(base.categoryId)) continue;
      const candTokens = styleTokens(cand.styleKey || "");
      if (candTokens.length < MIN_TOKENS) continue;
      if (tokenSimilarity(baseTokens, candTokens) < SIM_THRESHOLD) continue;
      used[j] = true;
      members.push(cand);
    }
    if (members.length) mergeInto(base, members);
  }
  return out;
}

/* ══════════════════════════════════════════════
   MediaPickerDialog — attach EXTRA photos + a video to a product.
   Added AFTER AI generation, so these never reach the AI (no token cost).
   ══════════════════════════════════════════════ */
interface CloudImage { publicId: string; url: string; fullUrl: string; }
interface CloudVideo { publicId: string; url: string; poster: string; duration?: number | null; }

function MediaPickerDialog({
  open, onOpenChange, mainImage, initialPhotos, initialVideo, onSave,
  usedImageUrls, usedVideoUrls,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  mainImage: string;
  initialPhotos: string[];
  initialVideo?: string;
  onSave: (photos: string[], video: string | undefined) => void;
  usedImageUrls?: Set<string>;
  usedVideoUrls?: Set<string>;
}) {
  const { toast } = useToast();
  const [images, setImages] = useState<CloudImage[]>([]);
  const [videos, setVideos] = useState<CloudVideo[]>([]);
  const [loadingImg, setLoadingImg] = useState(false);
  const [loadingVid, setLoadingVid] = useState(false);
  const [nextCursorImg, setNextCursorImg] = useState<string | null>(null);
  const [nextCursorVid, setNextCursorVid] = useState<string | null>(null);
  const [photos, setPhotos] = useState<string[]>(initialPhotos);
  const [video, setVideo] = useState<string | undefined>(initialVideo);
  const [preview, setPreview] = useState<CloudVideo | null>(null);

  const fetchImages = useCallback((append = false, cursor?: string | null) => {
    setLoadingImg(true);
    const p = new URLSearchParams({ max_results: "100" });
    if (cursor) p.set("next_cursor", cursor);
    fetch(`/api/admin/r2/images?${p}`)
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then(d => {
        setImages(prev => append ? [...prev, ...(d.resources || [])] : (d.resources || []));
        setNextCursorImg(d.nextCursor || null);
      })
      .catch(() => toast({ title: "Failed to load photos", variant: "destructive" }))
      .finally(() => setLoadingImg(false));
  }, []);

  const fetchVideos = useCallback((append = false, cursor?: string | null) => {
    setLoadingVid(true);
    const p = new URLSearchParams({ max_results: "100" });
    if (cursor) p.set("next_cursor", cursor);
    fetch(`/api/admin/r2/videos?${p}`)
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then(d => {
        setVideos(prev => append ? [...prev, ...(d.resources || [])] : (d.resources || []));
        setNextCursorVid(d.nextCursor || null);
      })
      .catch(() => toast({ title: "Failed to load videos", variant: "destructive" }))
      .finally(() => setLoadingVid(false));
  }, []);

  useEffect(() => {
    if (open) { setPhotos(initialPhotos.filter(u => u !== mainImage)); setVideo(initialVideo); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (!images.length) fetchImages();
    if (!videos.length) fetchVideos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const togglePhoto = (url: string) =>
    setPhotos(prev => prev.includes(url) ? prev.filter(u => u !== url) : [...prev, url]);

  const fmtDur = (s?: number | null) => {
    if (!s) return null;
    const m = Math.floor(s / 60); const sec = Math.round(s % 60);
    return `${m}:${String(sec).padStart(2, "0")}`;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Images className="w-4 h-4" /> Extra media
            <Badge variant="secondary" className="text-[10px] font-normal">Not sent to AI</Badge>
          </DialogTitle>
        </DialogHeader>
        <Tabs defaultValue="photos" className="flex-1 flex flex-col min-h-0">
          <TabsList className="self-start">
            <TabsTrigger value="photos">
              <ImageIcon className="w-3.5 h-3.5 me-1.5" /> Photos{photos.length ? ` (${photos.length})` : ""}
            </TabsTrigger>
            <TabsTrigger value="video">
              <Film className="w-3.5 h-3.5 me-1.5" /> Video{video ? " (1)" : ""}
            </TabsTrigger>
          </TabsList>

          {/* Photos tab */}
          <TabsContent value="photos" className="flex-1 overflow-y-auto mt-3">
            {loadingImg ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground">
                <Loader2 className="w-5 h-5 animate-spin me-2" /> Loading photos…
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
                {images.map(img => {
                  const sel = photos.includes(img.fullUrl);
                  const mainPublicId = mediaPublicId(mainImage || "");
                  const isMain = !!mainPublicId && img.publicId === mainPublicId;
                  const inUse = !isMain && !!(usedImageUrls?.has(img.publicId) || usedImageUrls?.has(mediaPublicId(img.fullUrl)));
                  return (
                    <button key={img.publicId} type="button"
                      onClick={() => !isMain && togglePhoto(img.fullUrl)}
                      className={cn(
                        "relative aspect-square rounded-lg overflow-hidden border-2 transition-all",
                        isMain ? "border-violet-500 opacity-60 cursor-default"
                          : sel ? "border-emerald-500 ring-2 ring-emerald-500/30"
                          : "border-transparent hover:border-border",
                      )}>
                      <img src={img.url} alt="" className="w-full h-full object-cover" loading="lazy" />
                      {isMain && <span className="absolute bottom-1 left-1 text-[9px] bg-violet-600 text-white px-1 rounded">Main · AI</span>}
                      {inUse && !sel && (
                        <span className="absolute bottom-1 left-1 text-[9px] bg-amber-500 text-white px-1 rounded leading-tight">In use</span>
                      )}
                      {sel && !isMain && (
                        <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                    </button>
                  );
                })}
                {!images.length && !loadingImg && (
                  <div className="col-span-full text-center text-sm text-muted-foreground py-8">No photos found in your library.</div>
                )}
              </div>
            )}
            {nextCursorImg && (
              <div className="flex justify-center pt-3">
                <Button variant="outline" size="sm" onClick={() => fetchImages(true, nextCursorImg)} disabled={loadingImg}>
                  {loadingImg ? <Loader2 className="w-3.5 h-3.5 animate-spin me-1.5" /> : null}
                  Load more photos
                </Button>
              </div>
            )}
          </TabsContent>

          {/* Video tab */}
          <TabsContent value="video" className="flex-1 overflow-y-auto mt-3">
            <p className="text-[11px] text-muted-foreground mb-2">Click a video to choose it · press ▶ to watch it first.</p>
            {loadingVid ? (
              <div className="flex items-center justify-center py-12 text-muted-foreground">
                <Loader2 className="w-5 h-5 animate-spin me-2" /> Loading videos…
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                {video && (
                  <button type="button" onClick={() => setVideo(undefined)}
                    className="relative aspect-video rounded-lg overflow-hidden border-2 border-dashed border-red-400/60 flex flex-col items-center justify-center text-red-500 text-xs gap-1 hover:bg-red-500/5">
                    <X className="w-4 h-4" /> Remove
                  </button>
                )}
                {videos.map(v => {
                  const sel = v.url === video;
                  const inUse = !!(usedVideoUrls?.has(v.publicId) || usedVideoUrls?.has(mediaPublicId(v.url)));
                  return (
                    <div key={v.publicId}
                      className={cn(
                        "relative aspect-video rounded-lg overflow-hidden border-2 transition-all bg-black",
                        sel ? "border-emerald-500 ring-2 ring-emerald-500/30" : "border-transparent hover:border-border",
                      )}>
                      {/* The picture chooses the video; the play button next to it only watches it. */}
                      <button type="button" aria-label="Choose video"
                        onClick={() => setVideo(sel ? undefined : v.url)}
                        className="absolute inset-0 w-full h-full">
                        <img src={v.poster} alt="" className="w-full h-full object-cover opacity-90" loading="lazy" />
                      </button>
                      <button type="button" title="Play" aria-label="Play video"
                        onClick={() => setPreview(v)}
                        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/60 hover:bg-black/80 hover:scale-110 transition-transform flex items-center justify-center"
                        data-testid={`button-bulk-play-video-${v.publicId}`}>
                        <Play className="w-4 h-4 text-white fill-white" />
                      </button>
                      {fmtDur(v.duration) && (
                        <span className="pointer-events-none absolute bottom-1 right-1 text-[9px] bg-black/70 text-white px-1 rounded">{fmtDur(v.duration)}</span>
                      )}
                      {inUse && !sel && (
                        <span className="pointer-events-none absolute bottom-1 left-1 text-[9px] bg-amber-500 text-white px-1 rounded leading-tight">In use</span>
                      )}
                      {sel && (
                        <span className="pointer-events-none absolute top-1 right-1 w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                    </div>
                  );
                })}
                {!videos.length && !loadingVid && (
                  <div className="col-span-full text-center text-sm text-muted-foreground py-8">
                    No videos found. Upload a video from the product editor first, then it appears here.
                  </div>
                )}
              </div>
            )}
            {nextCursorVid && (
              <div className="flex justify-center pt-3">
                <Button variant="outline" size="sm" onClick={() => fetchVideos(true, nextCursorVid)} disabled={loadingVid}>
                  {loadingVid ? <Loader2 className="w-3.5 h-3.5 animate-spin me-1.5" /> : null}
                  Load more videos
                </Button>
              </div>
            )}
          </TabsContent>
        </Tabs>
        <DialogFooter className="border-t pt-3">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={() => { onSave(photos.filter(u => u !== mainImage), video); onOpenChange(false); }}>
            <Check className="w-4 h-4 me-1.5" /> Attach media
          </Button>
        </DialogFooter>
        <VideoPreviewDialog video={preview} onClose={() => setPreview(null)} />
      </DialogContent>
    </Dialog>
  );
}

/* ══════════════════════════════════════════════
   Lightbox — full-screen preview of the whole photo library.
   Click the dark backdrop (anything else) to close.
   ══════════════════════════════════════════════ */
function Lightbox({ images, index, setIndex, onClose }: {
  images: any[];
  index: number;
  setIndex: (i: number) => void;
  onClose: () => void;
}) {
  const go = useCallback((dir: number) => {
    if (!images.length) return;
    setIndex((index + dir + images.length) % images.length);
  }, [index, images.length, setIndex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, onClose]);

  const img = images[index];
  if (!img) return null;

  return (
    <div onClick={onClose}
      className="fixed inset-0 z-[120] bg-black/90 backdrop-blur-sm flex flex-col animate-in fade-in duration-150">
      {/* Top bar */}
      <div className="flex items-center justify-between px-4 py-3 text-white" onClick={e => e.stopPropagation()}>
        <span className="text-sm font-medium tabular-nums bg-white/10 rounded-full px-3 py-1">
          {index + 1} / {images.length}
        </span>
        <button onClick={onClose}
          className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/25 flex items-center justify-center transition-colors">
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Main image */}
      <div className="flex-1 flex items-center justify-center px-2 sm:px-4 min-h-0 relative">
        {images.length > 1 && (
          <button onClick={e => { e.stopPropagation(); go(-1); }}
            className="absolute left-2 sm:left-6 z-10 w-11 h-11 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center transition-colors">
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}
        <img src={img.fullUrl || img.url} alt="" onClick={e => e.stopPropagation()}
          className="max-h-full max-w-full object-contain rounded-xl shadow-2xl select-none" />
        {images.length > 1 && (
          <button onClick={e => { e.stopPropagation(); go(1); }}
            className="absolute right-2 sm:right-6 z-10 w-11 h-11 rounded-full bg-white/10 hover:bg-white/25 text-white flex items-center justify-center transition-colors">
            <ChevronRight className="w-6 h-6" />
          </button>
        )}
      </div>

      {/* Filmstrip — every photo on one page */}
      <div className="shrink-0 overflow-x-auto px-4 py-3" onClick={e => e.stopPropagation()}>
        <div className="flex gap-2 justify-center min-w-min">
          {images.map((t, i) => (
            <button key={t.publicId ?? i} onClick={() => setIndex(i)}
              className={cn("relative w-12 h-12 sm:w-14 sm:h-14 rounded-md overflow-hidden border-2 shrink-0 transition-all",
                i === index ? "border-white scale-105 shadow-lg" : "border-transparent opacity-50 hover:opacity-100")}>
              <img src={t.url} alt="" className="w-full h-full object-cover" loading="lazy" />
            </button>
          ))}
        </div>
      </div>

      <p className="text-center text-white/45 text-[11px] pb-3 select-none" onClick={e => e.stopPropagation()}>
        Click anywhere outside to close · ← → to browse · Esc
      </p>
    </div>
  );
}

/** Every photo that already has a product card here (its AI work is done and saved). */
const photosWithCards = (list: GeneratedProduct[]) =>
  new Set(list.flatMap(p => [p.imageUrl, ...p.variants.map(v => v.mainImage || ""), ...(p.extraImages || [])]).filter(Boolean));
/** «3 منتجات»; after a verb («تم حذف…») two of them are «منتجين». */
const countOfProducts = (n: number, after = false) =>
  tx(n > 10 || n === 0 ? `${n} ${n ? "منتجًا" : "منتج"}` : counted(n, "منتج واحد", after ? "منتجين" : "منتجان", "منتجات"), `${n} ${n === 1 ? "product" : "products"}`);

/* ══════════════════════════════════════════════
   ProductRow — one product after the AI. What is typed for every product (how many of each
   size, and the price) is in the row; what the AI has already filled in waits under its name.
   ══════════════════════════════════════════════ */
const fieldLabel = "mb-1.5 block text-xs font-semibold text-muted-foreground";
/** The box that is ticked to choose a product (or all of them: a line in it when only some are). */
const TickBox = ({ on, some = false }: { on: boolean; some?: boolean }) => (
  <span className={cn("flex h-[1.375rem] w-[1.375rem] shrink-0 items-center justify-center rounded-md border-2 shadow-sm transition-colors", on || some ? "border-foreground bg-foreground text-background" : "border-foreground/30 bg-background/95 group-hover/tick:border-foreground")}>
    {on ? <Check className="h-3.5 w-3.5" strokeWidth={3.5} /> : some ? <span className="h-0.5 w-2.5 rounded-full bg-current" /> : null}
  </span>
);
const ProductRow = memo(function ProductRow({
  product, idx, categories, subcategories, chosen, onUpdate, onChoose, onRemove, onPhoto,
  usedImageUrls, usedVideoUrls, getSizesForCategory,
}: {
  product: GeneratedProduct;
  idx: number;
  categories: any[];
  subcategories: any[];
  chosen: boolean;
  onUpdate: (idx: number, patch: Partial<GeneratedProduct>) => void;
  /** A product is known by its photo. */
  onChoose: (imageUrl: string) => void;
  onRemove: (imageUrls: string[]) => void;
  onPhoto: (idx: number) => void;
  usedImageUrls?: Set<string>;
  usedVideoUrls?: Set<string>;
  getSizesForCategory: (catId: string | number) => SizeRow[];
}) {
  const isAr = useLanguage().language === "ar";
  const [open, setOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState<string | null>(null);
  const [mediaOpen, setMediaOpen] = useState(false);
  const [videoPreviewOpen, setVideoPreviewOpen] = useState(false);
  const noName = !product.name.trim(), noPrice = !(Number(product.price) > 0);

  const updV = (vIdx: number, patch: Partial<ColorVariant>) =>
    onUpdate(idx, { variants: product.variants.map((v, i) => i === vIdx ? { ...v, ...patch } : v) });
  const removeV = (vIdx: number) =>
    onUpdate(idx, { variants: product.variants.filter((_, i) => i !== vIdx) });
  const addVariantFromPalette = (member: ColorMember) => {
    if (product.variants.some(v => isColorNamed(v.name, member))) return;
    const family = resolveColorFamily(member.hex, member.nameEn);
    onUpdate(idx, { variants: [
      ...product.variants,
      { name: member.nameAr, colorCode: member.hex, colorTags: family ? [family.key] : [], sizeRows: getSizesForCategory(product.categoryId), newSizeName: "" },
    ] });
    setPaletteOpen(null);
  };
  const cost = parseCostUsd(product.costPrice), suggested = cost === null ? null : suggestedPriceIls(cost);
  /** Its name stands over it on a wide screen, and in it where there is less room. */
  const moneyField = (label: string, sign: string, value: string, set: (typed: string) => void, testId: string, missing = false) => (
    <label className="block min-w-0 flex-1 2xl:w-[6.75rem] 2xl:flex-none">
      <span className="mb-1 hidden text-[13px] font-bold leading-none 2xl:block">{label}</span>
      <span className={cn("flex h-11 items-center gap-1.5 rounded-xl border bg-background px-2.5 transition-colors focus-within:border-foreground lg:h-9 2xl:h-10 2xl:px-3", missing ? "border-amber-400 bg-amber-50 dark:bg-amber-950/20" : "border-border")}>
        <span className="text-xs font-semibold text-muted-foreground 2xl:hidden">{label}</span>
        <input type="text" inputMode="decimal" data-cell value={value} placeholder="0"
          onFocus={e => e.currentTarget.select()} onKeyDown={toNextCell}
          onChange={e => set(typedAmount(e.target.value))}
          aria-label={label}
          className="w-0 min-w-0 flex-1 bg-transparent text-end text-base font-bold tabular-nums outline-none placeholder:text-muted-foreground/40 2xl:text-lg" dir="ltr"
          data-testid={testId} />
        <span className="text-sm font-semibold text-muted-foreground">{sign}</span>
      </span>
    </label>
  );
  const dot = (code: string) => <span className={cn("h-3.5 w-3.5 shrink-0 rounded-full border", isLight(code) ? "border-gray-300" : "border-transparent")} style={{ backgroundColor: code }} />;

  return (
    <article className={cn("scroll-mt-24 rounded-2xl border transition-colors", chosen ? "border-foreground bg-muted/50" : noName ? "border-amber-400 bg-card" : "border-border bg-card")}
      data-row data-testid={`bulk-row-${idx}`} data-missing={noName || noPrice || undefined}>
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_2.5rem] items-center gap-3 p-3 lg:grid-cols-[4.5rem_9rem_minmax(0,1fr)_8rem_2.25rem] 2xl:grid-cols-[4.5rem_12rem_minmax(0,1fr)_auto_2.5rem] 2xl:gap-x-5">
        <div className="relative h-[4.5rem] w-[4.5rem]">
          <button type="button" tabIndex={-1} onClick={() => onPhoto(idx)} className="h-full w-full overflow-hidden rounded-xl bg-muted" aria-label={tx("تكبير الصورة", "Enlarge the photo")} data-testid={`button-bulk-photo-${idx}`}>
            <img src={optimizeCloudinaryUrl(product.imageUrl, 200) || product.imageUrl} alt="" className="h-full w-full object-cover transition-transform duration-200 hover:scale-105" loading="lazy" />
          </button>
          <button type="button" role="checkbox" aria-checked={chosen} tabIndex={-1} onClick={() => onChoose(product.imageUrl)} className="group/tick absolute -start-1.5 -top-1.5 flex h-10 w-10 items-start justify-start p-2.5" aria-label={tx("تحديد", "Select")} data-testid={`checkbox-bulk-${idx}`}>
            <TickBox on={chosen} />
          </button>
        </div>

        <button type="button" tabIndex={-1} onClick={() => setOpen(v => !v)} aria-expanded={open} className="group min-w-0 text-start" data-testid={`button-bulk-details-${idx}`}>
          <span className={cn("line-clamp-2 text-[15px] font-bold leading-snug", noName && "text-amber-600")}>{product.name || tx("بدون اسم", "No name yet")}</span>
          <span className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            {product.variants.length === 1 && <>{dot(product.variants[0].colorCode)}<span className="truncate">{product.variants[0].name}</span></>}
            {product.variants.length > 1 && <span className="flex shrink-0 items-center gap-1">{product.variants.slice(0, 5).map((v, i) => <Fragment key={i}>{dot(v.colorCode)}</Fragment>)}</span>}
            <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-foreground/70 group-hover:text-foreground">
              {product.variants.length > 0 && <span className="me-1 text-muted-foreground/50">·</span>}
              {open ? tx("إخفاء", "Hide") : tx("التفاصيل", "Details")}
              <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
            </span>
          </span>
        </button>

        <button type="button" tabIndex={-1} onClick={() => onRemove([product.imageUrl])} className="flex h-10 w-10 items-center justify-center self-center rounded-xl text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600 lg:order-last lg:w-9 2xl:w-10 dark:hover:bg-red-950/30"
          aria-label={tx("حذف المنتج من القائمة", "Remove from the list")} title={tx("حذف المنتج من القائمة", "Remove from the list")} data-testid={`button-bulk-remove-${idx}`}>
          <Trash2 className="h-[1.125rem] w-[1.125rem]" />
        </button>

        <div className="space-y-3 max-lg:order-2 max-lg:col-span-3">
          {product.variants.map((variant, vIdx) => (
            <div key={vIdx} className={cn(product.variants.length > 1 && "flex flex-col gap-2 lg:flex-row lg:items-center")}>
              {product.variants.length > 1 && (
                <span className="flex shrink-0 items-center gap-2 text-xs font-semibold lg:w-20">
                  {variant.mainImage && <img src={optimizeCloudinaryUrl(variant.mainImage, 100) || variant.mainImage} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover" loading="lazy" />}
                  <span className="line-clamp-2 min-w-0 leading-tight">{variant.name}</span>
                </span>
              )}
              <SizeStrip rows={variant.sizeRows} testId={`bulk-${idx}-${vIdx}`}
                offered={getQuickSizes(product.categoryId)}
                onChange={sizeRows => updV(vIdx, { sizeRows })} />
            </div>
          ))}
        </div>

        <div className="max-lg:order-1 max-lg:col-span-3">
          <div className="flex gap-2 lg:flex-col lg:gap-1.5 2xl:flex-row 2xl:gap-3">
            {moneyField(tx("التكلفة", "Cost"), "$", product.costPrice || "", costPrice => onUpdate(idx, { costPrice }), `input-bulk-cost-${idx}`)}
            {moneyField(tx("السعر", "Price"), "₪", product.price, price => onUpdate(idx, { price }), `input-bulk-price-${idx}`, noPrice)}
          </div>
          {suggested !== null && Number(product.price) !== suggested && (
            <button type="button" tabIndex={-1} onClick={() => onUpdate(idx, { price: String(suggested) })} className="mt-1.5 block w-full text-end text-xs text-muted-foreground transition-colors hover:text-foreground" data-testid={`button-bulk-suggested-price-${idx}`}>
              {tx("السعر المقترح", "Suggested price")} <span className="font-bold text-foreground underline underline-offset-4" dir="ltr">₪{suggested}</span>
            </button>
          )}
        </div>
      </div>

      {open && (
        <div className="grid gap-x-6 gap-y-5 border-t border-border p-4 lg:grid-cols-2" data-testid={`bulk-details-${idx}`}>
          <div className="space-y-4">
            <div>
              <label className={fieldLabel}>{tx("الاسم بالعربية", "Name in Arabic")}</label>
              <Input className="h-10 text-right text-sm max-lg:text-base" dir="rtl" value={product.name}
                onChange={e => onUpdate(idx, { name: e.target.value, nameAr: e.target.value })} data-testid={`input-bulk-name-ar-${idx}`} />
            </div>
            <div>
              <label className={fieldLabel}>{tx("الاسم بالإنجليزية", "Name in English")}</label>
              <Input className="h-10 text-sm max-lg:text-base" dir="ltr" value={product.nameEn || ""}
                onChange={e => onUpdate(idx, { nameEn: e.target.value })} data-testid={`input-bulk-name-en-${idx}`} />
            </div>
            <div>
              <label className={fieldLabel}>{tx("الوصف بالعربية", "Description in Arabic")}</label>
              <textarea className="block min-h-[5.5rem] w-full resize-none rounded-md border border-input bg-background p-2.5 text-sm focus:outline-none max-lg:text-base focus:ring-2 focus:ring-ring" dir="rtl"
                value={product.description} onChange={e => onUpdate(idx, { description: e.target.value })} data-testid={`input-bulk-description-${idx}`} />
            </div>
            <div>
              <label className={fieldLabel}>{tx("الوصف بالإنجليزية", "Description in English")}</label>
              <textarea className="block min-h-[5.5rem] w-full resize-none rounded-md border border-input bg-background p-2.5 text-sm focus:outline-none max-lg:text-base focus:ring-2 focus:ring-ring" dir="ltr"
                value={product.descriptionEn || ""} onChange={e => onUpdate(idx, { descriptionEn: e.target.value })} data-testid={`input-bulk-description-en-${idx}`} />
            </div>
          </div>

          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={fieldLabel}>{tx("الفئة", "Category")}</label>
                <span className="relative block">
                <select className="h-10 w-full appearance-none rounded-md border border-input bg-background pe-9 ps-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  value={product.categoryId} data-testid={`select-bulk-category-${idx}`}
                  onChange={e => {
                    const categoryId = e.target.value;
                    onUpdate(idx, { categoryId, subcategoryId: "", variants: product.variants.map(v => ({ ...v, sizeRows: getSizesForCategory(categoryId) })) });
                  }}>
                  <option value="">{tx("بدون فئة", "None")}</option>
                  {categories.map((c: any) => <option key={c.id} value={c.id}>{catLabel(c)}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute end-3 top-3 h-4 w-4 text-muted-foreground" />
                </span>
              </div>
              <div>
                <label className={fieldLabel}>{tx("الفئة الفرعية", "Subcategory")}</label>
                <span className="relative block">
                <select className="h-10 w-full appearance-none rounded-md border border-input bg-background pe-9 ps-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
                  value={product.subcategoryId} disabled={!product.categoryId} onChange={e => onUpdate(idx, { subcategoryId: e.target.value })} data-testid={`select-bulk-subcategory-${idx}`}>
                  <option value="">{tx("بدون فئة فرعية", "None")}</option>
                  {subcategories.filter((s: any) => String(s.categoryId) === String(product.categoryId)).map((s: any) => <option key={s.id} value={s.id}>{subLabel(s)}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute end-3 top-3 h-4 w-4 text-muted-foreground" />
                </span>
              </div>
              <div className="empty:hidden sm:col-span-2"><FullCostIls costUsd={product.costPrice} ar={isAr} testId={`text-bulk-full-cost-${idx}`} /></div>
            </div>
            <div className="flex flex-wrap gap-2">
              {([["isNewArrival", "وصل حديثًا", "New arrival"], ["isFeatured", "مميز", "Featured"], ["isBestSeller", "الأكثر مبيعًا", "Best seller"]] as const).map(([flag, ar, en]) => (
                <button key={flag} type="button" aria-pressed={Boolean(product[flag])} onClick={() => onUpdate(idx, { [flag]: !product[flag] })}
                  className={cn("flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors", product[flag] ? "border-foreground bg-foreground text-background" : "border-border bg-background text-muted-foreground hover:border-foreground")} data-testid={`button-bulk-${flag}-${idx}`}>
                  {product[flag] && <Check className="h-3.5 w-3.5" />}{tx(ar, en)}
                </button>
              ))}
            </div>

            {/* More photos and a video: they are saved with the product and cost the AI nothing */}
            <div>
              <span className={fieldLabel}>{tx("صور إضافية وفيديو", "More photos and a video")}</span>
              <div className="flex flex-wrap gap-2">
                {product.videoUrl && (
                  <span className="relative flex h-14 w-14 items-center justify-center overflow-hidden rounded-lg border border-border bg-black">
                    <video src={product.videoUrl} className="h-full w-full object-cover" muted playsInline />
                    <button type="button" title={tx("تشغيل", "Play")} aria-label={tx("تشغيل الفيديو", "Play video")} onClick={() => setVideoPreviewOpen(true)}
                      className="absolute inset-0 flex items-center justify-center bg-black/10 transition-colors hover:bg-black/30" data-testid={`button-bulk-play-attached-video-${idx}`}>
                      <Play className="h-4 w-4 fill-white text-white" />
                    </button>
                    <button type="button" aria-label={tx("إزالة", "Remove")} onClick={() => onUpdate(idx, { videoUrl: undefined })}
                      className="absolute right-0 top-0 flex h-5 w-5 items-center justify-center rounded-bl bg-black/70 text-white"><X className="h-3 w-3" /></button>
                  </span>
                )}
                {(product.extraImages || []).map((u, i) => (
                  <span key={i} className="relative h-14 w-14 overflow-hidden rounded-lg border border-border">
                    <img src={optimizeCloudinaryUrl(u, 120) || u} alt="" className="h-full w-full object-cover" />
                    <button type="button" aria-label={tx("إزالة", "Remove")} onClick={() => onUpdate(idx, { extraImages: (product.extraImages || []).filter((_, j) => j !== i) })}
                      className="absolute right-0 top-0 flex h-5 w-5 items-center justify-center rounded-bl bg-black/70 text-white"><X className="h-3 w-3" /></button>
                  </span>
                ))}
                <button type="button" onClick={() => setMediaOpen(true)} aria-label={tx("إضافة صور أو فيديو", "Add photos or a video")}
                  className="flex h-14 w-14 items-center justify-center rounded-lg border border-dashed border-foreground/25 text-muted-foreground transition-colors hover:border-foreground hover:text-foreground" data-testid={`button-bulk-media-${idx}`}>
                  <Plus className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="space-y-3">
              <span className="block text-xs font-semibold text-muted-foreground">{tx("الألوان", "Colours")}</span>
              {product.variants.map((variant, vIdx) => (
                <div key={vIdx} className="space-y-3 rounded-xl border border-border p-3">
                  <div className="flex items-center gap-2">
                    <input type="color" value={variant.colorCode} onChange={e => updV(vIdx, { colorCode: e.target.value })} aria-label={tx("درجة اللون", "Colour code")}
                      className="h-10 w-10 shrink-0 cursor-pointer rounded-md border border-border p-0.5" />
                    <Input className="h-10 min-w-0 flex-1 text-sm" value={variant.name} onChange={e => updV(vIdx, { name: e.target.value })} placeholder={tx("اسم اللون", "Colour name")} data-testid={`input-bulk-color-${idx}-${vIdx}`} />
                    <Input className="h-10 w-28 shrink-0 font-mono text-xs" dir="ltr" value={variant.colorCode} onChange={e => { if (e.target.value.length <= 7) updV(vIdx, { colorCode: e.target.value }); }} />
                    <button type="button" onClick={() => removeV(vIdx)} aria-label={tx("حذف اللون", "Remove the colour")} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive" data-testid={`button-bulk-remove-color-${idx}-${vIdx}`}><Trash2 className="h-4 w-4" /></button>
                  </div>
                  <ColorFilterChips variant={variant} ar={isAr} testId={`bulk-${idx}-${vIdx}`} onChange={patch => updV(vIdx, patch)} small />
                </div>
              ))}
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="me-1 text-xs text-muted-foreground">{tx("إضافة لون:", "Add a colour:")}</span>
                  {COLOR_FAMILIES.map(family => (
                    <button key={family.key} type="button" title={tx(family.nameAr, family.nameEn)} aria-label={tx(family.nameAr, family.nameEn)}
                      onClick={() => family.members.length === 1 ? addVariantFromPalette(family.members[0]) : setPaletteOpen(paletteOpen === family.key ? null : family.key)}
                      className={cn("h-8 w-8 rounded-full border-2 transition-transform hover:scale-110", isLight(family.hex) ? "border-gray-300" : "border-transparent", paletteOpen === family.key && "ring-2 ring-foreground ring-offset-2")}
                      style={{ backgroundColor: family.hex }} />
                  ))}
                  <button type="button" onClick={() => onUpdate(idx, { variants: [...product.variants, makeVariant("#000000", product.categoryId, getSizesForCategory(product.categoryId))] })}
                    aria-label={tx("لون آخر", "Another colour")} className="flex h-8 w-8 items-center justify-center rounded-full border border-dashed border-foreground/30 text-muted-foreground transition-colors hover:border-foreground hover:text-foreground" data-testid={`button-bulk-add-color-${idx}`}><Plus className="h-4 w-4" /></button>
                </div>
                {(() => {
                  const family = COLOR_FAMILIES.find(f => f.key === paletteOpen);
                  return family && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5 rounded-xl bg-muted/60 p-2.5">
                      {family.members.filter(member => !member.aliasOnly).map(member => {
                        const used = product.variants.some(v => isColorNamed(v.name, member));
                        return (
                          <button key={member.nameEn} type="button" disabled={used} onClick={() => addVariantFromPalette(member)}
                            className="flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium transition-colors hover:border-foreground disabled:opacity-40">
                            {dot(member.hex)}{tx(member.nameAr, member.nameEn)}
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      )}

      <MediaPickerDialog
        open={mediaOpen}
        onOpenChange={setMediaOpen}
        mainImage={product.imageUrl}
        initialPhotos={product.extraImages || []}
        initialVideo={product.videoUrl}
        onSave={(photos, video) => onUpdate(idx, { extraImages: photos, videoUrl: video })}
        usedImageUrls={usedImageUrls}
        usedVideoUrls={usedVideoUrls}
      />
      <VideoPreviewDialog
        video={videoPreviewOpen && product.videoUrl ? { url: product.videoUrl } : null}
        onClose={() => setVideoPreviewOpen(false)}
      />
    </article>
  );
});

/* ══════════════════════════════════════════════════════════════ */
export function BulkUploadTab() {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // The step, the photos, the groups and every AI result live in the saved R2 session
  // (lib/r2BulkDraft): leaving the page, the tab or the phone browser keeps them.
  const [step, setStep] = useDraftState<number>(r2BulkDraft, "step");
  const [fetchCount, setFetchCount] = useState(30);
  const [fetchCountInput, setFetchCountInput] = useState("30");
  const [selectNInput, setSelectNInput] = useState("");
  const [loadMoreInput, setLoadMoreInput] = useState("50");
  const [mediaImages, setR2Images] = useDraftState<any[]>(r2BulkDraft, "images");
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [nextCursor, setNextCursor] = useDraftState<string | null>(r2BulkDraft, "nextCursor");
  const [loadingImages, setLoadingImages] = useState(false);
  const [selectedImages, setSelectedImages] = useDraftState<Set<string>>(r2BulkDraft, "selected");
  // Problem 1: per-image staging — independent from main selectedImages.
  const [stagedForGroup, setStagedForGroup] = useState<Set<string>>(new Set());
  const [groupPopoverUrl, setGroupPopoverUrl] = useState<string | null>(null);
  const [groupPopoverPos, setGroupPopoverPos] = useState<{ top: number; left: number } | null>(null);
  const [createGroupSingleUrl, setCreateGroupSingleUrl] = useState<string | null>(null);
  const [newGroupName, setNewGroupName] = useState("");
  // Manual "same product, different colors" grouping: url -> group id (1-based).
  const [imageGroups, setImageGroups] = useDraftState<Record<string, number>>(r2BulkDraft, "groups");
  const [nextGroupId, setNextGroupId] = useDraftState<number>(r2BulkDraft, "nextGroupId");
  // When off (default), AI never auto-merges — only the admin's manual groups
  // are applied, so distinct products are never wrongly combined.
  const [autoGroup, setAutoGroup] = useDraftState<boolean>(r2BulkDraft, "autoGroup");
  const [dimGrouped, setDimGrouped] = useDraftState<boolean>(r2BulkDraft, "dimGrouped");
  const [generatedProducts, setGeneratedProducts] = useDraftState<GeneratedProduct[]>(r2BulkDraft, "products");
  /** Only for building the AI kit download. */
  const [aiProgress, setAiProgress] = useState(0);
  const [aiCount, setAiCount] = useDraftState<{ done: number; total: number }>(r2BulkDraft, "aiCount");
  const [aiRun, setAiRun] = useDraftState<AiRun | null>(r2BulkDraft, "aiRun");
  const aiActive = useAiLoopActive();
  const [aiEtaMs, setAiEtaMs] = useState<number | null>(null);
  const [globalPrice, setGlobalPrice] = useDraftState<string>(r2BulkDraft, "globalPrice");
  const [globalCost, setGlobalCost] = useDraftState<string>(r2BulkDraft, "globalCost");
  const [publishing, setPublishing] = useState(false);
  const [publishResults, setPublishResults] = useDraftState<{ created: number; errors: any[] } | null>(r2BulkDraft, "publishResults");
  const [globalCategory, setGlobalCategory] = useDraftState<string>(r2BulkDraft, "globalCategory");
  const [globalSubcategory, setGlobalSubcategory] = useDraftState<string>(r2BulkDraft, "globalSubcategory");
  const [confirmStartOver, setConfirmStartOver] = useState(false);
  // The copy saved on the server (from another device, or after this browser lost its own) comes in.
  useEffect(() => { void r2BulkDraft.sync(); }, []);
  // Admin adjustments are kept separately per category for this import session.
  // If untouched, use exactly the same defaults as Add Product.
  const [categorySizeOverrides, setCategorySizeOverrides] = useDraftState<Record<string, SizeRow[]>>(r2BulkDraft, "sizeOverrides");
  const getSizesForCategory = (catId: string | number): SizeRow[] =>
    copySizeRows(categorySizeOverrides[String(catId)] ?? defaultSizeRows(catId));
  const updateCurrentSizeRows = (rows: SizeRow[]) => {
    if (!globalCategory) return;
    setCategorySizeOverrides(prev => ({ ...prev, [globalCategory]: copySizeRows(rows) }));
  };
  const resetCurrentSizeRows = () => {
    if (!globalCategory) return;
    setCategorySizeOverrides(prev => {
      const next = { ...prev };
      delete next[globalCategory];
      return next;
    });
  };
  const [importLoading, setImportLoading] = useState(false);

  // ── Existing products — for "In use" indicators on R2 media ──────────
  const { data: existingProducts } = useQuery<any[]>({ queryKey: ["/api/products"] });
  const usedImageUrls = useMemo(() => {
    const s = new Set<string>();
    (existingProducts || []).forEach((p: any) => {
      if (p.mainImage) s.add(mediaPublicId(p.mainImage));
      (p.images || []).forEach((u: string) => s.add(mediaPublicId(u)));
      (p.colorVariants || []).forEach((v: any) => {
        if (v.mainImage) s.add(mediaPublicId(v.mainImage));
        (v.images || []).forEach((u: string) => s.add(mediaPublicId(u)));
        (v.media || []).forEach((m: any) => { if (m?.url) s.add(mediaPublicId(m.url)); });
      });
    });
    return s;
  }, [existingProducts]);
  const usedVideoUrls = useMemo(() => {
    const s = new Set<string>();
    (existingProducts || []).forEach((p: any) => {
      if (p.videoUrl) s.add(mediaPublicId(p.videoUrl));
      (p.colorVariants || []).forEach((v: any) => {
        (v.media || []).forEach((m: any) => { if (m?.type === "video" && m?.url) s.add(mediaPublicId(m.url)); });
      });
    });
    return s;
  }, [existingProducts]);

  const [downloadingKit, setDownloadingKit] = useState(false);

  const { data: categories = [] } = useQuery<any[]>({ queryKey: ["/api/categories"] });
  const { data: subcategories = [] } = useQuery<any[]>({ queryKey: ["/api/subcategories"] });
  const filteredSubs = (subcategories as any[]).filter(
    s => !globalCategory || String(s.categoryId) === String(globalCategory),
  );

  const fetchImages = useCallback(async (cursor?: string, count?: number) => {
    setLoadingImages(true);
    try {
      const params = new URLSearchParams({ max_results: String(count && count > 0 ? count : fetchCount) });
      if (cursor) params.set("next_cursor", cursor);
      const res = await fetch(`/api/admin/r2/images?${params}`);
      if (!res.ok) throw new Error((await res.json()).message || "Failed to fetch");
      const data = await res.json();
      setR2Images(prev => cursor ? [...prev, ...data.resources] : data.resources);
      setNextCursor(data.nextCursor);
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally { setLoadingImages(false); }
  }, [fetchCount, toast]);

  // Photos that finish uploading join this session's list, selected, through the shared
  // upload queue (lib/r2UploadQueue) — also when they finish while another page is open.

  const handleFetch = () => {
    const n = parseInt(fetchCountInput) || 30;
    setFetchCount(n);
    setR2Images([]); setSelectedImages(new Set()); setNextCursor(null);
    setImageGroups({}); setNextGroupId(1);
    fetchImages(); setStep(2);
  };
  const toggleImage = (url: string) =>
    setSelectedImages(prev => { const n = new Set(prev); n.has(url) ? n.delete(url) : n.add(url); return n; });
  const selectAll = () => setSelectedImages(new Set(mediaImages.map(i => i.fullUrl)));
  const deselectAll = () => setSelectedImages(new Set());
  const selectFirstN = () => {
    const n = parseInt(selectNInput);
    if (!n || n < 1) return;
    setSelectedImages(new Set(mediaImages.slice(0, n).map(i => i.fullUrl)));
  };
  // ── Manual grouping (admin marks photos as "same product, different colors") ──
  const selectedGroupedCount = Array.from(selectedImages).filter(u => imageGroups[u]).length;
  const groupCount = new Set(Object.values(imageGroups)).size;
  const linkSelected = () => {
    // Only group photos that aren't already in a group — never reassign existing groups.
    const urls = Array.from(selectedImages).filter(u => !imageGroups[u]);
    if (urls.length < 2) {
      toast({ title: "Select 2+ ungrouped photos", description: "Pick 2 or more photos that aren't grouped yet, then create a group.", variant: "destructive" });
      return;
    }
    const id = nextGroupId;
    setImageGroups(prev => { const n = { ...prev }; urls.forEach(u => { n[u] = id; }); return n; });
    setNextGroupId(id + 1);
    setSelectedImages(new Set());
    toast({ title: `Group ${id} created`, description: `${urls.length} photos linked as one product.` });
  };
  const addSelectedToGroup = (id: number) => {
    const urls = Array.from(selectedImages).filter(u => !imageGroups[u]);
    if (urls.length === 0) {
      toast({ title: "No new photos selected", description: "Select ungrouped photos first, then tap the group to add them.", variant: "destructive" });
      return;
    }
    setImageGroups(prev => { const n = { ...prev }; urls.forEach(u => { n[u] = id; }); return n; });
    setSelectedImages(new Set());
    toast({ title: `Added to Group ${id}`, description: `${urls.length} photo${urls.length > 1 ? "s" : ""} added.` });
  };
  const unlinkSelected = () => {
    const urls = Array.from(selectedImages);
    setImageGroups(prev => { const n = { ...prev }; urls.forEach(u => { delete n[u]; }); return n; });
  };
  // Toggle: ADD group's photos to existing selection; click again deselects just that group.
  const selectGroup = (id: number) => {
    const urls = Object.entries(imageGroups).filter(([, g]) => g === id).map(([u]) => u);
    setSelectedImages(prev => {
      const allAlreadyIn = urls.length > 0 && urls.every(u => prev.has(u));
      const n = new Set(prev);
      if (allAlreadyIn) { urls.forEach(u => n.delete(u)); }
      else { urls.forEach(u => n.add(u)); }
      return n;
    });
  };
  // Toggle: ADD every grouped photo to selection; click again deselects all grouped.
  const selectAllGroups = () => {
    const urls = Object.keys(imageGroups);
    setSelectedImages(prev => {
      const allAlreadyIn = urls.length > 0 && urls.every(u => prev.has(u));
      const n = new Set(prev);
      if (allAlreadyIn) { urls.forEach(u => n.delete(u)); }
      else { urls.forEach(u => n.add(u)); }
      return n;
    });
  };
  // Toggle: ADD unassigned photos to selection; click again deselects them.
  const selectUnassigned = () => {
    const urls = mediaImages.map(img => img.fullUrl).filter(u => !imageGroups[u]);
    setSelectedImages(prev => {
      const allAlreadyIn = urls.length > 0 && urls.every(u => prev.has(u));
      const n = new Set(prev);
      if (allAlreadyIn) { urls.forEach(u => n.delete(u)); }
      else { urls.forEach(u => n.add(u)); }
      return n;
    });
  };
  const clearGroups = () => { setImageGroups({}); setNextGroupId(1); };
  const deleteGroup = (id: number) => {
    setImageGroups(prev => {
      const n = { ...prev };
      Object.keys(n).forEach(url => { if (n[url] === id) delete n[url]; });
      return n;
    });
    setStagedForGroup(prev => {
      const n = new Set(prev);
      Object.entries(imageGroups).filter(([, g]) => g === id).forEach(([u]) => n.delete(u));
      return n;
    });
    toast({ title: `Group ${id} disbanded`, description: "All images removed from this group." });
  };

  // ── Problem 1: staged per-image helpers ────────────────────────────────────
  const toggleStaged = (url: string) =>
    setStagedForGroup(prev => { const n = new Set(prev); n.has(url) ? n.delete(url) : n.add(url); return n; });
  const createGroupFromStaged = () => {
    const urls = Array.from(stagedForGroup).filter(u => !imageGroups[u]);
    if (urls.length < 2) {
      toast({ title: "Stage 2+ ungrouped images first", variant: "destructive" }); return;
    }
    const id = nextGroupId;
    setImageGroups(prev => { const n = { ...prev }; urls.forEach(u => { n[u] = id; }); return n; });
    setNextGroupId(id + 1);
    setStagedForGroup(new Set());
    toast({ title: `Group ${id} created`, description: `${urls.length} images linked as one product.` });
  };
  const addStagedToExistingGroup = (id: number) => {
    const urls = Array.from(stagedForGroup).filter(u => !imageGroups[u]);
    if (!urls.length) {
      toast({ title: "No new staged images to add", variant: "destructive" }); return;
    }
    setImageGroups(prev => { const n = { ...prev }; urls.forEach(u => { n[u] = id; }); return n; });
    setStagedForGroup(new Set());
    toast({ title: `Added to Group ${id}`, description: `${urls.length} image${urls.length > 1 ? "s" : ""} added.` });
  };
  const openGroupPopover = (url: string, e: React.MouseEvent) => {
    e.stopPropagation(); e.preventDefault();
    if (groupPopoverUrl === url) { setGroupPopoverUrl(null); setGroupPopoverPos(null); return; }
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const POPOVER_H = 180; // generous estimated height
    const POPOVER_W = 192;
    // Fixed positioning is viewport-relative — do NOT add scrollY/scrollX.
    const spaceBelow = window.innerHeight - rect.bottom;
    const top = spaceBelow >= POPOVER_H ? rect.bottom + 4 : rect.top - POPOVER_H - 4;
    const left = Math.min(rect.left, window.innerWidth - POPOVER_W - 8);
    setGroupPopoverPos({ top, left });
    setGroupPopoverUrl(url);
  };

  // Manual groups (size ≥ 2) as index sets into the given url order.
  const manualGroupsFor = (urls: string[]): number[][] => {
    const byG = new Map<number, number[]>();
    urls.forEach((u, i) => { const g = imageGroups[u]; if (g) { if (!byG.has(g)) byG.set(g, []); byG.get(g)!.push(i); } });
    return Array.from(byG.values()).filter(g => g.length > 1);
  };

  const makeBlank = (url: string): GeneratedProduct => ({
    imageUrl: url, name: "", nameAr: "", description: "",
    price: "", categoryId: globalCategory, subcategoryId: globalSubcategory,
    isFeatured: false, isNewArrival: true, isBestSeller: false,
    // Skipping AI or a failed AI batch still preserves the selected size template.
    variants: globalCategory
      ? [{ ...makeVariant("#000000", globalCategory, getSizesForCategory(globalCategory)), mainImage: url }]
      : [],
    aiGenerated: false,
  });

  /** Turns one AI answer into a product card. */
  const toProduct = (r: { url: string; success: boolean; data?: any }): GeneratedProduct => {
    const aiColors: string[] = r.data?.colors || [];
    const aiNames: string[] = r.data?.colorNames || [];
    // Only the ONE main color of this photo — secondary accents are ignored.
    let variants: ColorVariant[] = aiColors.slice(0,1).map((hex, ci) => {
      try {
        const v = makeVariant(hex.startsWith("#") ? hex : "#" + hex, globalCategory, getSizesForCategory(globalCategory), aiNames[ci] ? String(aiNames[ci]) : undefined);
        v.mainImage = r.url;
        return v;
      } catch { const v = makeVariant("#000000", globalCategory, getSizesForCategory(globalCategory)); v.mainImage = r.url; return v; }
    });
    // Always ship at least one variant so the default sizes are present.
    if (variants.length === 0) { const v = makeVariant("#000000", globalCategory, getSizesForCategory(globalCategory)); v.mainImage = r.url; variants = [v]; }
    // Each name goes to its own language: Arabic → name / nameAr, English → nameEn only.
    const nm = normalizeAiNames({
      name: r.data?.name, nameAr: r.data?.nameAr, nameEn: r.data?.nameEn,
      description: r.data?.description, descriptionEn: r.data?.descriptionEn,
    });
    return { imageUrl: r.url, name: nm.name||"", nameAr: nm.nameAr||"",
      nameEn: nm.nameEn||"", descriptionEn: nm.descriptionEn||"",
      description: nm.description||"", price: "", // the admin's: a photo says nothing of what it costs
      categoryId: globalCategory, subcategoryId: globalSubcategory,
      isFeatured: false, isNewArrival: true, isBestSeller: false,
      variants, aiGenerated: r.success, styleKey: r.data?.styleKey || "" };
  };

  /**
   * A finished (or stopped) run becomes product cards, added to the ones already here,
   * grouped by the admin's links (and the AI's, when asked for).
   */
  const finishAiRun = async (run: AiRun) => {
    const doneUrls = run.urls.filter(u => run.done.includes(u));
    // Same order as the photos were chosen, so the groups (index sets) line up.
    const byUrl = new Map(run.raw.map(p => [p.imageUrl, p]));
    const items: GeneratedProduct[] = JSON.parse(JSON.stringify(doneUrls.map(u => byUrl.get(u)).filter(Boolean)));
    const itemUrls = items.map(p => p.imageUrl);
    const manualGroups = manualGroupsFor(itemUrls);
    let grouped: GeneratedProduct[];
    if (run.autoGroup && items.length > 1) {
      // Opt-in: also let the AI visually compare photos, then UNION its result
      // with the admin's manual links so both are honored.
      let visualGroups: number[][] = [];
      try {
        const gRes = await fetch("/api/admin/ai-group", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ imageUrls: itemUrls }),
        });
        if (gRes.ok) {
          const gData = await gRes.json();
          if (Array.isArray(gData?.groups)) visualGroups = gData.groups;
        }
      } catch { /* manual groups still apply */ }
      const guardedVisual = visualGroups.filter(g => Array.isArray(g) && g.length <= MAX_AI_GROUP);
      grouped = applyGroups(items, combineIndexGroups(items.length, [manualGroups, guardedVisual]), /* trusted */ true);
    } else {
      // Default: trust ONLY the admin's manual links — never auto-merge.
      grouped = applyGroups(items, manualGroups, /* trusted */ true);
    }
    const mergedCount = items.length - grouped.length;
    const fresh = applyMultiColorFix(grouped);
    // Added to the products already here: AI work done before is never replaced.
    setGeneratedProducts(prev => {
      const have = photosWithCards(prev);
      return [...prev, ...fresh.filter(p => !have.has(p.imageUrl))];
    });
    setAiRun(null);
    setStep(4);
    if (mergedCount > 0) {
      toast({ title: `Grouped ${mergedCount} photo${mergedCount > 1 ? "s" : ""}`,
        description: `Combined same-product photos into ${grouped.length} product${grouped.length > 1 ? "s" : ""} — review before publishing.` });
    }
  };

  const generateAI = async (resume = false) => {
    if (aiLoopActive) return; // already running (maybe started before this page was left)
    let run: AiRun | null = resume ? r2BulkDraft.get<AiRun | null>("aiRun") : null;
    if (!run) {
      // A photo that already has a product card is never sent to the AI again: it was paid for.
      const have = photosWithCards(generatedProducts);
      const urls = Array.from(selectedImages).filter(u => !have.has(u));
      if (!urls.length) {
        if (selectedImages.size) {
          toast({
            title: tx("هذه الصور لها منتجات جاهزة", "These photos already have products"),
            description: tx("لم يُرسل شيء للذكاء الاصطناعي من جديد. لإعادة صورة، احذف بطاقتها ثم اختر الصورة من جديد.", "Nothing was sent to the AI again. To redo a photo, remove its card, then choose the photo again."),
          });
          setStep(4);
        }
        return;
      }
      run = { urls, done: [], raw: [], autoGroup };
      setAiRun(run);
    }
    const total = run.urls.length;
    setStep(3);
    setAiCount({ done: run.done.length, total });
    setAiEtaMs(null);
    setAiLoopActive(true);

    const startedAt = Date.now();
    let doneHere = 0;
    // Each answer is saved the moment it arrives, so a stop never loses it.
    const record = (results: GeneratedProduct[], urls: string[]) => {
      setAiRun(prev => prev ? {
        ...prev,
        raw: [...prev.raw.filter(p => !urls.includes(p.imageUrl)), ...results],
        done: Array.from(new Set([...prev.done, ...urls])),
      } : prev);
      doneHere += urls.length;
      const live = r2BulkDraft.get<AiRun | null>("aiRun");
      const done = live ? live.done.length : 0;
      setAiCount({ done, total });
      const elapsed = Date.now() - startedAt;
      setAiEtaMs(doneHere > 0 ? Math.round((elapsed / doneHere) * (total - done)) : null);
    };

    try {
      // ── Server-side AI (Gemini / OpenAI) ─────────────────────────────
      // Small batches keep each request short so it never hits a gateway timeout.
      const SERVER_BATCH = 2;
      const remaining = run.urls.filter(u => !run!.done.includes(u));
      for (let i = 0; i < remaining.length; i += SERVER_BATCH) {
        // Started over meanwhile: this run is no longer wanted.
        if (!r2BulkDraft.get<AiRun | null>("aiRun")) return;
        const batch = remaining.slice(i, i + SERVER_BATCH);
        let res: Response | null = null;
        // A dropped connection (the phone browser was left) waits for the page to come back
        // and sends the same photos again; the server answers them from its memory, unpaid.
        for (let attempt = 0; attempt < 4 && !res; attempt++) {
          try {
            res = await fetch("/api/admin/ai-generate", {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ imageUrls: batch }),
            });
          } catch {
            res = null;
            if (attempt < 3) await waitForConnection();
          }
        }
        if (!res) {
          toast({ title: tx("تعذّر الاتصال", "Connection problem"),
            description: tx("بقيت صور بدون تفاصيل، ويمكن إكمالها من البطاقات.", "Some photos were left without details; you can fill them in on their cards."),
            variant: "destructive" });
          record(batch.map(makeBlank), batch);
          continue;
        }

        // Parse the body safely — a timeout/proxy error returns HTML, not JSON.
        const raw = await res.text();
        let parsed: any = null;
        try { parsed = JSON.parse(raw); } catch { parsed = null; }

        if (!res.ok || !parsed) {
          if (parsed?.noKey) {
            toast({ title: "No AI Key",
              description: "Add GEMINI_API_KEY in Secrets to enable Gemini / Cloud generation.",
              variant: "destructive" });
            const rest = remaining.slice(i);
            record(rest.map(makeBlank), rest);
            break;
          }
          // Timeout / server error / HTML page — keep going with blanks.
          toast({ title: "AI batch skipped",
            description: parsed?.message || "Server timed out on this batch. Try fewer images and retry.",
            variant: "destructive" });
          record(batch.map(makeBlank), batch);
          continue;
        }

        const results = (parsed.results || []).map(toProduct) as GeneratedProduct[];
        // A photo the answer left out gets an empty card instead of being lost.
        const answered = new Set(results.map(p => p.imageUrl));
        record([...results, ...batch.filter(u => !answered.has(u)).map(makeBlank)], batch);
      }
      const finished = r2BulkDraft.get<AiRun | null>("aiRun");
      if (finished) await finishAiRun(finished);
    } catch (err: any) {
      toast({ title: "AI Error", description: err.message, variant: "destructive" });
    } finally {
      setAiLoopActive(false);
    }
  };

  /** A stopped run: keep what came back and go to the cards; the rest stay selected for later. */
  const stopAiRunHere = () => {
    const run = r2BulkDraft.get<AiRun | null>("aiRun");
    if (run) void finishAiRun(run);
    else setStep(2);
  };

  const skipAI = () => {
    // Photos that already have a card keep it; the others get empty cards, added to the rest.
    const have = photosWithCards(generatedProducts);
    const urls = Array.from(selectedImages).filter(u => !have.has(u));
    const blanks = urls.map(makeBlank);
    // Honor manual links even when skipping AI, so same-product photos share one card.
    const fresh = applyMultiColorFix(applyGroups(blanks, manualGroupsFor(urls), /* trusted */ true));
    setGeneratedProducts(prev => [...prev, ...fresh]);
    setStep(4);
  };

  const copyImageUrls = async () => {
    const urls = selectedImages.size
      ? Array.from(selectedImages)
      : mediaImages.map(i => i.fullUrl);
    if (!urls.length) {
      toast({ title: "No images", description: "Load or select images first.", variant: "destructive" });
      return;
    }
    const text = urls.join("\n");
    try {
      if (!(await copyText(text))) throw new Error("copy failed");
      toast({ title: `Copied ${urls.length} URL${urls.length > 1 ? "s" : ""}`,
        description: "Plain links copied, one per line — ready to paste anywhere." });
    } catch {
      toast({ title: "Copy failed", description: "Your browser blocked clipboard access. Select the URLs manually.", variant: "destructive" });
    }
  };

  // Builds a ZIP with renamed images + a pre-filled template.json + PROMPT.txt.
  const downloadAiKit = async () => {
    const imgs = selectedImages.size
      ? mediaImages.filter(i => selectedImages.has(i.fullUrl))
      : mediaImages;
    if (!imgs.length) {
      toast({ title: "No images", description: "Load or select images first.", variant: "destructive" });
      return;
    }
    setDownloadingKit(true);
    try {
      const JSZip = (await import("jszip")).default;
      const zip = new JSZip();
      const imgFolder = zip.folder("images")!;
      const products: any[] = [];
      let firstFile = "";

      for (let idx = 0; idx < imgs.length; idx++) {
        const img = imgs[idx];
        // File name = the real R2 image ID, so the link can be rebuilt from it.
        const id = String(img.publicId || `image_${idx + 1}`).replace(/\//g, "__");
        const extMatch = String(img.fullUrl).match(/\.(jpg|jpeg|png|webp|gif)(\?|$)/i);
        const ext = extMatch ? extMatch[1].toLowerCase() : "jpg";
        const fileName = `${id}.${ext}`;
        if (!firstFile) firstFile = fileName;

        // Clean, version-free delivery link (matches the link the AI will rebuild).
        const cleanUrl = img.fullUrl;

        const resp = await fetch(img.fullUrl);
        if (!resp.ok) throw new Error(`Couldn't download image ${idx + 1}`);
        imgFolder.file(fileName, await resp.blob());

        products.push({
          imageFile: fileName,
          name: "",
          description: "",
          mainImage: cleanUrl,
          images: [],
          categoryName: "Dresses",
          price: "100",
          colors: [],
          sizes: ["S", "M", "L"],
          sizeInventory: { S: 2, M: 2, L: 2 },
          stockQuantity: 6,
        });
        setAiProgress(Math.round(((idx + 1) / imgs.length) * 100));
      }

      zip.file("template.json", JSON.stringify({ products }, null, 2));
      zip.file("PROMPT.txt", buildKitPrompt(firstFile));

      const out = await zip.generateAsync({ type: "blob" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(out);
      a.download = `lucerne-ai-kit-${new Date().toISOString().slice(0, 10)}.zip`;
      a.click();
      URL.revokeObjectURL(a.href);

      toast({ title: `Kit ready — ${imgs.length} image${imgs.length > 1 ? "s" : ""}`,
        description: "Unzip it, then upload the photos + template.json to ChatGPT using PROMPT.txt." });
    } catch (err: any) {
      toast({ title: "Download failed", description: err.message, variant: "destructive" });
    } finally {
      setDownloadingKit(false);
      setAiProgress(0);
    }
  };

  // Apply the admin's chosen category template to ALL review cards when they click Apply to All.
  const applyGlobalCategory = () =>
    setGeneratedProducts(prev =>
      prev.map(p => {
        const variants = (p.variants.length ? p.variants : [{ ...makeVariant("#000000", globalCategory, getSizesForCategory(globalCategory)), mainImage: p.imageUrl }])
          .map(v => ({ ...v, sizeRows: getSizesForCategory(globalCategory) }));
        return { ...p, categoryId: globalCategory, subcategoryId: globalSubcategory, variants };
      }));

  /**
   * A product moved to another category takes that category's sizes, like Apply to All does.
   * With `keepSizes`, a colour that already has sizes keeps them and only empty ones are filled.
   */
  const withCategory = (p: GeneratedProduct, categoryId: string, subcategoryId: string, keepSizes = false): GeneratedProduct => {
    const template = getSizesForCategory(categoryId);
    const variants = (p.variants.length ? p.variants : [{ ...makeVariant("#000000", categoryId, template), mainImage: p.imageUrl }])
      .map(v => ({ ...v, sizeRows: keepSizes && v.sizeRows.length ? v.sizeRows : copySizeRows(template) }));
    return { ...p, categoryId, subcategoryId, variants };
  };

  // In the last step, choosing in the "Apply … to All" bar applies at once. It used to wait for a
  // separate click on Apply to All, so products were published without the category the bar showed.
  // Products already in the chosen category keep their own subcategory and sizes.
  const changeGlobalCategoryForAll = (categoryId: string) => {
    setGlobalCategory(categoryId);
    setGlobalSubcategory("");
    if (!categoryId) return;
    setGeneratedProducts(prev => prev.map(p =>
      String(p.categoryId) === String(categoryId) ? p : withCategory(p, categoryId, "")));
  };
  const changeGlobalSubcategoryForAll = (subcategoryId: string) => {
    setGlobalSubcategory(subcategoryId);
    if (!subcategoryId || !globalCategory) return;
    setGeneratedProducts(prev => prev.map(p =>
      String(p.categoryId) === String(globalCategory) ? { ...p, subcategoryId } : p));
  };

  const applyGlobalPrice = () => {
    const price = globalPrice.trim();
    if (!price) {
      toast({ title: tx("أدخل السعر أولاً", "Enter a price first"), variant: "destructive" });
      return;
    }
    setGeneratedProducts(prev => prev.map(p => ({ ...p, price })));
    toast({ title: tx(`تم تطبيق السعر ₪${price} على جميع المنتجات`, `Price ₪${price} set for all products`), duration: 2500 });
  };

  /** One delivery usually has one cost: put it on every product, with the price the formula suggests. */
  const applyGlobalCost = () => {
    const cost = parseCostUsd(globalCost);
    if (cost === null) {
      toast({ title: tx("أدخل التكلفة أولاً", "Enter a cost first"), variant: "destructive" });
      return;
    }
    const price = String(suggestedPriceIls(cost));
    setGeneratedProducts(prev => prev.map(p => ({ ...p, costPrice: String(cost), price })));
    toast({ title: tx(`تم تطبيق التكلفة $${cost} والسعر ₪${price} على جميع المنتجات`, `Cost $${cost} and price ₪${price} set for all products`), duration: 2500 });
  };

  const handlePublish = async () => {
    // A product still without a category is published in the category chosen in the bar
    // (set in the first or the last step), never silently without one.
    const ready = globalCategory && generatedProducts.some(p => !p.categoryId)
      ? generatedProducts.map(p => (p.categoryId ? p : withCategory(p, globalCategory, globalSubcategory, true)))
      : generatedProducts;
    if (ready !== generatedProducts) setGeneratedProducts(ready);
    const toPublish = ready.filter(isReady);
    if (!toPublish.length) {
      toast({ title: tx("لا يوجد ما يُنشر", "Nothing to publish"), description: tx("أدخل اسم كل منتج وسعره أولاً.", "Fill in a name and a price first."), variant: "destructive" }); return;
    }
    setPublishing(true);
    try {
      const res = await fetch("/api/admin/bulk-create", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          products: toPublish.map((p) => {
            const variantMainImages = new Set(
              p.variants
                .map((variant) => (variant.mainImage || "").trim())
                .filter(Boolean),
            );

            const sideImages = Array.from(
              new Set(
                (p.extraImages || [])
                  .map((url: string) => url.trim())
                  .filter(
                    (url: string) =>
                      Boolean(url) &&
                      url !== p.imageUrl &&
                      !variantMainImages.has(url),
                  ),
              ),
            );

            return {
              name: p.name,
              description: p.description || p.name,
              nameEn: p.nameEn || "",
              descriptionEn: p.descriptionEn || "",
              price: p.price,
              costPrice: p.costPrice || null,
              mainImage: p.imageUrl,
              images: sideImages,
              videoUrl: p.videoUrl || null,
              categoryId: p.categoryId || null,
              subcategoryId: p.subcategoryId || null,
              colorVariants: p.variants.map((variant, variantIndex) => {
                const variantMainImage =
                  (variant.mainImage || "").trim() ||
                  (variantIndex === 0 ? p.imageUrl : "");
                const variantSideImages =
                  variantIndex === 0
                    ? sideImages.filter((url) => url !== variantMainImage)
                    : [];

                return {
                  name: variant.name,
                  colorCode: variant.colorCode,
                  colorTags: variant.colorTags,
                  mainImage: variantMainImage,
                  images: variantSideImages,
                  media: [
                    // Keep the product-level video inside the first color
                    // variant as well. ProductDetails prioritizes variant.media
                    // when it exists; without this, videos attached in the final
                    // AI publish step were saved but never shown on the product page.
                    ...(variantIndex === 0 && p.videoUrl
                      ? [
                          {
                            type: "video" as const,
                            url: p.videoUrl,
                            isPrimary: false,
                          },
                        ]
                      : []),
                    ...(variantMainImage
                      ? [
                          {
                            type: "image" as const,
                            url: variantMainImage,
                            isPrimary: true,
                          },
                        ]
                      : []),
                    ...variantSideImages.map((url) => ({
                      type: "image" as const,
                      url,
                      isPrimary: false,
                    })),
                  ],
                  sizeInventory: Object.fromEntries(
                    variant.sizeRows.map((row) => [row.size, row.qty]),
                  ),
                  sizes: variant.sizeRows.map((row) => row.size),
                };
              }),
              stockQuantity: p.variants
                .flatMap((variant) => variant.sizeRows)
                .reduce((sum, row) => sum + row.qty, 0),
              isFeatured: p.isFeatured,
              isNewArrival: p.isNewArrival,
              isBestSeller: p.isBestSeller,
            };
          }),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || `HTTP ${res.status}`);
      const result = { created: Number(data.created) || 0, errors: Array.isArray(data.errors) ? data.errors : [] };
      setPublishResults(result);
      // Published cards leave the list, so the saved session can never publish them twice;
      // the ones that failed (or still need a name and price) stay to be fixed.
      const failedIndexes = new Set(result.errors.map((e: any) => Number(e?.index)));
      const published = new Set(toPublish.filter((_, index) => !failedIndexes.has(index)).map(p => p.imageUrl));
      setGeneratedProducts(prev => prev.filter(p => !published.has(p.imageUrl)));
      toast({ title: tx(`تم نشر ${countOfProducts(result.created, true)}`, `${result.created} products published`), description: result.errors.length ? tx(`لم يُنشر ${countOfProducts(result.errors.length)}، وبقي في القائمة.`, `${result.errors.length} failed and stay in the list.`) : undefined });
    } catch (err: any) {
      toast({ title: tx("تعذّر النشر", "Publish failed"), description: err.message, variant: "destructive" });
    } finally { setPublishing(false); }
  };

  const handleExport = async () => {
    try {
      const res = await fetch("/api/admin/products/export-json");
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href = url;
      a.download = `lucerne-backup-${new Date().toISOString().slice(0,10)}.json`; a.click();
      URL.revokeObjectURL(url); toast({ title: "Backup downloaded!" });
    } catch (err: any) { toast({ title: "Export failed", description: err.message, variant: "destructive" }); }
  };

  const handleImportFile = async (file: File) => {
    setImportLoading(true);
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const products = data.products || (Array.isArray(data) ? data : null);
      if (!products) throw new Error("Invalid backup format");
      const res = await fetch("/api/admin/products/import", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ products }),
      });
      const result = await res.json();
      toast({ title: "Import Complete",
        description: `${result.created} created, ${result.updated} updated${result.errors?.length?`, ${result.errors.length} errors`:""}` });
    } catch (err: any) {
      toast({ title: "Import failed", description: err.message, variant: "destructive" });
    } finally {
      setImportLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // The same functions from one drawing to the next, so typing in one row does not draw the others again.
  const updateProduct = useCallback((idx: number, patch: Partial<GeneratedProduct>) =>
    setGeneratedProducts(prev => prev.map((p,i) => i===idx ? {...p,...patch} : p)), [setGeneratedProducts]);

  /* A product stays in the list until it is published or taken off it. What was taken off can be put back for a few seconds. */
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [askRemoveAll, setAskRemoveAll] = useState(false);
  const chooseProduct = useCallback((imageUrl: string) => setChosen(prev => {
    const next = new Set(prev);
    if (!next.delete(imageUrl)) next.add(imageUrl);
    return next;
  }), []);
  const removeProducts = useCallback((imageUrls: string[]) => {
    const gone = new Set(imageUrls);
    const taken = r2BulkDraft.get<GeneratedProduct[]>("products").map((product, at) => ({ product, at })).filter(({ product }) => gone.has(product.imageUrl));
    if (!taken.length) return;
    // Its photos are no longer chosen either: the next photos sent to the AI never bring it back.
    const photos = photosWithCards(taken.map(t => t.product));
    const photosChosen = Array.from(r2BulkDraft.get<Set<string>>("selected")).filter(u => photos.has(u));
    setGeneratedProducts(prev => prev.filter(p => !gone.has(p.imageUrl)));
    setSelectedImages(prev => new Set(Array.from(prev).filter(u => !photos.has(u))));
    setChosen(prev => new Set(Array.from(prev).filter(u => !gone.has(u))));
    if (!r2BulkDraft.get<GeneratedProduct[]>("products").length) {
      // Nothing left to review: back to choosing photos.
      setPublishResults(null);
      setStep(r2BulkDraft.get<any[]>("images").length ? 2 : 1);
    }
    const putBack = () => {
      setGeneratedProducts(prev => {
        const next = prev.slice(), have = new Set(prev.map(p => p.imageUrl));
        for (const { product, at } of taken) if (!have.has(product.imageUrl)) next.splice(Math.min(at, next.length), 0, product);
        return next;
      });
      setSelectedImages(prev => new Set([...Array.from(prev), ...photosChosen]));
      setStep(4);
    };
    toast({
      title: tx(`تم حذف ${countOfProducts(taken.length, true)}`, `${countOfProducts(taken.length)} removed`),
      action: <ToastAction altText={tx("تراجع", "Undo")} onClick={putBack} className="h-10 rounded-xl px-4 font-bold" data-testid="button-bulk-put-back">{tx("تراجع", "Undo")}</ToastAction>,
      duration: 10_000,
    });
  }, [setGeneratedProducts, setSelectedImages, setPublishResults, setStep, toast]);
  const latestSizes = useRef(getSizesForCategory);
  latestSizes.current = getSizesForCategory;
  const sizesForCategory = useCallback((catId: string | number) => latestSizes.current(catId), []);
  const [photoShown, setPhotoShown] = useState<number | null>(null);

  /** The sizes and quantities set once for every product: the chosen category's own, or none until there is one. */
  const [looseSizes, setLooseSizes] = useState<SizeRow[]>([]);
  const allSizes = globalCategory ? getSizesForCategory(globalCategory) : looseSizes;
  const setAllSizes = (rows: SizeRow[]) => (globalCategory ? updateCurrentSizeRows(rows) : setLooseSizes(rows));
  const applySizesToAll = () => {
    setGeneratedProducts(prev => prev.map(p => ({
      ...p,
      variants: (p.variants.length ? p.variants : [{ ...makeVariant("#000000", p.categoryId, allSizes), mainImage: p.imageUrl }]).map(v => ({ ...v, sizeRows: copySizeRows(allSizes) })),
    })));
    toast({ title: tx("تم تطبيق المقاسات والكميات على جميع المنتجات", "The sizes and quantities are on every product"), duration: 2500 });
  };
  const readyCount = generatedProducts.filter(isReady).length;
  const chosenCount = generatedProducts.filter(p => chosen.has(p.imageUrl)).length, allChosen = chosenCount > 0 && chosenCount === generatedProducts.length;

  /* ── Render ── */
  return (
    <div className="space-y-5">
      {/* Top bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-violet-50 to-primary/5 dark:from-violet-950/20 dark:to-primary/5 border border-violet-200/60 dark:border-violet-800/40 rounded-xl p-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-600 to-primary flex items-center justify-center shadow-md shrink-0">
            <CloudUpload className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="font-semibold text-base">{tx("إضافة منتجات كثيرة مرة واحدة", "Add many products at once")}</h2>
            <p className="text-xs text-muted-foreground">
              {tx("يُحفظ كل شيء هنا تلقائياً: يمكنك مغادرة الصفحة أو المتصفح والعودة إلى الخطوة نفسها.",
                "Everything here is saved as you go: you can leave the page or the browser and come back to the same step.")}
            </p>
          </div>
        </div>
        {(step > 1 || generatedProducts.length > 0 || selectedImages.size > 0) && (
          <Button
            type="button" size="sm" variant={confirmStartOver ? "destructive" : "outline"}
            className="shrink-0"
            onClick={() => {
              if (!confirmStartOver) { setConfirmStartOver(true); setTimeout(() => setConfirmStartOver(false), 4000); return; }
              setConfirmStartOver(false);
              r2BulkDraft.clear();
            }}
            data-testid="button-r2-start-over"
          >
            {confirmStartOver
              ? tx("اضغط مرة ثانية لمسح العمل المحفوظ", "Tap again to clear the saved work")
              : tx("البدء من جديد", "Start over")}
          </Button>
        )}
      </div>

      {step < 4 && <R2MediaUploader />}

      {/* Steps */}
      <div className="flex items-center gap-1">
        {STEPS.map((s, i) => {
          const isDone = step > s.id; const isActive = step === s.id;
          return (
            <div key={s.id} className="flex items-center flex-1 min-w-0">
              <button onClick={() => isDone && setStep(s.id)}
                className={cn("flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all shrink-0",
                  isActive && "bg-primary text-primary-foreground shadow",
                  isDone && "text-primary hover:bg-primary/10 cursor-pointer",
                  !isActive && !isDone && "text-muted-foreground")}>
                <div className={cn("w-5 h-5 rounded-full flex items-center justify-center shrink-0",
                  isActive && "bg-primary-foreground/20", isDone && "bg-primary/15")}>
                  {isDone ? <Check className="w-3 h-3" /> : <s.icon className="w-3 h-3" />}
                </div>
                <span className="hidden sm:inline truncate">{tx(s.labelAr, s.label)}</span>
              </button>
              {i < STEPS.length-1 && <div className={cn("h-px flex-1 mx-1", step > s.id ? "bg-primary/40" : "bg-border")} />}
            </div>
          );
        })}
      </div>

      {/* ── STEP 1 ── */}
      {step === 1 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-card border border-border rounded-xl p-5 space-y-4">
            <div>
              <h3 className="font-semibold mb-0.5">Browse R2</h3>
              <p className="text-sm text-muted-foreground">Load recent images and select which to import.</p>
            </div>
            <div className="space-y-3">
              <div>
                <Label className="text-sm mb-2 block">How many images to load?</Label>
                <div className="flex flex-wrap gap-2 items-center">
                  {[10,20,30,50,100].map(n => (
                    <button key={n} onClick={() => { setFetchCount(n); setFetchCountInput(String(n)); }}
                      className={cn("px-3 py-1.5 rounded-lg text-sm font-medium border transition-all",
                        fetchCount===n && fetchCountInput===String(n)
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background hover:border-primary/50")}>
                      {n}
                    </button>
                  ))}
                  <div className="flex items-center gap-1.5">
                    <Input type="number" min={1} max={500} value={fetchCountInput}
                      onChange={e => { setFetchCountInput(e.target.value); const n=parseInt(e.target.value); if(n>0) setFetchCount(n); }}
                      className="h-9 w-20 text-sm text-center" placeholder="Custom" />
                    <span className="text-xs text-muted-foreground">custom</span>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Default Category</Label>
                  <select className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                    value={globalCategory} onChange={e => { setGlobalCategory(e.target.value); setGlobalSubcategory(""); }}>
                    <option value="">None</option>
                    {(categories as any[]).map(c => <option key={c.id} value={c.id}>{catLabel(c)}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Default Subcategory</Label>
                  <select className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm disabled:opacity-50"
                    value={globalSubcategory} onChange={e => setGlobalSubcategory(e.target.value)} disabled={!globalCategory}>
                    <option value="">None</option>
                    {filteredSubs.map((s:any) => <option key={s.id} value={s.id}>{subLabel(s)}</option>)}
                  </select>
                </div>
              </div>
              <CategorySizeEditor
                categoryId={globalCategory}
                rows={getSizesForCategory(globalCategory)}
                onChange={updateCurrentSizeRows}
                onReset={resetCurrentSizeRows}
              />
              <Button className="w-full gap-2" onClick={handleFetch} disabled={loadingImages}>
                {loadingImages ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
                Load {fetchCount} Images from R2
              </Button>
            </div>
          </div>
          <div className="bg-gradient-to-br from-primary/5 to-violet-500/5 border border-primary/20 rounded-xl p-5 space-y-4">
            <h3 className="font-semibold flex items-center gap-2"><Info className="w-4 h-4 text-primary" /> How it works</h3>
            <div className="space-y-3">
              {[
                { icon: ImageIcon, t:"Browse R2", d:"Load your most recent photos" },
                { icon: CheckSquare, t:"Select images", d:"Pick individual, all, or first N" },
                { icon: Wand2, t:"AI Auto-Fill", d:"Gemini Vision writes names, descriptions & colors" },
                { icon: Package, t:"Review & Publish", d:"Add colors, sizes, then publish" },
              ].map((item,i) => (
                <div key={i} className="flex gap-3 items-start">
                  <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
                    <item.icon className="w-3.5 h-3.5 text-primary" />
                  </div>
                  <div>
                    <p className="text-sm font-medium">{item.t}</p>
                    <p className="text-xs text-muted-foreground">{item.d}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="border-t border-primary/15 pt-3 space-y-2">
              {/* Gemini / Cloud is the only available AI source */}
              <div className="flex items-center gap-2">
                <Bot className="w-3.5 h-3.5 text-primary shrink-0" />
                <span className="text-xs font-medium text-foreground">AI Source</span>
                <div className="ms-auto px-3 py-1 rounded-md border border-primary/25 bg-primary text-primary-foreground text-xs font-medium">
                  Gemini / Cloud
                </div>
              </div>

              <div className="flex items-start gap-2 text-xs text-muted-foreground">
                <Key className="w-3 h-3 mt-0.5 shrink-0 text-amber-500" />
                <span>Requires <strong>GEMINI_API_KEY</strong> securely configured on the server.</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── STEP 2 ── */}
      {step === 2 && (
        <div className="space-y-3">
          <div className="bg-card border border-border rounded-xl p-3 flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-sm">{mediaImages.length} images</span>
                {selectedImages.size > 0 && (() => {
                  const selGrouped = Array.from(selectedImages).filter(u => imageGroups[u]).length;
                  const selFree = selectedImages.size - selGrouped;
                  return (
                    <span className="text-xs text-primary font-medium">
                      {selectedImages.size} selected
                      {selGrouped > 0 && selFree > 0 && <span className="text-muted-foreground font-normal"> ({selGrouped} grouped · {selFree} free)</span>}
                      {selGrouped > 0 && selFree === 0 && <span className="text-muted-foreground font-normal"> (all grouped)</span>}
                      {selGrouped === 0 && selFree > 0 && <span className="text-muted-foreground font-normal"> (all free)</span>}
                    </span>
                  );
                })()}
                {groupCount > 0 && (
                  <span className="text-xs inline-flex items-center gap-1 text-violet-600 dark:text-violet-400 font-medium">
                    <Layers className="w-3 h-3" />{groupCount} group{groupCount > 1 ? "s" : ""}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button variant="outline" size="sm" onClick={selectAll}><CheckSquare className="w-3.5 h-3.5 me-1" />All</Button>
                <Button variant="outline" size="sm" onClick={deselectAll} disabled={!selectedImages.size}><Square className="w-3.5 h-3.5 me-1" />None</Button>
                <Button variant="outline" size="sm" onClick={copyImageUrls}
                  title="Copy image URLs to paste into ChatGPT/Claude with the import prompt">
                  <Copy className="w-3.5 h-3.5 me-1" />Copy URLs
                </Button>
                <Button variant="outline" size="sm" onClick={downloadAiKit} disabled={downloadingKit}
                  title="Download a ZIP with the renamed photos, a pre-filled template.json, and the AI prompt">
                  {downloadingKit
                    ? <Loader2 className="w-3.5 h-3.5 me-1 animate-spin" />
                    : <Download className="w-3.5 h-3.5 me-1" />}
                  {downloadingKit ? `Building ${aiProgress}%` : "Download AI Kit"}
                </Button>
                {nextCursor && (
                  <div className="flex items-center gap-1">
                    <Input type="number" min={1} max={500} value={loadMoreInput}
                      onChange={e => setLoadMoreInput(e.target.value)}
                      className="h-8 w-16 text-xs text-center" placeholder="50"
                      title="How many more images to load"
                      onKeyDown={e => e.key === "Enter" && fetchImages(nextCursor, parseInt(loadMoreInput) || 50)} />
                    <Button variant="outline" size="sm" onClick={() => fetchImages(nextCursor, parseInt(loadMoreInput) || 50)} disabled={loadingImages}
                      title="Load more images from R2 and add them to the grid below">
                      <RefreshCw className={cn("w-3.5 h-3.5 me-1", loadingImages && "animate-spin")} />
                      {loadingImages ? "Loading…" : "Load More"}
                    </Button>
                  </div>
                )}
                {!nextCursor && mediaImages.length > 0 && (
                  <span className="text-[11px] text-muted-foreground px-1">No more images to load</span>
                )}
                <Button size="sm" variant="ghost" onClick={() => setStep(1)}><ChevronLeft className="w-3.5 h-3.5" /></Button>
              </div>
            </div>
            {/* Manual grouping: tell the AI which photos are the SAME product in different colors */}
            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
              <Layers className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <span className="text-xs text-muted-foreground whitespace-nowrap">Same product?</span>
              <Button size="sm" variant="outline" className="h-7 text-xs px-3" onClick={linkSelected}
                disabled={selectedImages.size < 2}
                title="Select the photos of the SAME product (different colors), then click here to combine them into one product">
                <Link2 className="w-3.5 h-3.5 me-1" />Add ALL selected to group ({selectedImages.size})
              </Button>
              {selectedGroupedCount > 0 && (
                <Button size="sm" variant="ghost" className="h-7 text-xs px-2" onClick={unlinkSelected}>
                  <Unlink className="w-3.5 h-3.5 me-1" />Unlink
                </Button>
              )}
              {groupCount > 0 && (
                <Button size="sm" variant="ghost" className="h-7 text-xs px-2 text-muted-foreground" onClick={clearGroups}>
                  <X className="w-3.5 h-3.5 me-1" />Clear groups
                </Button>
              )}
              <label className="ms-auto flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer select-none"
                title="Let the AI also try to auto-detect same-product photos. Off by default for best accuracy — use manual links instead.">
                <input type="checkbox" checked={autoGroup} onChange={e => setAutoGroup(e.target.checked)} className="accent-primary w-3.5 h-3.5" />
                Auto-detect with AI
              </label>
            </div>
            {/* Per-group select buttons — click to add/remove group from selection */}
            {groupCount > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-2">
                <span className="text-xs text-muted-foreground whitespace-nowrap">Groups:</span>
                {Array.from(new Set(Object.values(imageGroups))).sort((a, b) => a - b).map(gid => {
                  const gUrls = Object.entries(imageGroups).filter(([, g]) => g === gid).map(([u]) => u);
                  const count = gUrls.length;
                  const allSel = gUrls.length > 0 && gUrls.every(u => selectedImages.has(u));
                  return (
                    <span key={gid}
                      className={cn("flex items-center rounded-full font-semibold text-white text-[11px] overflow-hidden ring-offset-1 transition-all",
                        allSel ? "ring-2 ring-white ring-offset-2" : "")}
                      style={{ backgroundColor: groupColor(gid), outline: `2px solid ${groupColor(gid)}` }}>
                      <button onClick={() => selectGroup(gid)}
                        title={allSel ? `Deselect Group ${gid}` : `Add Group ${gid} (${count}) to selection`}
                        className="flex items-center gap-1 h-7 px-2.5 hover:bg-white/15 transition-colors">
                        {allSel ? <CheckSquare className="w-3 h-3" /> : <Layers className="w-3 h-3" />}
                        G{gid} ({count})
                      </button>
                      <button onClick={() => deleteGroup(gid)}
                        title={`Disband Group ${gid} — remove all ${count} images from this group`}
                        className="flex items-center justify-center w-5 h-7 pe-1 hover:bg-black/25 transition-colors cursor-pointer">
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  );
                })}
                <Button size="sm" variant="outline" className="h-7 text-xs px-2.5" onClick={selectAllGroups}
                  title="Add all grouped images to selection">
                  <CheckSquare className="w-3.5 h-3.5 me-1" />All groups
                </Button>
                {mediaImages.some(img => !imageGroups[img.fullUrl]) && (
                  <Button size="sm" variant="outline" className="h-7 text-xs px-2.5" onClick={selectUnassigned}
                    title="Add all unassigned (not in any group) images to selection">
                    <Square className="w-3.5 h-3.5 me-1" />Unassigned
                  </Button>
                )}
                <label className="ms-auto flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer select-none"
                  title="Dim grouped images so ungrouped ones stand out">
                  <input type="checkbox" checked={dimGrouped} onChange={e => setDimGrouped(e.target.checked)} className="accent-primary w-3.5 h-3.5" />
                  Dim grouped
                </label>
              </div>
            )}
            <div className="flex items-center gap-2 border-t border-border pt-2">
              <Hash className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <span className="text-xs text-muted-foreground whitespace-nowrap">Select first</span>
              <Input type="number" min={1} max={mediaImages.length} value={selectNInput}
                onChange={e => setSelectNInput(e.target.value)} className="h-7 w-20 text-sm text-center" placeholder="N"
                onKeyDown={e => e.key==="Enter" && selectFirstN()} />
              <Button size="sm" variant="outline" className="h-7 text-xs px-3" onClick={selectFirstN}>Go</Button>
              <div className="ms-auto flex items-center gap-1.5">
                <Button size="sm" disabled={!selectedImages.size} onClick={() => void generateAI()}
                  className="gap-1.5 bg-gradient-to-r from-violet-600 to-primary hover:opacity-90 shadow">
                  <Wand2 className="w-3.5 h-3.5" /> AI Generate ({selectedImages.size})
                </Button>
                <Button size="sm" variant="outline" disabled={!selectedImages.size} onClick={skipAI}>
                  Manual <ChevronRight className="w-3.5 h-3.5 ms-0.5" />
                </Button>
              </div>
            </div>
          </div>
          {loadingImages && mediaImages.length === 0
            ? <div className="flex flex-col items-center justify-center py-20 gap-3 text-muted-foreground">
                <Loader2 className="w-7 h-7 animate-spin text-primary" />
                <p className="text-sm">Loading images…</p>
              </div>
            : <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8 gap-2">
                {mediaImages.map((img, imgIdx) => {
                  const selected = selectedImages.has(img.fullUrl);
                  const gid = imageGroups[img.fullUrl];
                  const inUse = usedImageUrls.has(img.publicId) || usedImageUrls.has(mediaPublicId(img.fullUrl));
                  return (
                    <button key={img.publicId} onClick={() => toggleImage(img.fullUrl)}
                      className={cn("relative group rounded-lg overflow-hidden border-2 transition-all aspect-square",
                        selected ? "border-primary ring-2 ring-primary/30" : "border-transparent hover:border-primary/40",
                        dimGrouped && gid && !selected ? "opacity-35 saturate-50" : "")}>
                      <img src={img.url} alt="" className="w-full h-full object-cover" loading="lazy" />
                      <div className={cn("absolute inset-0 transition-all", selected ? "bg-primary/20" : "bg-black/0 group-hover:bg-black/10")} />
                      {inUse && !selected && (
                        <span className="absolute bottom-1 left-1 text-[8px] font-semibold bg-amber-500 text-white px-1 py-px rounded leading-tight z-10">In use</span>
                      )}
                      {/* View large (does not toggle selection) */}
                      <span role="button" tabIndex={-1} title="View large"
                        onClick={e => { e.stopPropagation(); e.preventDefault(); setLightboxIndex(imgIdx); }}
                        className="absolute top-1.5 left-1.5 w-6 h-6 rounded-md bg-black/45 hover:bg-black/75 text-white items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-zoom-in hidden sm:flex">
                        <ZoomIn className="w-3.5 h-3.5" />
                      </span>
                      <div className={cn("absolute top-1.5 right-1.5 w-4 h-4 rounded-full border-2 border-white flex items-center justify-center",
                        selected ? "bg-primary" : "bg-black/30")}>
                        {selected && <Check className="w-2.5 h-2.5 text-white" />}
                      </div>
                      {gid && (
                        <div className="absolute bottom-1.5 left-1.5 flex items-center gap-0.5 ps-1.5 pe-0.5 h-4 rounded-full text-[9px] font-bold text-white shadow ring-1 ring-white/60"
                          style={{ backgroundColor: groupColor(gid) }} title={`Group ${gid} — same product, different color`}>
                          <Layers className="w-2 h-2" />{gid}
                          <span role="button" tabIndex={-1} title={`Remove from Group ${gid}`}
                            onClick={e => { e.stopPropagation(); e.preventDefault();
                              setImageGroups(prev => { const n = { ...prev }; delete n[img.fullUrl]; return n; }); }}
                            className="flex items-center justify-center w-3 h-3 rounded-full bg-black/30 hover:bg-black/60 transition-colors cursor-pointer">
                            <X className="w-2 h-2" />
                          </span>
                        </div>
                      )}
                      {/* Per-image group button — Problem 1 fix */}
                      <span role="button" tabIndex={-1}
                        title="Add to group"
                        onClick={e => openGroupPopover(img.fullUrl, e)}
                        className={cn(
                          "absolute bottom-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center transition-all z-10 cursor-pointer",
                          stagedForGroup.has(img.fullUrl)
                            ? "bg-violet-500 text-white opacity-100"
                            : "bg-black/50 text-white opacity-0 group-hover:opacity-100 hover:bg-black/80"
                        )}>
                        {stagedForGroup.has(img.fullUrl) ? <Check className="w-2.5 h-2.5" /> : <Plus className="w-2.5 h-2.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
          }
          {lightboxIndex !== null && (
            <Lightbox images={mediaImages} index={lightboxIndex}
              setIndex={setLightboxIndex} onClose={() => setLightboxIndex(null)} />
          )}
        </div>
      )}

      {/* ── Fixed popover for per-image group button (Problem 1) ── */}
      {groupPopoverUrl && groupPopoverPos && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => { setGroupPopoverUrl(null); setGroupPopoverPos(null); }} />
          <div className="fixed z-50 bg-background border border-border rounded-xl shadow-2xl p-1.5 min-w-44 text-sm"
            style={{ top: groupPopoverPos.top, left: groupPopoverPos.left }}>
            <button className="w-full text-left px-3 py-2 rounded-lg hover:bg-muted flex items-center gap-2 text-xs"
              onClick={() => { toggleStaged(groupPopoverUrl); setGroupPopoverUrl(null); setGroupPopoverPos(null); }}>
              <Layers className="w-3.5 h-3.5 text-violet-500" />
              {stagedForGroup.has(groupPopoverUrl) ? "Remove from staged" : "Stage for multi-select"}
            </button>
            {Array.from(new Set(Object.values(imageGroups))).sort((a, b) => a - b).map(gid => (
              <button key={gid} className="w-full text-left px-3 py-2 rounded-lg hover:bg-muted flex items-center gap-2 text-xs"
                onClick={() => { setImageGroups(prev => ({ ...prev, [groupPopoverUrl]: gid })); setGroupPopoverUrl(null); setGroupPopoverPos(null); }}>
                <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: groupColor(gid) }} />
                Add to Group {gid}
              </button>
            ))}
            <button className="w-full text-left px-3 py-2 rounded-lg hover:bg-muted flex items-center gap-2 text-xs"
              onClick={() => { setCreateGroupSingleUrl(groupPopoverUrl); setNewGroupName(""); setGroupPopoverUrl(null); setGroupPopoverPos(null); }}>
              <Plus className="w-3.5 h-3.5 text-primary" />
              Create new group with this
            </button>
          </div>
        </>
      )}

      {/* ── "Create group" dialog for single-image button (Problem 1) ── */}
      {createGroupSingleUrl && (
        <Dialog open onOpenChange={() => setCreateGroupSingleUrl(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Create new group</DialogTitle></DialogHeader>
            <p className="text-sm text-muted-foreground">This image will be the first member of the group. Stage more images to add them.</p>
            <Input placeholder="Group label (optional)" value={newGroupName} onChange={e => setNewGroupName(e.target.value)} />
            <DialogFooter>
              <Button variant="outline" onClick={() => setCreateGroupSingleUrl(null)}>Cancel</Button>
              <Button onClick={() => {
                const id = nextGroupId;
                setImageGroups(prev => ({ ...prev, [createGroupSingleUrl!]: id }));
                setNextGroupId(id + 1);
                setCreateGroupSingleUrl(null);
                toast({ title: `Group ${id} created`, description: "Stage more images then click '+ G${id}' to add them." });
              }}>Create Group {nextGroupId}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* ── Staged floating bar (Problem 1) — independent from main selection ── */}
      {step === 2 && stagedForGroup.size >= 2 && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-2.5 rounded-2xl shadow-2xl border border-violet-400 bg-violet-950/95 backdrop-blur-sm flex-wrap max-w-lg justify-center">
          <Layers className="w-3.5 h-3.5 text-violet-300" />
          <span className="text-xs font-medium text-violet-200 whitespace-nowrap">
            {stagedForGroup.size} staged
          </span>
          <div className="w-px h-4 bg-violet-700" />
          <Button size="sm" className="h-7 text-xs px-3 bg-violet-600 hover:bg-violet-500 text-white border-0"
            onClick={createGroupFromStaged}
            title="Create a new group from staged images">
            <Link2 className="w-3.5 h-3.5 me-1" />Create Group
          </Button>
          {Array.from(new Set(Object.values(imageGroups))).sort((a, b) => a - b).map(gid => (
            <button key={gid}
              onClick={() => addStagedToExistingGroup(gid)}
              title={`Add staged images to Group ${gid}`}
              className="h-7 text-[11px] px-2.5 rounded-full border font-semibold text-white flex items-center gap-1 hover:opacity-85"
              style={{ backgroundColor: groupColor(gid), borderColor: groupColor(gid) }}>
              + G{gid}
            </button>
          ))}
          <Button size="sm" variant="ghost" className="h-7 text-xs px-2 text-violet-300 hover:text-white hover:bg-violet-800"
            onClick={() => setStagedForGroup(new Set())}>
            <X className="w-3.5 h-3.5" />
          </Button>
        </div>
      )}

      {/* ── Floating Link bar — visible while scrolled down in step 2 ── */}
      {step === 2 && selectedImages.size >= 1 && (() => {
        const existingGroupIds = Array.from(new Set(Object.values(imageGroups))).sort((a, b) => a - b);
        const unassignedCount = Array.from(selectedImages).filter(u => !imageGroups[u]).length;
        return (
          <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-2.5 rounded-2xl shadow-2xl border border-border bg-background/95 backdrop-blur-sm flex-wrap max-w-lg justify-center">
            <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">
              {selectedImages.size} selected
            </span>
            <div className="w-px h-4 bg-border" />
            {/* New group from ALL selected */}
            <Button size="sm" className="h-7 text-xs px-3" onClick={linkSelected}
              disabled={unassignedCount < 2}
              title="Group ALL currently selected photos together">
              <Link2 className="w-3.5 h-3.5 me-1" />Add ALL selected to group
            </Button>
            {/* Add to existing groups */}
            {existingGroupIds.map(gid => (
              <button key={gid}
                onClick={() => addSelectedToGroup(gid)}
                disabled={unassignedCount === 0}
                title={`Add selected unassigned photos to Group ${gid}`}
                className="h-7 text-[11px] px-2.5 rounded-full border font-semibold text-white disabled:opacity-40 flex items-center gap-1"
                style={{ backgroundColor: groupColor(gid), borderColor: groupColor(gid) }}>
                + G{gid}
              </button>
            ))}
            {selectedGroupedCount > 0 && (
              <Button size="sm" variant="outline" className="h-7 text-xs px-2" onClick={unlinkSelected}>
                <Unlink className="w-3.5 h-3.5 me-1" />Unlink
              </Button>
            )}
            <Button size="sm" variant="ghost" className="h-7 text-xs px-2 text-muted-foreground" onClick={deselectAll}>
              <X className="w-3.5 h-3.5" />
            </Button>
          </div>
        );
      })()}

      {/* ── STEP 3 ── */}
      {step === 3 && (() => {
        const total = aiRun?.urls.length || aiCount.total || 0;
        const done = aiRun ? aiRun.done.length : aiCount.done;
        const percent = total ? Math.min(100, Math.round((done / total) * 100)) : 0;
        // Stopped half way (the page or the browser was closed): the answers so far are saved.
        if (!aiActive) {
          return (
            <div className="flex flex-col items-center justify-center py-16 gap-4 text-center" data-testid="panel-ai-stopped">
              <div className="w-14 h-14 rounded-2xl bg-muted flex items-center justify-center">
                <Bot className="w-7 h-7 text-muted-foreground" />
              </div>
              {aiRun ? (
                <>
                  <div>
                    <h3 className="font-bold text-lg">{tx(`توقف الذكاء الاصطناعي عند ${done} من ${total}`, `The AI stopped at ${done} of ${total}`)}</h3>
                    <p className="text-muted-foreground text-sm mt-1 max-w-md">
                      {tx(`الـ ${done} الجاهزة محفوظة ولن تُدفع مرة ثانية. أكمل الباقي (${total - done}) فقط، أو راجع الجاهز الآن.`,
                        `The ${done} ready ones are saved and won't be paid for again. Continue only the rest (${total - done}), or review the ready ones now.`)}
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2">
                    {done < total && (
                      <Button onClick={() => void generateAI(true)} className="gap-1.5" data-testid="button-ai-continue">
                        <Wand2 className="w-4 h-4" /> {tx(`أكمل الباقي (${total - done})`, `Continue the rest (${total - done})`)}
                      </Button>
                    )}
                    <Button variant="outline" onClick={stopAiRunHere} data-testid="button-ai-review-ready">
                      {done < total ? tx(`راجع الجاهز (${done})`, `Review the ready ones (${done})`) : tx("راجع المنتجات", "Review the products")}
                    </Button>
                  </div>
                </>
              ) : (
                <Button variant="outline" onClick={() => setStep(generatedProducts.length ? 4 : 2)}>
                  {generatedProducts.length ? tx("راجع المنتجات", "Review the products") : tx("رجوع لاختيار الصور", "Back to the photos")}
                </Button>
              )}
            </div>
          );
        }
        return (
          <div className="flex flex-col items-center justify-center py-20 gap-5">
            <div className="relative">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-violet-500 to-primary flex items-center justify-center shadow-xl">
                <Bot className="w-8 h-8 text-white" />
              </div>
              <div className="absolute inset-0 rounded-2xl bg-primary/20 animate-ping" />
            </div>
            <div className="text-center">
              <h3 className="font-bold text-lg">Analyzing images with AI…</h3>
              <p className="text-muted-foreground text-sm mt-1">
                {tx("تُحفظ كل نتيجة فور وصولها، ويمكنك مغادرة الصفحة والعودة لاحقاً.", "Each result is saved as it arrives; you can leave this page and come back.")}
              </p>
            </div>
            <div className="w-56 bg-muted rounded-full h-1.5 overflow-hidden">
              <div className="h-full bg-gradient-to-r from-violet-500 to-primary rounded-full transition-all duration-500"
                style={{ width: `${percent}%` }} />
            </div>
            <p className="text-xs text-muted-foreground">
              {percent}% — {done}/{total || selectedImages.size} done
              {aiEtaMs != null && aiEtaMs > 0 && <> · ~{formatEta(aiEtaMs)} left</>}
            </p>
          </div>
        );
      })()}

      {/* ── STEP 4 ── */}
      {step === 4 && (
        <div className="space-y-4">
          {publishResults && (
            <div className={cn("flex items-center gap-3 p-4 rounded-xl border",
              publishResults.errors?.length
                ? "bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/20 dark:border-amber-800/40 dark:text-amber-300"
                : "bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/20 dark:border-emerald-800/40 dark:text-emerald-300")}>
              <Check className="w-5 h-5 shrink-0" />
              <div>
                <p className="font-semibold">{tx(`تم نشر ${countOfProducts(publishResults.created, true)}`, `${publishResults.created} products published`)}</p>
                {publishResults.errors?.length > 0 && <p className="text-sm">{tx(`لم يُنشر: ${publishResults.errors.length}`, `${publishResults.errors.length} failed`)}</p>}
              </div>
              <Button variant="ghost" size="sm" className="ms-auto" onClick={() => r2BulkDraft.clear()}>{tx("البدء من جديد", "Start over")}</Button>
            </div>
          )}

          {/* What most of them share, set once: each part goes to every product */}
          {generatedProducts.length > 0 && (
            <section className="space-y-4 rounded-2xl border border-border bg-card p-4" data-testid="bulk-for-all">
              <h3 className="font-sans text-sm font-bold">{tx("لكل المنتجات", "For every product")}</h3>
              <div className="grid grid-cols-2 gap-x-3 gap-y-4 lg:grid-cols-4 lg:gap-x-5">
                <div>
                  <label className={fieldLabel}>{tx("الفئة", "Category")}</label>
                  <span className="relative block">
                  <select className={cn("h-11 w-full appearance-none rounded-xl border bg-background pe-9 ps-3 text-sm focus:border-foreground focus:outline-none", !globalCategory && generatedProducts.some(p => !p.categoryId) ? "border-amber-400" : "border-border")}
                    value={globalCategory} onChange={e => changeGlobalCategoryForAll(e.target.value)}
                    data-testid="select-bulk-category-all">
                    <option value="">{tx("اختر الفئة", "Choose a category")}</option>
                    {(categories as any[]).map(c => <option key={c.id} value={c.id}>{catLabel(c)}</option>)}
                  </select>
                  <ChevronDown className="pointer-events-none absolute end-3 top-3.5 h-4 w-4 text-muted-foreground" />
                  </span>
                </div>
                <div>
                  <label className={fieldLabel}>{tx("الفئة الفرعية", "Subcategory")}</label>
                  <span className="relative block">
                  <select className="h-11 w-full appearance-none rounded-xl border border-border bg-background pe-9 ps-3 text-sm focus:border-foreground focus:outline-none disabled:opacity-50"
                    value={globalSubcategory} onChange={e => changeGlobalSubcategoryForAll(e.target.value)} disabled={!globalCategory}
                    data-testid="select-bulk-subcategory-all">
                    <option value="">{tx("بدون فئة فرعية", "None")}</option>
                    {filteredSubs.map((s: any) => <option key={s.id} value={s.id}>{subLabel(s)}</option>)}
                  </select>
                  <ChevronDown className="pointer-events-none absolute end-3 top-3.5 h-4 w-4 text-muted-foreground" />
                  </span>
                </div>
                {([
                  { key: "cost", sign: "$", label: tx("التكلفة (اختياري)", "Cost (optional)"), value: globalCost, set: setGlobalCost, apply: applyGlobalCost },
                  { key: "price", sign: "₪", label: tx("السعر", "Price"), value: globalPrice, set: setGlobalPrice, apply: applyGlobalPrice },
                ]).map(field => (
                  <div key={field.key}>
                    <label className={fieldLabel}>{field.label}</label>
                    <span className="flex h-11 items-center gap-1.5 rounded-xl border border-border bg-background pe-1 ps-3 transition-colors focus-within:border-foreground">
                      <input type="text" inputMode="decimal" dir="ltr" value={field.value} placeholder="0" onChange={e => field.set(typedAmount(e.target.value))}
                        onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); field.apply(); } }}
                        className="w-0 min-w-0 flex-1 bg-transparent text-end text-base font-bold tabular-nums outline-none placeholder:text-muted-foreground/40" data-testid={`input-bulk-${field.key}-all`} />
                      <span className="text-sm font-semibold text-muted-foreground">{field.sign}</span>
                      <button type="button" disabled={!field.value.trim()} onClick={field.apply} className="ms-1 h-9 shrink-0 rounded-lg bg-foreground px-3 text-xs max-sm:px-2.5 font-bold text-background transition-opacity disabled:opacity-25" data-testid={`button-bulk-apply-${field.key}-all`}><span className="sm:hidden">{tx("تطبيق", "Apply")}</span><span className="max-sm:hidden">{tx("تطبيق على الكل", "Apply to all")}</span></button>
                    </span>
                    {field.key === "cost" && parseCostUsd(globalCost) !== null && (
                      <p className="mt-1.5 text-xs text-muted-foreground" data-testid="text-bulk-cost-all-suggestion">
                        {tx("السعر المقترح:", "Suggested price:")} <span className="font-bold text-foreground" dir="ltr">₪{suggestedPriceIls(parseCostUsd(globalCost)!)}</span>
                      </p>
                    )}
                  </div>
                ))}
              </div>
              <div>
                <span className={fieldLabel}>{tx("المقاسات والكميات", "Sizes and quantities")}</span>
                <div data-row className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                  <SizeStrip rows={allSizes} testId="bulk-all" onChange={setAllSizes}
                    offered={globalCategory ? getQuickSizes(globalCategory) : [...SHOES_SIZES, ...CLOTHES_SIZES]} />
                  <button type="button" onClick={applySizesToAll} disabled={!allSizes.length} className="h-10 shrink-0 rounded-xl bg-foreground px-4 text-xs font-bold text-background transition-opacity disabled:opacity-25 max-lg:h-11" data-testid="button-bulk-apply-sizes-all">{tx("تطبيق على الكل", "Apply to all")}</button>
                </div>
              </div>
            </section>
          )}
          {(() => {
            // Products without a category never show in a shop section, so this is said before publishing.
            const missing = globalCategory ? 0 : generatedProducts.filter(p => !p.categoryId).length;
            if (!missing) return null;
            return (
              <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800/50 dark:bg-amber-950/20 dark:text-amber-300"
                data-testid="text-bulk-missing-category">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {tx(
                    `${missing} منتج بدون فئة، ولن يظهر في أي قسم من أقسام المتجر. اختر الفئة لكل المنتجات أعلاه، أو من تفاصيل المنتج.`,
                    `${missing} product(s) have no category, so they won't show in any shop section. Choose one for all above, or in the product's details.`,
                  )}
                </span>
              </div>
            );
          })()}

          {/* The products, one under the other */}
          {generatedProducts.length > 0 && (
            <div className="flex items-center justify-between gap-3 px-3">
              <button type="button" role="checkbox" aria-checked={allChosen ? true : chosenCount ? "mixed" : false} onClick={() => setChosen(allChosen ? new Set() : new Set(generatedProducts.map(p => p.imageUrl)))} className="group/tick flex h-11 items-center gap-2.5 text-sm font-semibold" data-testid="checkbox-bulk-all">
                <TickBox on={allChosen} some={chosenCount > 0} />{tx("تحديد الكل", "Select all")}
              </button>
              <button type="button" onClick={() => setAskRemoveAll(true)} className="-me-3 flex h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-red-600 transition-colors hover:bg-red-50 dark:hover:bg-red-950/30" data-testid="button-bulk-remove-all">
                <Trash2 className="h-4 w-4" />{tx("حذف الكل", "Remove all")}
              </button>
            </div>
          )}
          <AlertDialog open={askRemoveAll} onOpenChange={setAskRemoveAll}>
            <AlertDialogContent className="w-[calc(100%-1.5rem)] max-w-sm rounded-2xl sm:rounded-2xl" data-testid="dialog-bulk-remove-all">
              <AlertDialogHeader className="text-start sm:text-start">
                <AlertDialogTitle>{tx(`حذف ${countOfProducts(generatedProducts.length, true)} من القائمة؟`, `Remove ${countOfProducts(generatedProducts.length)} from the list?`)}</AlertDialogTitle>
                <AlertDialogDescription>{tx("تبقى الصور محفوظة في مكتبة الصور.", "The photos stay in the photo library.")}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="flex-row gap-2 sm:space-x-0">
                <AlertDialogCancel className="mt-0 h-11 flex-1 rounded-xl">{tx("إلغاء", "Cancel")}</AlertDialogCancel>
                <AlertDialogAction onClick={() => removeProducts(generatedProducts.map(p => p.imageUrl))} className="h-11 flex-1 rounded-xl border-red-600 bg-red-600 font-bold text-white hover:bg-red-700" data-testid="button-bulk-remove-all-yes">{tx("حذف الكل", "Remove all")}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <div className="space-y-2.5">
            {generatedProducts.map((product, idx) => (
              <ProductRow key={product.imageUrl} product={product} idx={idx}
                categories={categories as any[]} subcategories={subcategories as any[]}
                chosen={chosen.has(product.imageUrl)} onChoose={chooseProduct}
                onUpdate={updateProduct} onRemove={removeProducts} onPhoto={setPhotoShown}
                getSizesForCategory={sizesForCategory}
                usedImageUrls={usedImageUrls} usedVideoUrls={usedVideoUrls} />
            ))}
            <button type="button" onClick={() => setStep(2)}
              className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-foreground/25 text-sm font-semibold text-muted-foreground transition-colors hover:border-foreground hover:text-foreground" data-testid="button-bulk-add-more">
              <Plus className="h-4 w-4" />{tx("إضافة صور أخرى", "Add more photos")}
            </button>
          </div>
          {photoShown !== null && generatedProducts[photoShown] && (
            <Lightbox images={generatedProducts.map(p => ({ publicId: p.imageUrl, url: optimizeCloudinaryUrl(p.imageUrl, 200) || p.imageUrl, fullUrl: optimizeCloudinaryUrl(p.imageUrl, 1200) || p.imageUrl }))}
              index={photoShown} setIndex={setPhotoShown} onClose={() => setPhotoShown(null)} />
          )}

          {/* Always in sight: how many are ready, and publishing them */}
          {generatedProducts.length > 0 && (
            <div className="sticky bottom-3 z-30 flex items-center gap-2.5 rounded-2xl border border-border bg-background/95 p-2.5 ps-4 shadow-[0_12px_40px_-12px_rgba(0,0,0,0.35)] backdrop-blur" data-sticky-bar data-testid="bulk-publish-bar">
              {chosenCount > 0 ? (
                <>
                  <p className="min-w-0 flex-1 text-sm font-bold leading-snug" data-testid="text-bulk-chosen">{tx(`تم تحديد ${countOfProducts(chosenCount, true)}`, `${countOfProducts(chosenCount)} selected`)}</p>
                  <Button variant="outline" onClick={() => setChosen(new Set())} className="h-11 shrink-0 rounded-xl" data-testid="button-bulk-choose-none">{tx("إلغاء", "Cancel")}</Button>
                  <Button onClick={() => removeProducts(Array.from(chosen))} className="h-11 shrink-0 gap-2 rounded-xl border-red-600 bg-red-600 px-5 text-sm font-bold text-white hover:bg-red-700" data-testid="button-bulk-remove-chosen">
                    <Trash2 className="h-4 w-4" />{tx("حذف المحدد", "Remove")}
                  </Button>
                </>
              ) : (
                <>
                  <p className="min-w-0 flex-1 text-sm font-bold leading-snug">
                    {countOfProducts(generatedProducts.length)}
                    {generatedProducts.length > readyCount && (
                      <button type="button" onClick={() => document.querySelector("[data-missing]")?.scrollIntoView({ behavior: "smooth", block: "center" })}
                        className="ms-2 font-semibold text-amber-600 underline-offset-4 hover:underline" data-testid="button-bulk-missing">
                        {tx(`${generatedProducts.length - readyCount} بدون اسم أو سعر`, `${generatedProducts.length - readyCount} without a name or price`)}
                      </button>
                    )}
                  </p>
                  <Button variant="outline" onClick={() => setStep(2)} className="h-11 shrink-0 rounded-xl max-sm:hidden" data-testid="button-bulk-back">{tx("رجوع", "Back")}</Button>
                  <Button onClick={handlePublish} disabled={publishing || readyCount === 0} className="h-11 shrink-0 gap-2 rounded-xl px-5 text-sm font-bold" data-testid="button-bulk-publish">
                    {publishing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    {tx(`نشر ${countOfProducts(readyCount, true)}`, `Publish ${countOfProducts(readyCount)}`)}
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
