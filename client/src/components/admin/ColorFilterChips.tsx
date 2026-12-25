import { Check } from "lucide-react";
import { COLOR_FAMILIES, colorFamiliesOf, familiesInName, nameOfColorCode, type ColorFamily } from "@/lib/colorFamilies";

/* Which colours of the shop's filter a piece is found under. The colour's name picks its own (جملي → بني)
   and that one can't be taken off; a piece in several colours gets the others here. Pressing one before the
   colour has a name names it. */

type Chosen = { name?: string; colorCode?: string; colorTags?: string[] };

const isLight = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 200;
};

export function ColorFilterChips({ variant, ar, testId, onChange, small }: {
  variant: { name: string; colorCode: string; colorTags: string[] };
  ar: boolean;
  testId: string;
  onChange: (patch: Chosen) => void;
  small?: boolean;
}) {
  const lang = ar ? "ar" : "en";
  const unnamed = !variant.name.trim();
  const named = familiesInName(variant.name);
  const shown = unnamed ? variant.colorTags : colorFamiliesOf(variant);
  const toggle = (family: ColorFamily) => {
    if (named.includes(family.key)) return;
    if (shown.includes(family.key)) return onChange({ colorTags: shown.filter((key) => key !== family.key) });
    const [first] = family.members;
    onChange({
      colorTags: [...shown, family.key],
      ...(unnamed && !shown.length ? { name: ar ? first.nameAr : first.nameEn, colorCode: first.hex } : {}),
    });
  };
  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium">{ar ? "بأي لون بتنلاقى بالفلتر" : "Found in the filter under"}</p>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
            {ar ? "بمشي لحاله مع اسم اللون. زيد لون تاني بس إذا القطعة بأكثر من لون." : "It follows the colour's name. Add another only when the piece has more than one colour."}
          </p>
        </div>
        {shown.some((key) => !named.includes(key)) && (
          <button type="button" onClick={() => onChange({ colorTags: [...named] })} className="shrink-0 text-[11px] text-muted-foreground underline hover:text-destructive" data-testid={`button-clear-colors-${testId}`}>
            {ar ? "مسح" : "Clear"}
          </button>
        )}
      </div>
      <div className={`flex flex-wrap rounded-md border border-border bg-muted/20 ${small ? "gap-1 p-1.5" : "gap-1.5 p-2"}`}>
        {COLOR_FAMILIES.map((family) => {
          const on = shown.includes(family.key), fixed = named.includes(family.key);
          return (
            <button
              key={family.key}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(family)}
              title={fixed ? (ar ? "من اسم اللون" : "From the colour's name") : nameOfColorCode(family.hex, lang)}
              className={`inline-flex items-center gap-1.5 rounded-full border transition-all ${small ? "px-2 py-1 text-[11px]" : "px-2.5 py-1 text-xs"} ${on ? "border-foreground bg-foreground text-background shadow-sm" : "border-border bg-background hover:border-foreground/50"} ${fixed ? "cursor-default" : ""}`}
              data-testid={`button-${testId}-color-tag-${family.key}`}
            >
              <span className={`h-3.5 w-3.5 rounded-full border ${isLight(family.hex) ? "border-gray-300" : "border-transparent"}`} style={family.swatch ? { backgroundImage: family.swatch } : { backgroundColor: family.hex }} />
              {ar ? family.nameAr : family.nameEn}
              {fixed && <Check className="h-3 w-3" strokeWidth={3} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
