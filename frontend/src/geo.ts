import * as Location from "expo-location";
import { Platform } from "react-native";

/**
 * Great-circle (straight-line) distance between two lat/lng points
 * using the Haversine formula. Returns kilometres, rounded to one
 * decimal place — good enough for a supplier ledger, and identical
 * whether the device is online or offline.
 *
 *   • Earth radius: 6371 km
 *   • Angles converted to radians before trig
 *   • Same-point returns 0; missing coords return `null` so the UI
 *     can skip the "Auto Generated" badge instead of showing 0 KM.
 */
export function haversineKm(
  a: { lat?: number | null; lng?: number | null } | null | undefined,
  b: { lat?: number | null; lng?: number | null } | null | undefined,
): number | null {
  if (
    !a ||
    !b ||
    a.lat == null ||
    a.lng == null ||
    b.lat == null ||
    b.lng == null
  ) {
    return null;
  }
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const c =
    sinDLat * sinDLat +
    Math.cos(toRad(a.lat)) *
      Math.cos(toRad(b.lat)) *
      sinDLng *
      sinDLng;
  const km = 2 * R * Math.asin(Math.min(1, Math.sqrt(c)));
  return Math.round(km * 10) / 10;
}

export type Coords = { lat: number; lng: number };

export type CoordsResult = {
  coords: Coords | null;
  /** Why the fix failed — drives a specific, actionable error message
   *  instead of a generic "Couldn't read GPS" toast. */
  error: "denied" | "unavailable" | "unsupported" | null;
};

/**
 * Detailed GPS fix with failure reasons. Web path tries high accuracy
 * first, then a coarse fallback (faster lock indoors / weak GPS inside
 * quarry cabins). A hard permission denial bails immediately — retrying
 * can never help. Never throws.
 */
export async function getCurrentCoordsDetailed(): Promise<CoordsResult> {
  try {
    // Web: React Native Web routes to `navigator.geolocation`.
    if (Platform.OS === "web") {
      if (!("geolocation" in navigator)) {
        return { coords: null, error: "unsupported" };
      }
      const attempt = (opts: PositionOptions) =>
        new Promise<CoordsResult>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (p) =>
              resolve({
                coords: { lat: p.coords.latitude, lng: p.coords.longitude },
                error: null,
              }),
            (err) =>
              resolve({
                coords: null,
                error:
                  err.code === err.PERMISSION_DENIED
                    ? "denied"
                    : "unavailable",
              }),
            opts,
          );
        });
      for (const opts of [
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
        { enableHighAccuracy: false, timeout: 15000, maximumAge: 120000 },
      ]) {
        const r = await attempt(opts);
        if (r.coords || r.error === "denied") return r;
      }
      return { coords: null, error: "unavailable" };
    }
    const perm = await Location.getForegroundPermissionsAsync();
    let granted = perm.granted;
    // Ask in context only when we still can — a permanent denial must
    // not loop the system prompt.
    if (!granted && perm.canAskAgain) {
      const req = await Location.requestForegroundPermissionsAsync();
      granted = req.granted;
    }
    if (!granted) return { coords: null, error: "denied" };
    try {
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      return {
        coords: { lat: pos.coords.latitude, lng: pos.coords.longitude },
        error: null,
      };
    } catch {
      // GPS radio off / fix timed out (common inside quarry cabins) —
      // fall back to the last known fix before giving up.
      try {
        const last = await Location.getLastKnownPositionAsync();
        if (last) {
          return {
            coords: { lat: last.coords.latitude, lng: last.coords.longitude },
            error: null,
          };
        }
      } catch {
        /* no cached fix either */
      }
      return { coords: null, error: "unavailable" };
    }
  } catch {
    return { coords: null, error: "unavailable" };
  }
}

/**
 * Request permission (contextually) and return the device's current
 * GPS coords, or null on any failure. Thin wrapper over
 * getCurrentCoordsDetailed for callers that don't need the reason.
 */
export async function getCurrentCoords(): Promise<Coords | null> {
  const r = await getCurrentCoordsDetailed();
  return r.coords;
}

/** Display label for a raw GPS pin — used when the area name can't be
 *  resolved (offline / provider down) so the field never shows a fake
 *  "Loading Point N" name. */
export function coordsLabel(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

/** True when a saved "address" is really just "17.48936, 78.39773". */
export function isCoordsText(s?: string | null): boolean {
  return !s || /^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/.test(s);
}

/** "Kukatpally Housing Board Colony, Hyderabad, Telangana 500072, India"
 *  → title "Kukatpally Housing Board Colony", sub "Hyderabad, Telangana". */
export function splitPlace(addr: string): { title: string; sub: string } {
  const parts = addr
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p && p.toLowerCase() !== "india" && !/^\d{6}$/.test(p));
  const clean = parts.map((p) => p.replace(/\s+\d{6}$/, ""));
  return { title: clean[0] || addr, sub: clean.slice(1, 3).join(", ") };
}

/** Race a fetch against a timeout — geocoding must fail fast when the
 *  device is offline so the caller can fall back to coordinates. */
async function fetchWithTimeout(
  url: string,
  ms = 8000,
  headers?: Record<string, string>,
): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { signal: ctrl.signal, headers });
  } finally {
    clearTimeout(t);
  }
}

/**
 * Pin → friendly place name. Provider chain (first success wins):
 *   1. Google Geocoding — only when the project key has billing on
 *      (currently REQUEST_DENIED, so it silently falls through).
 *   2. BigDataCloud reverse-geocode-client — key-free, CORS-open and,
 *      unlike Nominatim, tolerant of the bare User-Agent that React
 *      Native's fetch sends from the installed app. This is what makes
 *      area names work on the driver's phone.
 *   3. OpenStreetMap Nominatim — browser-friendly last resort.
 * Returns null when offline / every provider failed — callers then
 * show the raw coordinates via `coordsLabel` instead of a fake name.
 */
export async function reverseGeocodeCoords(
  lat: number,
  lng: number,
): Promise<string | null> {
  const key = process.env.EXPO_PUBLIC_GOOGLE_MAPS_BROWSER_KEY || "";
  if (key) {
    try {
      const res = await fetchWithTimeout(
        `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${key}`,
      );
      const j = await res.json();
      const addr = j?.results?.[0]?.formatted_address;
      if (typeof addr === "string" && addr.length > 0) return addr;
      // REQUEST_DENIED (billing off) etc. — fall through.
    } catch {
      /* fall through */
    }
  }
  try {
    const res = await fetchWithTimeout(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`,
    );
    const j = await res.json();
    const parts: string[] = [j?.locality, j?.city, j?.principalSubdivision]
      .filter((p: unknown): p is string => typeof p === "string" && p.trim().length > 0)
      .map((p: string) => p.trim());
    // Locality often equals City (e.g. "Hyderabad, Hyderabad") — de-dupe.
    const unique = parts.filter((p, i) => i === 0 || p !== parts[i - 1]);
    if (unique.length > 0) return unique.join(", ");
  } catch {
    /* fall through */
  }
  try {
    const res = await fetchWithTimeout(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=16`,
      8000,
      { Accept: "application/json" },
    );
    const j = await res.json();
    const addr = j?.display_name;
    return typeof addr === "string" && addr.length > 0 ? addr : null;
  } catch {
    return null;
  }
}
