import { useEffect, useState } from "react";
import { Check, MapPin, Pencil, User, X } from "lucide-react";
import { enters } from "@/lib/enterKey";

/**
 * Where a delivery sale rung up on the POS is going: the delivery zone (the same zones the
 * website checkout uses) and the city, plus the customer's name if the seller wants to note it.
 * Saved on the invoice, so the POS delivery sales are counted beside the website orders in the
 * reports' "orders by delivery region / by city", and an invoice can be found by the customer.
 */

export interface DeliveryZone { id: string; nameAr?: string; nameEn?: string }

/** The cities the shop delivers to most, per zone, as quick picks. Any other city can be typed. */
const CITY_PICKS: { match: RegExp; cities: string[] }[] = [
  { match: /westbank|west_bank|west bank|ضفة/i, cities: ["رام الله", "نابلس", "الخليل", "جنين", "طولكرم", "قلقيلية", "بيت لحم", "أريحا", "سلفيت", "طوباس"] },
  { match: /jerusalem|quds|قدس/i, cities: ["القدس", "شعفاط", "بيت حنينا", "العيزرية", "أبو ديس", "سلوان", "العيسوية", "بيت صفافا", "كفر عقب", "الرام"] },
  { match: /interior|inside|48|داخل/i, cities: ["الناصرة", "حيفا", "أم الفحم", "الطيبة", "الطيرة", "عكا", "يافا", "سخنين", "شفاعمرو", "رهط", "باقة الغربية", "كفر قاسم"] },
];

function picksFor(zone?: DeliveryZone): string[] {
  if (!zone) return [];
  const key = `${zone.id} ${zone.nameEn ?? ""} ${zone.nameAr ?? ""}`;
  return CITY_PICKS.find((p) => p.match.test(key))?.cities ?? [];
}

export function zoneLabel(zones: DeliveryZone[], id: string | null | undefined, ar: boolean): string {
  if (!id) return "";
  const z = zones.find((x) => x.id === id);
  return z ? (ar ? z.nameAr || z.nameEn || z.id : z.nameEn || z.nameAr || z.id) : id;
}

/**
 * Zone buttons, then the zone's usual cities as quick picks with a box for any other city,
 * and a box for the customer's name (optional).
 */
export function DeliveryAreaPicker({
  zones, region, city, customer, onRegion, onCity, onCustomer, onDone, ar,
}: {
  zones: DeliveryZone[];
  region: string;
  city: string;
  customer: string;
  onRegion: (id: string) => void;
  onCity: (city: string) => void;
  onCustomer: (name: string) => void;
  /** Enter in one of its fields. */
  onDone: () => void;
  ar: boolean;
}) {
  const picks = picksFor(zones.find((z) => z.id === region));
  const typed = city && !picks.includes(city) ? city : "";
  return (
    <div className="space-y-2" data-testid="delivery-area-picker">
      <div className="flex gap-2">
        {zones.map((z) => (
          <button
            key={z.id}
            type="button"
            onClick={() => { if (z.id !== region) { onRegion(z.id); onCity(""); } }}
            aria-pressed={z.id === region}
            className={`flex-1 h-10 rounded-xl border-2 px-1 text-[13px] font-semibold transition-colors active:scale-95 ${
              z.id === region ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:border-foreground hover:text-foreground"
            }`}
            data-testid={`button-delivery-zone-${z.id}`}
          >
            {ar ? z.nameAr || z.nameEn : z.nameEn || z.nameAr}
          </button>
        ))}
      </div>
      {region && (
        <div className="space-y-2">
          {picks.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {picks.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => onCity(name === city ? "" : name)}
                  aria-pressed={name === city}
                  className={`h-8 rounded-full border px-3 text-xs font-semibold transition-colors active:scale-95 ${
                    name === city ? "border-foreground bg-foreground text-background" : "border-border bg-background text-foreground hover:border-foreground"
                  }`}
                  data-testid={`button-delivery-city-${name}`}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          <input
            type="text"
            value={typed}
            onChange={(e) => onCity(e.target.value.slice(0, 60))}
            onKeyDown={enters(onDone)}
            enterKeyHint="done"
            placeholder={ar ? (picks.length > 0 ? "مدينة أو قرية أخرى" : "المدينة أو القرية") : picks.length > 0 ? "Another city or village" : "City or village"}
            className="h-9 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none transition-colors focus:border-foreground"
            data-testid="input-delivery-city"
          />
        </div>
      )}
      <div className="relative">
        <User className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="text"
          value={customer}
          onChange={(e) => onCustomer(e.target.value.slice(0, 80))}
          onKeyDown={enters(onDone)}
          enterKeyHint="done"
          placeholder={ar ? "اسم الزبون (اختياري)" : "Customer name (optional)"}
          className="h-9 w-full rounded-xl border border-border bg-background ps-9 pe-3 text-sm outline-none transition-colors focus:border-foreground"
          data-testid="input-delivery-customer"
        />
      </div>
    </div>
  );
}

/**
 * Inside an invoice's details: where the delivery went, with a way to set or correct it
 * (older delivery invoices were saved before the area was asked for).
 */
export function InvoiceDeliveryArea({
  order, zones, ar, canEdit, onSaved,
}: {
  order: any;
  zones: DeliveryZone[];
  ar: boolean;
  canEdit: boolean;
  onSaved: (area: { deliveryRegion: string | null; deliveryCity: string | null; deliveryCustomer: string | null }) => void;
}) {
  const savedRegion = String(order.deliveryRegion ?? order.delivery_region ?? "");
  const savedCity = String(order.deliveryCity ?? order.delivery_city ?? "");
  const savedCustomer = String(order.deliveryCustomer ?? order.delivery_customer ?? "");
  const [editing, setEditing] = useState(false);
  const [region, setRegion] = useState(savedRegion);
  const [city, setCity] = useState(savedCity);
  const [customer, setCustomer] = useState(savedCustomer);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const reset = () => { setEditing(false); setRegion(savedRegion); setCity(savedCity); setCustomer(savedCustomer); setFailed(false); };
  useEffect(reset, [order.id, savedRegion, savedCity, savedCustomer]);
  const canSave = !!region || !!customer.trim();

  const save = async () => {
    if (!canSave || saving) return;
    setSaving(true); setFailed(false);
    try {
      const res = await fetch(`/api/pos/orders/${order.id}/delivery-area`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ region, city: city.trim(), customer: customer.trim() }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const body = await res.json();
      const data = body?.data ?? body;
      onSaved({ deliveryRegion: data.deliveryRegion ?? null, deliveryCity: data.deliveryCity ?? null, deliveryCustomer: data.deliveryCustomer ?? null });
      setEditing(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="m-4 mb-2 rounded-xl border border-border bg-muted/20 p-2.5" data-testid="invoice-delivery-area">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <p className="truncate text-xs font-bold">
            {savedRegion
              ? `${zoneLabel(zones, savedRegion, ar)}${savedCity ? ` · ${savedCity}` : ""}`
              : ar ? "منطقة التوصيل غير محددة" : "Delivery area not set"}
            {savedCustomer && <span className="font-semibold text-muted-foreground"> · {savedCustomer}</span>}
          </p>
        </div>
        {canEdit && !editing && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-border bg-background px-2.5 text-[11px] font-bold transition-colors hover:border-foreground"
            data-testid="button-edit-delivery-area"
          >
            <Pencil className="h-3 w-3" />
            {savedRegion || savedCustomer ? (ar ? "تعديل" : "Edit") : ar ? "تحديد" : "Set"}
          </button>
        )}
      </div>
      {editing && (
        <div className="mt-2.5 space-y-2">
          <DeliveryAreaPicker zones={zones} region={region} city={city} customer={customer} onRegion={setRegion} onCity={setCity} onCustomer={setCustomer} onDone={() => void save()} ar={ar} />
          {failed && <p className="text-[11px] font-semibold text-red-600">{ar ? "لم يتم الحفظ، يرجى المحاولة مرة أخرى" : "Not saved, please try again"}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={save}
              disabled={!canSave || saving}
              className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-foreground text-sm font-bold text-background transition-opacity disabled:opacity-40"
              data-testid="button-save-delivery-area"
            >
              <Check className="h-4 w-4" />
              {ar ? "حفظ" : "Save"}
            </button>
            <button
              type="button"
              onClick={reset}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-border px-3 text-sm font-semibold"
            >
              <X className="h-4 w-4" />
              {ar ? "إلغاء" : "Cancel"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
