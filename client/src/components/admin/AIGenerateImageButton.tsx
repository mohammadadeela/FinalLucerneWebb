import { tx, useLanguage } from "@/i18n";
import { useState } from "react";
import { Bot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

interface AIGenerateImageButtonProps {
  /** Builds the text prompt at click time (so it always reflects the latest
   *  name/category the admin has typed in, without needing to re-render). */
  getPrompt: () => string;
  /** Called with the generated (already-uploaded) image URL. */
  onGenerated: (url: string) => void;
  aspect?: "square" | "portrait" | "landscape";
  /** The storefront photo slot this image is for — the server adds that slot's composition rule. */
  slot?: string;
  /** Whose products the photo shows; any of the shop's without one. */
  subcategoryId?: number;
  categoryId?: number;
  /** The products on sale, for the sale page's banner. */
  onSale?: boolean;
  size?: "sm" | "default";
  /** Extra classes, e.g. to make it full-width to match a neighboring button. */
  className?: string;
  disabled?: boolean;
}

/**
 * "Generate with AI" button for admin image fields. The admin types a name /
 * category / description first (that's what getPrompt() reads), then clicks
 * to generate — same button shape everywhere: hero banners, category tiles,
 * subcategory thumbnails, category circle images.
 */
export default function AIGenerateImageButton({
  getPrompt,
  onGenerated,
  aspect = "landscape",
  slot,
  subcategoryId,
  categoryId,
  onSale,
  size = "sm",
  className = "",
  disabled = false,
}: AIGenerateImageButtonProps) {
  useLanguage(); // re-render when the admin language changes
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();

  const handleClick = async () => {
    const prompt = getPrompt().trim();
    if (!prompt) {
      toast({
        title: tx("اكتب اسماً أو وصفاً أولاً", "Write a name or description first"),
        description: tx("أدخل اسم الفئة أو التصنيف قبل التوليد بالذكاء الاصطناعي", "Enter the category or subcategory name before generating with AI"),
        variant: "destructive",
      });
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/admin/ai-generate-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, aspect, slot, subcategoryId, categoryId, onSale }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          data?.noKey
            ? tx("ميزة الذكاء الاصطناعي غير مفعّلة على الخادم (مفتاح API غير موجود)", "AI is not enabled on the server (the API key is missing)")
            : data?.message || tx("فشل توليد الصورة", "Image generation failed"),
        );
      }
      if (data.url) {
        onGenerated(data.url);
        toast({ title: tx("تم توليد الصورة بنجاح", "Image generated") });
      } else {
        throw new Error(tx("لم يتم إرجاع رابط الصورة", "No image link was returned"));
      }
    } catch (err: any) {
      toast({
        title: tx("فشل التوليد", "Generation failed"),
        description: err?.message || tx("يرجى المحاولة مرة أخرى", "Please try again"),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      size={size}
      onClick={handleClick}
      disabled={disabled || loading}
      className={`shrink-0 gap-1.5 border-primary/30 text-primary hover:bg-primary/10 hover:text-primary ${className}`}
      title={tx("توليد صورة بالذكاء الاصطناعي", "Generate an image with AI")}
      data-testid="button-ai-generate-image"
    >
      {loading ? (
        <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
      ) : (
        <Bot className="w-4 h-4" />
      )}
      <span className="text-xs font-medium whitespace-nowrap">
        {loading ? tx("جارِ التوليد...", "Generating...") : tx("توليد بالذكاء الاصطناعي", "Generate with AI")}
      </span>
    </Button>
  );
}
