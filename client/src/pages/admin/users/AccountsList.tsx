import { useEffect, useState } from "react";
import { format } from "date-fns";
import type { LucideIcon } from "lucide-react";
import { Ban, BarChart3, Check, CheckCircle2, ChevronLeft, Crown, Loader2, MapPin, Phone, Search, Shield, ShoppingBag, Trash2, X } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/i18n";
import type { Question } from "./Confirm";

/* The accounts on a phone or a tablet: search, filters in one sliding row, and a list where each
   account is one line. A tap opens everything that can be done with it, every button with its
   name. "Select" turns the list into a choice of several, with the buttons for all of them below. */

export type Account = {
  id: number; email: string; fullName: string | null; phone: string | null; address: string | null; role: string; isVerified: boolean | null; isBlocked: boolean | null;
  orderCount: number; deliveredCount: number; cancelledCount: number; lastCity: string | null; createdAt: string | null;
};
export type BulkAction = "block" | "unblock" | "make-admin" | "make-customer";
type RoleName = "customer" | "employee" | "admin";

const PAGE = 30;

type Props<U extends Account> = {
  /** Every account, and the ones the search and the filter leave. */
  everyone: U[];
  list: U[];
  loading: boolean;
  search: string;
  onSearch: (q: string) => void;
  filters: ReadonlyArray<{ key: string; label: string; value: number }>;
  filter: string;
  onFilter: (key: any) => void;
  meId?: number;
  highlightId: number | null;
  busy: boolean;
  selected: Set<number>;
  onSelect: (ids: Set<number>) => void;
  onBulk: (action: BulkAction) => void;
  onBulkDelete: () => void;
  onOrders: (user: U) => void;
  onSales: (user: U) => void;
  onBlock: (user: U) => void;
  onRole: (user: U, role: RoleName) => void;
  onDelete: (id: number) => void;
  ask: (question: Question) => void;
};

const phoneText = (phone: string) => (phone.startsWith("+") ? phone : `+${phone}`);

export function AccountsList<U extends Account>(p: Props<U>) {
  const { t, language } = useLanguage();
  const ar = language === "ar";
  const [selecting, setSelecting] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const [shown, setShown] = useState(PAGE);
  useEffect(() => setShown(PAGE), [p.search, p.filter]);

  const open = openId === null ? undefined : p.everyone.find((u) => u.id === openId);
  const choosable = p.list.filter((u) => u.id !== p.meId);
  const allChosen = choosable.length > 0 && choosable.every((u) => p.selected.has(u.id));
  const toggle = (id: number) => {
    if (id === p.meId) return;
    const next = new Set(p.selected);
    next.has(id) ? next.delete(id) : next.add(id);
    p.onSelect(next);
  };
  const stopSelecting = () => { setSelecting(false); p.onSelect(new Set()); };
  // A link to one account (from an order) lands on it even far down the list.
  const visible = Math.max(shown, p.highlightId === null ? 0 : p.list.findIndex((u) => u.id === p.highlightId) + 1);

  return (
    <div className={selecting ? "pb-36" : ""}>
      <div className="relative">
        <Search className="pointer-events-none absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
        <input
          type="text"
          inputMode="search"
          enterKeyHint="search"
          value={p.search}
          onChange={(e) => p.onSearch(e.target.value)}
          dir={p.search ? "auto" : undefined}
          placeholder={t.admin.searchUsers}
          aria-label={ar ? "ابحث" : "Search"}
          className="h-12 w-full rounded-2xl border border-border bg-background px-12 text-start text-base outline-none focus:border-foreground"
          autoComplete="off"
          data-testid="input-search-users"
        />
        {p.search && (
          <button type="button" onClick={() => p.onSearch("")} aria-label={ar ? "مسح" : "Clear"} className="absolute end-1 top-1 flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted"><X className="h-5 w-5" /></button>
        )}
      </div>

      <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 scrollbar-hide sm:-mx-6 sm:px-6 md:mx-0 md:flex-wrap md:px-0" role="group" aria-label={ar ? "تصفية" : "Filter"} data-testid="filters-users">
        {p.filters.map((f) => {
          const on = p.filter === f.key;
          return (
            <button key={f.key} type="button" onClick={() => p.onFilter(on ? "all" : f.key)} aria-pressed={on} className={`flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-[13px] font-semibold ${on ? "border-foreground bg-foreground text-background" : "border-border bg-card"}`} data-testid={`card-user-stat-${f.key}`}>
              {f.label}<span className={on ? "opacity-70" : "text-muted-foreground"}>{f.value}</span>
            </button>
          );
        })}
      </div>

      {p.loading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : p.list.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground">{t.admin.noUsersFound}</p>
      ) : (
        <>
          <div className="mt-1 flex h-11 items-center justify-between gap-2">
            <p className="text-[13px] text-muted-foreground">{ar ? `${p.list.length} حساب` : `${p.list.length} account${p.list.length === 1 ? "" : "s"}`}</p>
            <div className="flex">
              {selecting && (
                <button type="button" onClick={() => p.onSelect(allChosen ? new Set() : new Set(choosable.map((u) => u.id)))} className="h-11 px-3 text-[13px] font-semibold" data-testid="button-select-all-users">
                  {allChosen ? (ar ? "إلغاء تحديد الكل" : "None") : (ar ? "تحديد الكل" : "Select all")}
                </button>
              )}
              <button type="button" onClick={() => (selecting ? stopSelecting() : setSelecting(true))} className="-me-3 h-11 px-3 text-[13px] font-semibold" data-testid="button-select-users">
                {selecting ? (ar ? "إلغاء" : "Cancel") : (ar ? "تحديد" : "Select")}
              </button>
            </div>
          </div>

          <ul className="grid gap-2 md:grid-cols-2">
            {p.list.slice(0, visible).map((u) => {
              const self = u.id === p.meId;
              const chosen = p.selected.has(u.id);
              return (
                <li key={u.id} id={`row-user-${u.id}`} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => (selecting ? toggle(u.id) : setOpenId(u.id))}
                    disabled={selecting && self}
                    aria-pressed={selecting ? chosen : undefined}
                    className={`flex min-h-[4.5rem] w-full items-center gap-3 rounded-2xl border bg-card px-3.5 py-2.5 text-start transition-colors active:bg-muted/60 disabled:opacity-50 ${chosen ? "border-foreground bg-muted/50" : p.highlightId === u.id ? "border-foreground ring-2 ring-foreground/20" : "border-border"}`}
                    data-testid={`row-user-${u.id}`}
                  >
                    {selecting && (
                      <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${chosen ? "border-foreground bg-foreground text-background" : "border-border"}`}>{chosen && <Check className="h-3.5 w-3.5" strokeWidth={3} />}</span>
                    )}
                    <Face user={u} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <bdi className="truncate text-[15px] font-semibold">{u.fullName || u.email}</bdi>
                        {self && <span className="shrink-0 text-xs text-muted-foreground">({ar ? "حسابك" : "you"})</span>}
                      </span>
                      <span className="block truncate text-[13px] text-muted-foreground"><bdi dir="ltr">{u.email}</bdi></span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1"><Badges user={u} ar={ar} /></span>
                    {!selecting && <ChevronLeft className="h-4 w-4 shrink-0 text-muted-foreground/50 ltr:rotate-180" />}
                  </button>
                </li>
              );
            })}
          </ul>
          {visible < p.list.length && (
            <Button variant="outline" onClick={() => setShown(visible + PAGE)} className="mt-3 h-12 w-full rounded-2xl text-[15px]" data-testid="button-more-users">
              {ar ? `عرض المزيد (${p.list.length - visible})` : `Show more (${p.list.length - visible})`}
            </Button>
          )}
        </>
      )}

      {selecting && <BulkBar {...p} ar={ar} count={p.selected.size} />}
      <AccountSheet {...p} user={open} onClose={() => setOpenId(null)} ar={ar} />
    </div>
  );
}

function Face({ user, large }: { user: Account; large?: boolean }) {
  const words = (user.fullName || user.email || "?").trim().split(/\s+/);
  const best = user.role === "customer" && user.deliveredCount >= 2 && !user.isBlocked;
  const look = user.isBlocked ? "bg-red-100 text-red-600" : user.role === "admin" ? "bg-purple-100 text-purple-700" : user.role === "employee" ? "bg-amber-100 text-amber-700" : best ? "bg-yellow-100 text-yellow-700" : "bg-muted text-foreground";
  return (
    <span className={`relative flex shrink-0 items-center justify-center rounded-full font-semibold ${large ? "h-14 w-14 text-lg" : "h-11 w-11 text-sm"} ${look}`}>
      {user.role === "admin" ? <Shield className={large ? "h-6 w-6" : "h-5 w-5"} /> : words.slice(0, 2).map((w) => w.charAt(0)).join(/[\u0600-\u06FF]/.test(words[0]) ? "\u200c" : "").toUpperCase()}
      {best && <Crown className="absolute -end-0.5 -top-1 h-4 w-4 fill-yellow-300 text-yellow-600" />}
    </span>
  );
}

function Badges({ user, ar }: { user: Account; ar: boolean }) {
  const { t } = useLanguage();
  const pill = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold";
  return (
    <>
      {user.isBlocked ? (
        <span className={`${pill} bg-red-100 text-red-700`}><Ban className="h-3 w-3" />{t.admin.blocked}</span>
      ) : !user.isVerified ? (
        <span className={`${pill} bg-yellow-100 text-yellow-700`}>{t.admin.unverified}</span>
      ) : null}
      {user.role === "admin" ? (
        <span className={`${pill} bg-purple-100 text-purple-700`}>{ar ? "مدير" : "Admin"}</span>
      ) : user.role === "employee" ? (
        <span className={`${pill} bg-amber-100 text-amber-700`}>{ar ? "موظف" : "Employee"}</span>
      ) : user.orderCount > 0 ? (
        <span className="text-xs text-muted-foreground">{ar ? `${user.orderCount} طلب` : `${user.orderCount} orders`}</span>
      ) : null}
      {user.cancelledCount > 2 && <span className="text-xs font-semibold text-orange-600">{ar ? `${user.cancelledCount} ملغي` : `${user.cancelledCount} cancelled`}</span>}
    </>
  );
}

/** Everything about one account, sliding up from the bottom. */
function AccountSheet<U extends Account>({ user, onClose, ar, ...p }: Props<U> & { user: U | undefined; onClose: () => void; ar: boolean }) {
  const { t } = useLanguage();
  // The last account stays drawn while the sheet slides away.
  const [last, setLast] = useState<U | undefined>(user);
  useEffect(() => { if (user) setLast(user); }, [user]);
  const u = user ?? last;
  if (!u) return null;

  const self = u.id === p.meId;
  const name = u.fullName || u.email;
  const place = u.lastCity || u.address;
  const then = (run: () => void) => () => { onClose(); run(); };

  const roles: Array<{ role: RoleName; label: string }> = [
    { role: "customer", label: ar ? "زبون" : "Customer" },
    { role: "employee", label: ar ? "موظف" : "Employee" },
    { role: "admin", label: ar ? "مدير" : "Admin" },
  ];
  const askRole = (role: RoleName) => p.ask({
    title: ar
      ? `تحويل ${name} ${role === "customer" ? "إلى زبون" : role === "employee" ? "إلى موظف" : "إلى مدير"}؟`
      : `Make ${name} ${role === "customer" ? "a customer" : role === "employee" ? "an employee" : "an admin"}?`,
    text: role === "admin"
      ? (ar ? "يمكنه فتح جميع صفحات الإدارة." : "They can open every admin page.")
      : role === "employee" ? (ar ? "يمكنه فتح نقطة البيع." : "They can open the till.") : undefined,
    yes: ar ? "تأكيد" : "Yes",
    run: then(() => p.onRole(u, role)),
  });

  return (
    <Sheet open={!!user} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="bottom" className="max-h-[88dvh] overflow-y-auto rounded-t-3xl p-0 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:mx-auto sm:max-w-lg [&>button:last-of-type]:hidden" data-testid="sheet-account">
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-border" />
        <div className="flex items-center gap-3 px-5 pb-4 pt-3">
          <Face user={u} large />
          <div className="min-w-0 flex-1 text-start">
            <SheetTitle className="truncate text-lg leading-snug"><bdi>{name}</bdi></SheetTitle>
            <SheetDescription className="truncate"><bdi dir="ltr">{u.email}</bdi></SheetDescription>
          </div>
          <span className="flex shrink-0 flex-col items-end gap-1"><Badges user={u} ar={ar} /></span>
          <span role="button" tabIndex={0} onClick={onClose} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onClose()} aria-label={ar ? "إغلاق" : "Close"} className="-me-2 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted"><X className="h-5 w-5" /></span>
        </div>

        <dl className="mx-5 grid auto-cols-fr grid-flow-col divide-x divide-border rounded-2xl bg-muted/50 py-3 text-center rtl:divide-x-reverse">
          <Fact label={ar ? "الطلبات" : "Orders"}>{u.orderCount}</Fact>
          {u.orderCount > 0 && <Fact label={ar ? "تم التسليم" : "Delivered"}>{u.deliveredCount}</Fact>}
          {u.orderCount > 0 && <Fact label={ar ? "تم الإلغاء" : "Cancelled"}>{u.cancelledCount}</Fact>}
          {u.createdAt && <Fact label={t.admin.userJoined}><span className="ltr-num">{format(new Date(u.createdAt), "dd/MM/yy")}</span></Fact>}
        </dl>
        {(u.phone || place) && (
          <div className="mt-2 flex flex-wrap items-center gap-x-4 px-5 text-[13px] text-muted-foreground">
            {u.phone && <a href={`tel:${phoneText(u.phone)}`} className="flex h-9 items-center gap-1.5"><Phone className="h-4 w-4 shrink-0" /><bdi dir="ltr">{phoneText(u.phone)}</bdi></a>}
            {place && <span className="flex min-w-0 items-center gap-1.5"><MapPin className="h-4 w-4 shrink-0" /><span className="truncate">{place}</span></span>}
          </div>
        )}

        <div className="mt-3 px-3">
          {u.role === "employee" && <Row icon={BarChart3} label={ar ? "مبيعات الموظف" : "Employee sales"} onClick={then(() => p.onSales(u))} testId={`button-employee-sales-${u.id}`} />}
          <Row icon={ShoppingBag} label={ar ? "عرض الطلبات" : "View orders"} onClick={then(() => p.onOrders(u))} testId={`button-view-orders-${u.id}`} />
        </div>

        {!self && (
          <div className="mt-2 px-5">
            <p className="mb-2 text-[13px] font-semibold text-muted-foreground">{t.admin.userRole}</p>
            <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-2xl bg-muted/60 p-1">
              {roles.map((r) => (
                <button key={r.role} type="button" disabled={p.busy || u.role === r.role} onClick={() => askRole(r.role)} aria-pressed={u.role === r.role} className={`h-11 rounded-xl text-sm font-semibold ${u.role === r.role ? "bg-background shadow-sm" : "text-muted-foreground"}`} data-testid={`role-option-${r.role}-${u.id}`}>{r.label}</button>
              ))}
            </div>
          </div>
        )}

        {!self && (
          <div className="mt-3 border-t border-border px-3 pt-2">
            {u.isBlocked
              ? <Row icon={CheckCircle2} look="text-emerald-700" label={ar ? "رفع الحظر" : "Unblock"} onClick={then(() => p.onBlock(u))} testId={`button-unblock-${u.id}`} />
              : <Row icon={Ban} look="text-orange-700" label={ar ? "حظر" : "Block"} testId={`button-block-${u.id}`} onClick={() => p.ask({
                  title: ar ? `حظر ${name}؟` : `Block ${name}?`,
                  text: ar ? "سيُسجَّل خروج الحساب، ولن يتمكن من الدخول حتى يُرفع الحظر." : "The account is signed out and can't sign in until you unblock it.",
                  yes: ar ? "حظر" : "Block",
                  danger: true,
                  run: then(() => p.onBlock(u)),
                })} />}
            <Row icon={Trash2} look="text-red-600" label={t.admin.deleteUser} testId={`button-delete-${u.id}`} onClick={() => p.ask({
              title: ar ? `حذف حساب ${name}؟` : `Delete ${name}'s account?`,
              text: u.orderCount > 0
                ? (ar ? `ستُحذف معه طلباته من الموقع (${u.orderCount}).` : `Their ${u.orderCount} website order(s) are deleted too.`)
                : (ar ? "لا يمكن استعادته بعد الحذف." : "This can't be undone."),
              yes: ar ? "حذف" : "Delete",
              danger: true,
              run: then(() => p.onDelete(u.id)),
            })} />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="px-1.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-[15px] font-bold">{children}</dd>
    </div>
  );
}

function Row({ icon: Icon, label, look = "", onClick, testId }: { icon: LucideIcon; label: string; look?: string; onClick: () => void; testId: string }) {
  return (
    <button type="button" onClick={onClick} className={`flex h-[3.25rem] w-full items-center gap-3.5 rounded-xl px-2 text-start text-[15px] font-medium hover:bg-muted/60 active:bg-muted ${look}`} data-testid={testId}>
      <Icon className="h-5 w-5 shrink-0" /><span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
}

/** The buttons for the chosen accounts, under the thumb. */
function BulkBar<U extends Account>({ count, ar, busy, onBulk, onBulkDelete }: Props<U> & { count: number; ar: boolean }) {
  const off = busy || count === 0;
  const button = "flex h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3.5 text-[13px] font-semibold disabled:opacity-40";
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-12px_30px_-20px_rgba(0,0,0,0.4)] backdrop-blur" data-testid="bulk-actions-bar-users">
      <p className="px-4 pb-2 text-[13px] font-semibold" data-testid="text-selected-count-users">{count === 0 ? (ar ? "اختر الحسابات" : "Choose accounts") : (ar ? `${count} مستخدم محدد` : `${count} selected`)}</p>
      <div className="flex gap-2 overflow-x-auto px-4 scrollbar-hide">
        <button type="button" disabled={off} onClick={() => onBulk("block")} className={`${button} border-orange-200 bg-orange-50 text-orange-800`} data-testid="button-bulk-block"><Ban className="h-4 w-4" />{ar ? "حظر" : "Block"}</button>
        <button type="button" disabled={off} onClick={() => onBulk("unblock")} className={`${button} border-emerald-200 bg-emerald-50 text-emerald-800`} data-testid="button-bulk-unblock"><CheckCircle2 className="h-4 w-4" />{ar ? "رفع الحظر" : "Unblock"}</button>
        <button type="button" disabled={off} onClick={onBulkDelete} className={`${button} border-red-200 bg-red-50 text-red-700`} data-testid="button-bulk-delete-users"><Trash2 className="h-4 w-4" />{ar ? "حذف" : "Delete"}</button>
        <button type="button" disabled={off} onClick={() => onBulk("make-admin")} className={`${button} border-border`} data-testid="button-bulk-make-admin"><Shield className="h-4 w-4" />{ar ? "ترقية إلى مدير" : "Make Admin"}</button>
        <button type="button" disabled={off} onClick={() => onBulk("make-customer")} className={`${button} border-border`} data-testid="button-bulk-make-customer">{ar ? "خفض لزبون" : "Make Customer"}</button>
      </div>
    </div>
  );
}
