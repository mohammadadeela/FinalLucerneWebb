import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    /* fall through to the older way */
  }
  try {
    const field = document.createElement("textarea");
    field.value = value;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    const ok = document.execCommand("copy");
    field.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * The product's number, shown to the shopper as a small pill. Pressing it copies the
 * number, so she can send it to the shop (WhatsApp, Instagram) to ask about the piece —
 * photos cannot be saved or captured, the number is how a piece is pointed at.
 */
export function ProductNumber({ id, isAr, className }: { id: number; isAr: boolean; className?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    const ok = await copyText(String(id));
    if (!ok) return;
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <button
      type="button"
      onClick={copy}
      className={`group inline-flex w-fit items-center gap-2 rounded-full border px-3 py-1.5 text-[13px] leading-none transition-colors duration-200 sm:text-sm ${
        copied
          ? "border-emerald-600/30 bg-emerald-50 text-emerald-700"
          : "border-border bg-white text-muted-foreground hover:border-foreground/30 hover:text-foreground active:bg-muted"
      } ${className ?? ""}`}
      aria-label={isAr ? `رقم المنتج ${id} — اضغطي للنسخ` : `Product number ${id} — press to copy`}
      title={isAr ? "اضغطي لنسخ رقم المنتج" : "Press to copy the product number"}
      data-testid="button-copy-product-number"
    >
      <span>{isAr ? "رقم المنتج" : "Product no."}</span>
      <span className="ltr-num font-semibold tracking-wide text-foreground" dir="ltr" data-testid="text-product-number">
        {id}
      </span>
      {copied ? (
        <>
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="font-medium" aria-live="polite">{isAr ? "تم النسخ" : "Copied"}</span>
        </>
      ) : (
        <Copy className="h-3.5 w-3.5 opacity-60 transition-opacity group-hover:opacity-100" aria-hidden="true" />
      )}
    </button>
  );
}
