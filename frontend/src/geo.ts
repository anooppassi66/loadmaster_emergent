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

/**
 * Pin → friendly place name via Google Geocoding API (browser key).
 * Returns null when the key is missing / offline / no result — callers
 * fall back to a generic "Loading Point N" name.
 */
export async function reverseGeocodeCoords(
  lat: number,
  lng: number,
): Promise<string | null> {
  const key = process.env.EXPO_PUBLIC_GOOGLE_MAPS_BROWSER_KEY || "";
  if (key) {
    try {
      const res = await fetch(
        `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${key}`,
      );
      const j = await res.json();
      const addr = j?.results?.[0]?.formatted_address;
      if (typeof addr === "string" && addr.length > 0) return addr;
      // REQUEST_DENIED (billing off) etc. — fall through to Nominatim.
    } catch {
      /* fall through to the free fallback */
    }
  }
  // Free fallback — the Google key on this project has billing disabled,
  // so Geocoding API is REQUEST_DENIED. OpenStreetMap Nominatim needs
  // no key and allows browser CORS calls at this volume.
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=16`,
      { headers: { Accept: "application/json" } },
    );
    const j = await res.json();
    const addr = j?.display_name;
    return typeof addr === "string" && addr.length > 0 ? addr : null;
  } catch {
    return null;
  }
}
