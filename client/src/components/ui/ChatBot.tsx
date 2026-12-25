import { glideTo } from "@/lib/glide";
import { lockPage } from "@/lib/page-lock";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { ArrowUp, Check, MessageCircle, RotateCcw, ShoppingBag, X } from "lucide-react";
import { useLanguage } from "@/i18n";
import { useFloatingWidgets } from "@/components/ui/DismissTarget";
import { useDraggableWidget } from "@/hooks/use-draggable-widget";
import { useAuth } from "@/hooks/use-auth";
import { useCart, useGuestCart } from "@/store/use-cart";
import { useCartDrawer } from "@/store/use-cart-drawer";
import { unwrapApiResponse } from "@/lib/queryClient";
import { trackProductEvent } from "@/lib/tracking";
import { optimizeCloudinaryUrl } from "@/lib/utils";
import { readChatStream } from "@/lib/chatStream";

/* Lucy, the store assistant.
   The answers come from the server (/api/chat), where a language model reads the
   store's real products, orders and policies. This file is only the chat window:
   a full-screen sheet on phones, a floating panel on larger screens.

   The answer arrives as a stream: the words show while Lucy writes them, then the
   product cards and buttons follow. With every message the window also tells the server
   which page is open and what is in a guest's cart, so "is 38 available?" on a product
   page, or "how much more for free delivery?", can be answered without asking back. */

interface ChatButton { label: string; url: string }
interface ChatProduct { id: number; name: string; price: number; salePrice: number | null; image: string; url: string }
/** Something Lucy prepared and the customer confirms with a tap. */
interface ChatAction { type: "add_to_cart"; productId: number; color: string | null; size: string | null; label: string }
type ActionState = "working" | "done" | "failed";
interface Message {
  id: string;
  role: "user" | "assistant";
  text: string;
  buttons?: ChatButton[];
  products?: ChatProduct[];
  actions?: ChatAction[];
  suggestions?: string[];
  failed?: boolean;
}

const STORE_KEY = "lucerne-chat-v2";
const FAB = 52;

const COPY = {
  ar: {
    name: "لوسي",
    role: "مساعدة لوسيرن",
    hello: "أهلاً، بماذا أساعدك؟",
    placeholder: "اكتبي سؤالك",
    starters: ["ما الجديد لديكم؟", "أين وصل طلبي؟", "ساعديني في معرفة مقاسي", "كم يستغرق التوصيل؟"],
    productStarters: ["ما المقاسات المتوفرة؟", "ما الذي يناسبها؟", "ساعديني في معرفة مقاسي", "كم التوصيل؟"],
    cartStarters: ["كم باقي للتوصيل المجاني؟", "ما طرق الدفع؟", "كم يستغرق التوصيل؟", "كيف التبديل؟"],
    viewCart: "عرض السلة",
    soldOut: "نفدت هذه القطعة، جربي مقاس أو لون آخر.",
    open: "افتحي المحادثة",
    close: "إغلاق",
    reset: "محادثة جديدة",
    send: "إرسال",
    error: "لم تصل رسالتكِ. تأكدي من الاتصال بالإنترنت وحاولي مرة أخرى.",
    retry: "إعادة المحاولة",
  },
  en: {
    name: "Lucy",
    role: "Lucerne assistant",
    hello: "Hi, how can I help?",
    placeholder: "Ask anything",
    starters: ["What's new?", "Where is my order?", "Help me find my size", "How long is delivery?"],
    productStarters: ["Which sizes are in stock?", "What goes with it?", "Help me find my size", "How much is delivery?"],
    cartStarters: ["How much more for free delivery?", "How can I pay?", "How long is delivery?", "How do exchanges work?"],
    viewCart: "View cart",
    soldOut: "This one just sold out. Try another size or colour.",
    open: "Open chat",
    close: "Close",
    reset: "New chat",
    send: "Send",
    error: "Your message didn't go through. Check your connection and try again.",
    retry: "Try again",
  },
};

/* Reads the CSS zoom applied to <html> on some desktop pages. Pointer positions are
   in zoomed pixels while inline left/top are not, so dragging has to convert. */
function pageZoom(): number {
  const z = parseFloat(getComputedStyle(document.documentElement).zoom || "1");
  return Number.isFinite(z) && z > 0 ? z : 1;
}

function loadMessages(): Message[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORE_KEY) || "[]");
    return Array.isArray(saved) ? saved.slice(-40) : [];
  } catch {
    return [];
  }
}

const price = (n: number) => `₪${Number.isInteger(n) ? n : n.toFixed(2)}`;

export default function ChatBot() {
  const { language } = useLanguage();
  // Dragged onto the X it is hidden until the page is refreshed.
  const chatHidden = useFloatingWidgets((s) => s.hidden.chat);
  const igVisible = useFloatingWidgets((s) => !s.hidden.instagram);
  // Out of the way while the cart panel is open, so it doesn't sit half under the panel.
  const cartOpen = useCartDrawer((s) => s.open);
  const lang: "ar" | "en" = language === "en" ? "en" : "ar";
  const copy = COPY[lang];
  const [path, navigate] = useLocation();
  const { data: user } = useAuth();
  const cart = useCart();

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>(loadMessages);
  const [draft, setDraft] = useState("");
  const [waiting, setWaiting] = useState(false);
  // The answer while it is still being written.
  const [writing, setWriting] = useState("");
  const [actionState, setActionState] = useState<Record<string, ActionState>>({});
  const [isPhone, setIsPhone] = useState(() => window.innerWidth < 640);
  const [viewport, setViewport] = useState<{ height: number; top: number } | null>(null);
  // Where the round button was when the panel opened; the desktop panel sits above it.
  const [panelAnchor, setPanelAnchor] = useState<{ x: number; y: number } | null>(null);
  // Drag it anywhere; on a touch screen drop it on the X at the bottom to hide it.
  const fab = useDraggableWidget("chat", FAB);

  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const contextRef = useRef<Record<string, unknown>>({});
  const requestRef = useRef<AbortController | null>(null);

  useEffect(() => () => requestRef.current?.abort(), []);

  /* Keep the conversation while the customer browses; it ends with the tab. */
  useEffect(() => {
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify(messages.slice(-40)));
    } catch {
      /* private mode: the chat still works, it just isn't remembered */
    }
  }, [messages]);

  useEffect(() => {
    const onResize = () => setIsPhone(window.innerWidth < 640);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  /* On phones the sheet follows the visible area, so the keyboard never covers the input. */
  useEffect(() => {
    if (!open || !isPhone) {
      setViewport(null);
      return;
    }
    const vv = window.visualViewport;
    const update = () => setViewport(vv ? { height: vv.height, top: vv.offsetTop } : null);
    update();
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const release = lockPage();
    return () => {
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      document.body.style.overflow = previous;
      release();
    };
  }, [open, isPhone]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    if (!isPhone) inputRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open, isPhone]);

  useEffect(() => {
    const list = listRef.current;
    if (list) glideTo(list, { top: list.scrollHeight });
  }, [messages, waiting, open, viewport?.height]);

  // While the answer is being written the list follows it without the smooth animation,
  // which would otherwise restart on every word.
  useEffect(() => {
    const list = listRef.current;
    if (list && writing) list.scrollTop = list.scrollHeight;
  }, [writing]);

  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim().slice(0, 500);
      if (!text || waiting) return;
      const history = messages
        .filter((m) => !m.failed)
        .slice(-12)
        .map((m) => ({ role: m.role, text: m.text, shown: m.products?.length ? m.products.map((p) => p.id) : undefined }));
      setMessages((prev) => [...prev.filter((m) => !m.failed), { id: `u${Date.now()}`, role: "user", text }]);
      setDraft("");
      if (inputRef.current) inputRef.current.style.height = "auto";
      setWaiting(true);
      setWriting("");

      const controller = new AbortController();
      requestRef.current = controller;
      // A request that goes silent is given up on, so the customer gets "try again" instead of dots forever.
      let silence = window.setTimeout(() => controller.abort(), 45_000);
      const heard = () => {
        window.clearTimeout(silence);
        silence = window.setTimeout(() => controller.abort(), 30_000);
      };

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          signal: controller.signal,
          body: JSON.stringify({
            message: text,
            lang,
            context: contextRef.current,
            history,
            stream: true,
            page: window.location.pathname + window.location.search,
            cart: useGuestCart.getState().items.slice(0, 30).map((i) => ({ productId: i.product.id, quantity: i.quantity, size: i.size ?? null, color: i.color ?? null })),
          }),
        });

        let data: any = null;
        if ((res.headers.get("content-type") || "").includes("text/event-stream") && res.body) {
          let partial = "";
          await readChatStream(
            res,
            (event) => {
              if (event.type === "delta" && typeof event.text === "string") setWriting((partial += event.text));
              else if (event.type === "reset") setWriting((partial = ""));
              else if (event.type === "final") data = event;
              else if (event.type === "error") throw new Error("failed");
            },
            heard,
          );
        } else {
          data = await res.json().catch(() => null);
        }

        if (!data || typeof data.reply !== "string" || !data.reply) throw new Error("empty");
        contextRef.current = data.context && typeof data.context === "object" ? data.context : {};
        setMessages((prev) => [
          ...prev,
          {
            id: `a${Date.now()}`,
            role: "assistant",
            text: data.reply,
            buttons: Array.isArray(data.buttons) ? data.buttons.slice(0, 3) : [],
            products: Array.isArray(data.products) ? data.products.slice(0, 6) : [],
            actions: Array.isArray(data.actions) ? data.actions.filter((a: any) => a?.type === "add_to_cart" && Number.isInteger(a.productId)).slice(0, 2) : [],
            suggestions: Array.isArray(data.suggestions) ? data.suggestions.slice(0, 3) : [],
          },
        ]);
      } catch {
        // A new chat was started while this one was answering: nothing to show.
        if (requestRef.current === controller) {
          setMessages((prev) => [...prev, { id: `e${Date.now()}`, role: "assistant", text: copy.error, failed: true, suggestions: [] }]);
        }
      } finally {
        window.clearTimeout(silence);
        if (requestRef.current === controller) {
          requestRef.current = null;
          setWaiting(false);
          setWriting("");
        }
      }
    },
    [messages, waiting, lang, copy.error],
  );

  /* "Add to cart" from the chat: the same checks and the same cart as the product page. */
  const addToCart = async (key: string, action: ChatAction) => {
    if (actionState[key] === "working") return;
    setActionState((prev) => ({ ...prev, [key]: "working" }));
    try {
      const res = await fetch(`/api/products/${action.productId}`);
      if (!res.ok) throw new Error("missing");
      const product: any = unwrapApiResponse(await res.json());
      const variants: any[] = Array.isArray(product?.colorVariants) ? product.colorVariants : [];
      const variant = action.color ? variants.find((v) => v?.name === action.color) : variants[0];
      if (action.color && !variant) throw new Error("gone");
      const inventory: Record<string, number> = variant?.sizeInventory || product?.sizeInventory || {};
      const available = action.size && inventory[action.size] !== undefined ? Number(inventory[action.size]) || 0 : Number(product?.stockQuantity) || 0;
      const inCart = cart.items
        .filter((i) => i.product.id === product.id && (i.size ?? null) === action.size && (i.color ?? null) === action.color)
        .reduce((sum, i) => sum + i.quantity, 0);
      if (available - inCart <= 0) throw new Error("sold out");
      cart.addToCart(product, 1, action.size ?? undefined, action.color ?? undefined);
      trackProductEvent(product.id, "cart_add", user?.id ?? null);
      setActionState((prev) => ({ ...prev, [key]: "done" }));
    } catch {
      setActionState((prev) => ({ ...prev, [key]: "failed" }));
    }
  };

  const viewCart = () => {
    useCartDrawer.getState().setOpen(true);
    setOpen(false);
  };

  const follow = (url: string) => {
    if (/^https?:\/\//i.test(url)) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    navigate(url);
    if (isPhone) setOpen(false);
  };

  const reset = () => {
    requestRef.current?.abort();
    requestRef.current = null;
    setWaiting(false);
    setWriting("");
    setMessages([]);
    setActionState({});
    contextRef.current = {};
    setDraft("");
  };

  /* ── The round button: tap to open, drag to move it out of the way ── */
  const startPos = () => ({ x: 24, y: window.innerHeight / pageZoom() - (igVisible ? 96 : 24) - FAB });

  const openChat = () => {
    const rect = fab.node.current?.getBoundingClientRect();
    const zoom = pageZoom();
    setPanelAnchor(rect ? { x: rect.left / zoom, y: rect.top / zoom } : null);
    setOpen(true);
  };

  /* Desktop panel sits just above the button, kept inside the window. */
  const panelStyle = (): React.CSSProperties => {
    if (isPhone) {
      // A sheet that rises from the bottom and leaves the page visible above it. Once the
      // keyboard is open there is little room left, so it takes all of it.
      const vh = viewport?.height ?? window.innerHeight;
      const vt = viewport?.top ?? 0;
      const height = vh < 520 ? vh : Math.round(vh * 0.8);
      return { top: vt + vh - height, height, left: 0, right: 0 };
    }
    const zoom = pageZoom();
    const width = 384;
    const winW = window.innerWidth / zoom;
    const winH = window.innerHeight / zoom;
    const anchor = panelAnchor ?? startPos();
    const left = Math.max(12, Math.min(winW - width - 12, anchor.x));
    const height = Math.min(620, winH - 32);
    const top = Math.max(16, Math.min(winH - height - 16, anchor.y - height - 12));
    return { left, top, width, height };
  };

  const last = messages[messages.length - 1];
  const chips = !waiting && last?.role === "assistant" && !last.failed ? last.suggestions || [] : [];
  const lastUserText = [...messages].reverse().find((m) => m.role === "user")?.text || "";
  // The first questions offered fit the page she is on.
  const starters = /^\/product\//.test(path) ? copy.productStarters : /^\/(cart|checkout)/.test(path) ? copy.cartStarters : copy.starters;

  return (
    <>
      {!open && !chatHidden && (
        <div
          ref={fab.setRef}
          data-floating="chat"
          {...fab.handlers}
          style={{ left: 24, bottom: igVisible ? 96 : 24, width: FAB, height: FAB, touchAction: "none" }}
          className={`fixed z-[49] select-none transition-opacity duration-200 ${cartOpen ? "opacity-0 pointer-events-none" : ""}`}
          aria-hidden={cartOpen || undefined}
        >
          <button
            type="button"
            aria-label={copy.open}
            data-testid="button-chat-open"
            onClick={openChat}
            className="flex h-full w-full touch-none select-none items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-black/20 transition-transform duration-150 hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            <MessageCircle className="h-6 w-6" strokeWidth={1.8} />
          </button>
        </div>
      )}

      {open && isPhone && <div className="fixed inset-0 z-[69] bg-black/40" onClick={() => setOpen(false)} data-testid="chat-backdrop" />}
      {open && (
        <div
          role="dialog"
          aria-label={copy.name}
          dir={lang === "ar" ? "rtl" : "ltr"}
          data-testid="chat-panel"
          style={panelStyle()}
          className="lucy-panel fixed z-[70] flex flex-col overflow-hidden rounded-t-[1.5rem] bg-background text-foreground shadow-[0_-12px_40px_-12px_rgba(0,0,0,0.35)] sm:rounded-2xl sm:border sm:border-border sm:shadow-2xl sm:shadow-black/20"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-3" >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{lang === "ar" ? "ل" : "L"}</div>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="text-[15px] font-semibold">{copy.name}</p>
              <p className="text-xs text-muted-foreground">{copy.role}</p>
            </div>
            {messages.length > 0 && (
              <button type="button" onClick={reset} aria-label={copy.reset} title={copy.reset} data-testid="button-chat-reset" className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                <RotateCcw className="h-[18px] w-[18px]" />
              </button>
            )}
            <button type="button" onClick={() => setOpen(false)} aria-label={copy.close} data-testid="button-chat-close" className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <X className="h-5 w-5" />
            </button>
          </header>

          <div ref={listRef} className="flex-1 overflow-y-auto overscroll-contain px-4 py-4" aria-live="polite">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col justify-end gap-4 pb-1">
                <p className="text-2xl font-semibold leading-snug">{copy.hello}</p>
                <div className="flex flex-col items-start gap-2">
                  {starters.map((s) => (
                    <button key={s} type="button" onClick={() => send(s)} className="rounded-2xl border border-border px-4 py-2.5 text-start text-[15px] transition-colors hover:bg-muted active:bg-muted">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {messages.map((m) =>
                  m.role === "user" ? (
                    <div key={m.id} className="max-w-[82%] self-end whitespace-pre-wrap break-words rounded-2xl rounded-ee-md bg-primary px-3.5 py-2.5 text-[15px] leading-relaxed text-primary-foreground">
                      {m.text}
                    </div>
                  ) : (
                    <div key={m.id} className="lucy-in flex flex-col gap-2.5">
                      <p className={`max-w-[92%] whitespace-pre-wrap break-words text-[15px] leading-relaxed ${m.failed ? "text-destructive" : ""}`} dir="auto">
                        {m.text}
                      </p>
                      {m.failed && lastUserText && (
                        <button type="button" onClick={() => send(lastUserText)} className="self-start rounded-full border border-border px-4 py-2 text-sm font-medium hover:bg-muted">
                          {copy.retry}
                        </button>
                      )}
                      {!!m.products?.length && (
                        <div className="-mx-4 flex snap-x gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                          {m.products.map((p) => (
                            <button key={p.id} type="button" onClick={() => follow(p.url)} data-testid={`chat-product-${p.id}`} className="w-[132px] shrink-0 snap-start overflow-hidden rounded-xl border border-border bg-card text-start transition-shadow hover:shadow-md">
                              <div className="aspect-[3/4] w-full bg-muted">
                                {p.image && <img src={optimizeCloudinaryUrl(p.image, 400) || p.image} alt="" loading="lazy" className="h-full w-full object-cover" />}
                              </div>
                              <div className="p-2">
                                <p className="truncate text-[13px] font-medium">{p.name}</p>
                                <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-[13px]">
                                  <span className="ltr-num font-semibold">{price(p.salePrice ?? p.price)}</span>
                                  {p.salePrice != null && <span className="ltr-num text-xs text-muted-foreground line-through">{price(p.price)}</span>}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                      {!!m.actions?.length && (
                        <div className="flex flex-col items-start gap-2">
                          {m.actions.map((action, i) => {
                            const key = `${m.id}:${i}`;
                            const state = actionState[key];
                            if (state === "done") {
                              return (
                                <button key={key} type="button" onClick={viewCart} data-testid={`chat-view-cart-${action.productId}`} className="flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm font-medium transition-colors hover:bg-muted">
                                  <Check className="h-4 w-4" strokeWidth={2.2} />
                                  {copy.viewCart}
                                </button>
                              );
                            }
                            return (
                              <div key={key} className="flex flex-col items-start gap-1.5">
                                <button
                                  type="button"
                                  disabled={state === "working"}
                                  onClick={() => addToCart(key, action)}
                                  data-testid={`chat-add-to-cart-${action.productId}`}
                                  className="flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
                                >
                                  <ShoppingBag className="h-4 w-4" strokeWidth={1.9} />
                                  <span dir="auto">{action.label}</span>
                                </button>
                                {state === "failed" && <p className="text-xs text-destructive">{copy.soldOut}</p>}
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {!!m.buttons?.length && (
                        <div className="flex flex-wrap gap-2">
                          {m.buttons.map((b) => (
                            <button key={b.url + b.label} type="button" onClick={() => follow(b.url)} className="rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90">
                              {b.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ),
                )}
                {waiting && writing && (
                  <p className="max-w-[92%] whitespace-pre-wrap break-words text-[15px] leading-relaxed" dir="auto" data-testid="chat-writing">
                    {writing}
                  </p>
                )}
                {waiting && !writing && (
                  <div className="flex h-6 items-center gap-1.5" aria-label="…">
                    <span className="lucy-dot" />
                    <span className="lucy-dot" style={{ animationDelay: "0.15s" }} />
                    <span className="lucy-dot" style={{ animationDelay: "0.3s" }} />
                  </div>
                )}
              </div>
            )}
          </div>

          {chips.length > 0 && (
            <div className="flex shrink-0 gap-2 overflow-x-auto px-4 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {chips.map((s) => (
                <button key={s} type="button" onClick={() => send(s)} className="shrink-0 rounded-full border border-border px-3.5 py-2 text-sm transition-colors hover:bg-muted">
                  {s}
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(draft);
            }}
            className="shrink-0 px-3 pt-1"
            style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
          >
            <div className="flex items-end gap-2 rounded-3xl border border-border bg-card py-1.5 pe-1.5 ps-4 focus-within:border-foreground/40">
              <textarea
                ref={inputRef}
                rows={1}
                value={draft}
                maxLength={500}
                dir="auto"
                placeholder={copy.placeholder}
                data-testid="input-chat"
                onChange={(e) => {
                  setDraft(e.target.value);
                  e.target.style.height = "auto";
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 112)}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send(draft);
                  }
                }}
                /* 16px keeps iPhones from zooming the page when the field is focused */
                className="max-h-28 min-h-[36px] flex-1 resize-none bg-transparent py-1.5 text-[16px] leading-6 outline-none placeholder:text-muted-foreground"
              />
              <button type="submit" disabled={!draft.trim() || waiting} aria-label={copy.send} data-testid="button-chat-send" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity disabled:opacity-30">
                <ArrowUp className="h-[18px] w-[18px]" strokeWidth={2.4} />
              </button>
            </div>
          </form>
        </div>
      )}

      <style>{`
        .lucy-panel { animation: lucy-up .22s cubic-bezier(.2,.8,.2,1); }
        .lucy-in { animation: lucy-fade .25s ease-out; }
        .lucy-dot { width: 7px; height: 7px; border-radius: 9999px; background: currentColor; opacity: .25; animation: lucy-blink 1s infinite ease-in-out; }
        @keyframes lucy-up { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
        @keyframes lucy-fade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes lucy-blink { 0%, 80%, 100% { opacity: .25; } 40% { opacity: .9; } }
        @media (prefers-reduced-motion: reduce) { .lucy-panel, .lucy-in, .lucy-dot { animation: none; } }
      `}</style>
    </>
  );
}
