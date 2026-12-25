import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { setCustomColorNames } from "@/lib/colorFamilies";
import { defaultSettings } from "@shared/defaultSettings";

/** Hands the shop's own colour names to the colour translator. */
function applyColorNames(data: Record<string, string> | undefined) {
  try {
    setCustomColorNames(data?.color_names ? JSON.parse(data.color_names) : {});
  } catch {
    /* a broken value just means no custom names */
  }
}

const STORAGE_KEY = "lucerne_site_settings_v1";
const QUERY_KEY = ["/api/site-settings"];

/** Read cached settings from localStorage (instant — no network) */
function readCache(): Record<string, string> | undefined {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return undefined;
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    return undefined;
  }
}

/** Persist fresh settings to localStorage for next page load */
function writeCache(data: Record<string, string>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {}
}

export function useSiteSettings() {
  const cached = readCache();
  applyColorNames(cached);

  const query = useQuery<Record<string, string>>({
    queryKey: QUERY_KEY,
    staleTime: 1000 * 60 * 5,           // 5 min — revalidate in background
    gcTime:    1000 * 60 * 60 * 24,      // 24 h — keep in memory all session
    placeholderData: cached ?? defaultSettings, // show instantly from cache/defaults
  });

  if (query.data) applyColorNames(query.data);

  // Write to localStorage whenever fresh data arrives
  useEffect(() => {
    if (query.data) writeCache(query.data);
  }, [query.data]);

  return query;
}

/**
 * True once the settings in hand are the shop's own (just fetched, or remembered from the
 * last visit) and not the built-in defaults a first-time visitor has for a moment. Texts
 * that state a rule, like the exchange period, wait for this instead of showing a default.
 */
export function useSettingsKnown(): boolean {
  const { isPlaceholderData } = useSiteSettings();
  return !isPlaceholderData || readCache() !== undefined;
}

export { defaultSettings };

export interface ShippingZone {
  id: string;
  nameAr: string;
  nameEn: string;
  price: number;
}

export function getShippingZones(settings: Record<string, string> | undefined): ShippingZone[] {
  const raw = settings?.shipping_zones ?? defaultSettings.shipping_zones;
  try {
    // A price below zero (typed by mistake) would take money off the order.
    return (JSON.parse(raw) as ShippingZone[]).map((zone) => ({ ...zone, price: Math.max(0, Number(zone.price) || 0) }));
  } catch {
    return JSON.parse(defaultSettings.shipping_zones);
  }
}

export function getSetting(settings: Record<string, string> | undefined, key: string): string {
  return settings?.[key] ?? defaultSettings[key] ?? "";
}
