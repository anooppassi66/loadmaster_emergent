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

/**
 * Request permission (contextually) and return the device's current
 * GPS coords. Uses balanced accuracy so it works in both indoor
 * (WiFi/cell) and outdoor scenarios without draining battery.
 *
 * Returns `null` — never throws — when:
 *   • Permission was denied / cannot be asked again
 *   • Device has location services off
 *   • Web browser blocks the permission
 * The caller decides what to do (show a hint, keep field editable).
 */
export async function getCurrentCoords(): Promise<Coords | null> {
  try {
    // Web: React Native Web routes to `navigator.geolocation` under the hood.
    if (Platform.OS === "web") {
      if (!("geolocation" in navigator)) return null;
      return await new Promise<Coords | null>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (p) =>
            resolve({
              lat: p.coords.latitude,
              lng: p.coords.longitude,
            }),
          () => resolve(null),
          { enableHighAccuracy: false, timeout: 10000, maximumAge: 30000 },
        );
      });
    }
    const perm = await Location.getForegroundPermissionsAsync();
    let granted = perm.granted;
    // Ask in context only when we still can — a permanent denial must
    // not loop the system prompt.
    if (!granted && perm.canAskAgain) {
      const req = await Location.requestForegroundPermissionsAsync();
      granted = req.granted;
    }
    if (!granted) return null;
    try {
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      return { lat: pos.coords.latitude, lng: pos.coords.longitude };
    } catch {
      // GPS radio off / fix timed out (common inside quarry cabins) —
      // fall back to the last known fix before giving up.
      try {
        const last = await Location.getLastKnownPositionAsync();
        if (last) {
          return { lat: last.coords.latitude, lng: last.coords.longitude };
        }
      } catch {
        /* no cached fix either */
      }
      return null;
    }
  } catch {
    return null;
  }
}
