import Ionicons from "@react-native-vector-icons/ionicons";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Linking,
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "./safeArea";
import { WebView } from "react-native-webview";
import * as Haptics from "expo-haptics";
import { getCurrentCoords, isCoordsText, reverseGeocodeCoords } from "./geo";
import { suspendAppLockRelock, resumeAppLockRelock } from "./AppLock";
import { colors, monoFont, radius, spacing } from "./theme";

// Google Maps browser key — set in frontend/.env. A client-side Maps key is
// public by design; restrict it in Google Cloud to Maps JavaScript API +
// Places API + Geocoding API + Directions API (and enable billing on the
// project).
export const GOOGLE_MAPS_KEY =
  process.env.EXPO_PUBLIC_GOOGLE_MAPS_BROWSER_KEY || "";

export type LocationPickerResult = {
  address: string;
  lat: number;
  lng: number;
  /** Set when a specific Google place was chosen (search or map POI). */
  placeId?: string;
  name?: string;
  formattedAddress?: string;
};

/**
 * Full-screen bottom-sheet map picker built on **Google Maps**:
 *
 *   • Google Maps JavaScript API for the map rendering
 *   • Google Places Autocomplete for text address search
 *   • Google Geocoding API for reverse geocoding (pin → address)
 *
 * Rendered inside a `WebView` (native) / sandboxed iframe (web) so the same
 * code works on Android, iOS and Web. All UI chrome — search bar, "Save
 * Location" button — is built inside the HTML so the map, search and
 * marker feel like one native surface.
 *
 * Communication back to React Native happens via `postMessage`. The
 * outer RN modal only shows a header and passes the final
 * `{ address, lat, lng }` payload to `onConfirm`.
 */
export function LocationPickerModal({
  visible,
  onClose,
  onConfirm,
  title,
  initial,
  autoLocate = false,
}: {
  visible: boolean;
  onClose: () => void;
  onConfirm: (r: LocationPickerResult) => void;
  title: string;
  initial?: LocationPickerResult | null;
  /** Open straight on the device GPS: map moves there and drops the pin
   *  (the sheet's "Current Location" button). */
  autoLocate?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const webRef = useRef<WebView | null>(null);
  const [ready, setReady] = useState(false);
  const [seedCoords, setSeedCoords] = useState<{ lat: number; lng: number } | null>(
    null,
  );

  // While the map picker is open, suspend App Lock re-locking — opening /
  // closing the full-screen map modal (and the GPS permission prompt it
  // triggers) emits AppState/visibility transitions that must NOT slam the
  // PIN keypad in the user's face when they hit "Save Location".
  useEffect(() => {
    if (!visible) return;
    suspendAppLockRelock();
    return () => resumeAppLockRelock();
  }, [visible]);

  // On first open with no `initial`, try to seed with the device GPS so
  // the map lands near the user (great for "current-location" first use).
  useEffect(() => {
    if (!visible) {
      setReady(false);
      return;
    }
    if (initial) {
      setSeedCoords({ lat: initial.lat, lng: initial.lng });
      return;
    }
    (async () => {
      const c = await getCurrentCoords();
      // Fall back to a central Hyderabad pin if GPS is unavailable — the
      // user can then pan to their real location.
      setSeedCoords(c || { lat: 17.385, lng: 78.4867 });
    })();
  }, [visible, initial]);

  const html = useMemo(() => {
    const start = seedCoords || { lat: 17.385, lng: 78.4867 };
    const seedAddr = initial?.address || "";
    return `<!doctype html>
<html>
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"/>
  <style>
    html,body { margin:0; padding:0; height:100%; width:100%; font-family:-apple-system,"Helvetica Neue",Roboto,Arial,sans-serif; background:#F1F5F9; }
    #app { display:flex; flex-direction:column; height:100vh; position:relative; }
    .search-wrap { position:relative; padding:10px 12px; background:#FFFFFF; border-bottom:1px solid #E2E8F0; box-shadow:0 1px 2px rgba(15,23,42,0.03); z-index:9000; }
    .search-input { width:100%; box-sizing:border-box; padding:12px 44px 12px 14px; border:1px solid #E2E8F0; border-radius:12px; font-size:14px; outline:none; background:#F8FAFC; color:#0F172A; }
    .search-input:focus { border-color:#1A365D; background:#FFFFFF; }
    .clear-btn { position:absolute; top:20px; right:20px; width:26px; height:26px; border-radius:13px; background:#E2E8F0; border:none; display:none; align-items:center; justify-content:center; cursor:pointer; padding:0; }
    .clear-btn.show { display:flex; }
    .clear-btn:active { background:#CBD5E1; }
    .clear-btn svg { width:12px; height:12px; }
    .map-wrap { flex:1; position:relative; display:flex; flex-direction:column; }
    #map { flex:1; position:relative; z-index:1; background:#E2E8F0; }
    /* Google-Maps-style autocomplete dropdown: icon + name + address +
       distance, exactly like the reference screenshot. */
    .results { position:absolute; left:12px; right:12px; top:60px; background:#FFFFFF; border:1px solid #E2E8F0; border-radius:16px; max-height:320px; overflow-y:auto; z-index:9999; box-shadow:0 12px 32px rgba(15,23,42,0.18); display:none; -webkit-overflow-scrolling:touch; touch-action:pan-y; overscroll-behavior:contain; }
    .results.open { display:block; }
    .result-row { display:flex; align-items:center; gap:12px; padding:10px 12px; border-bottom:1px solid #F1F5F9; cursor:pointer; }
    .result-row:last-child { border-bottom:none; }
    .result-row:active, .result-row:hover { background:#F0F9FF; }
    .result-icocol { width:40px; flex-shrink:0; display:flex; flex-direction:column; align-items:center; gap:2px; }
    .result-icon { width:32px; height:32px; border-radius:16px; background:#EEF2F7; display:flex; align-items:center; justify-content:center; }
    .result-icon svg { width:16px; height:16px; }
    .result-dist { font-size:10px; color:#64748B; font-weight:600; white-space:nowrap; }
    .result-texts { flex:1; min-width:0; }
    .result-main { font-size:14px; font-weight:700; color:#0F172A; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .result-sub { font-size:12px; color:#64748B; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-top:1px; }
    .result-go { width:18px; flex-shrink:0; opacity:0.45; display:flex; }
    .result-go svg { width:16px; height:16px; }
    .result-note { padding:12px 14px; font-size:12px; color:#64748B; }
    .result-error { padding:12px 14px; font-size:12px; color:#B91C1C; font-weight:600; }
    /* Recenter button on the right */
    .recenter { position:absolute; right:12px; bottom:16px; width:52px; height:52px; border-radius:26px; background:#FFFFFF; box-shadow:0 6px 18px rgba(15,23,42,0.28); display:flex; align-items:center; justify-content:center; cursor:pointer; z-index:900; border:none; }
    .recenter svg { width:22px; height:22px; }
    .recenter { transition: transform 120ms ease, background-color 120ms ease; -webkit-tap-highlight-color: transparent; }
    .recenter:active { transform: scale(0.92); }
    .recenter.busy { background:#1A365D; pointer-events:none; }
    .recenter.busy svg { stroke:#FFFFFF; }
    .recenter.busy svg circle { fill:#FFFFFF; }
    .finding { color:#64748B; animation: pulse 1.2s ease-in-out infinite; }
    @keyframes pulse { 50% { opacity:0.45; } }
    .recenter.busy svg { animation: spin 1s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    .card { background:#FFFFFF; border-top:1px solid #E2E8F0; padding:12px 14px; padding-bottom:calc(12px + env(safe-area-inset-bottom, 0px)); }
    .picked { display:flex; align-items:flex-start; gap:8px; margin-bottom:10px; }
    .picked-icon { width:28px; height:28px; border-radius:14px; background:#EFF6FF; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
    .picked-icon svg { width:14px; height:14px; }
    .picked-text { flex:1; font-size:13px; color:#0F172A; font-weight:600; line-height:1.35; }
    .picked-addr { font-size:12px; color:#475569; font-weight:500; line-height:1.35; margin-top:2px; display:none; }
    .picked-addr.show { display:block; }
    .picked-coords { font-family:ui-monospace,Menlo,Consolas,monospace; font-size:11px; color:#64748B; margin-top:2px; font-weight:500; }
    .save-btn { width:100%; padding:14px; background:#1A365D; color:#FFFFFF; border:none; border-radius:12px; font-size:15px; font-weight:800; letter-spacing:0.3px; cursor:pointer; }
    .save-btn:disabled { opacity:0.5; }
    .toast { position:absolute; top:70px; left:12px; right:12px; padding:8px 12px; background:#0F172A; color:#FFFFFF; border-radius:8px; font-size:12px; text-align:center; z-index:30; opacity:0; transition:opacity 0.2s; pointer-events:none; }
    .toast.show { opacity:1; }
  </style>
</head>
<body>
  <div id="app">
    <div class="search-wrap">
      <input id="search" class="search-input" type="text" placeholder="Search address or place…" autocomplete="off" value="${seedAddr.replace(/"/g, "&quot;")}"/>
      <button id="clear" class="clear-btn" type="button" title="Clear">
        <svg viewBox="0 0 24 24" fill="none" stroke="#334155" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="6" y1="18" x2="18" y2="6"/></svg>
      </button>
      <div id="results" class="results"></div>
    </div>
    <div class="map-wrap">
      <div id="map"></div>
      <div id="recenter" class="recenter" title="Use my current location">
        <svg viewBox="0 0 24 24" fill="none" stroke="#1A365D" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3" fill="#1A365D"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>
      </div>
    </div>
    <div class="card">
      <div class="picked">
        <div class="picked-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="#1A365D" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 1118 0z"/><circle cx="12" cy="10" r="3"/></svg>
        </div>
        <div style="flex:1">
          <div id="pickedText" class="picked-text">Tap the map or use ⊙ to select a location</div>
          <div id="pickedAddr" class="picked-addr"></div>
          <div id="pickedCoords" class="picked-coords"></div>
        </div>
      </div>
      <button id="saveBtn" class="save-btn" disabled>Save Location</button>
    </div>
    <div id="toast" class="toast"></div>
  </div>
  <script>
    // Message bridge that works both inside a React Native WebView and
    // inside a plain browser iframe (web preview). Prefer the native
    // bridge when available so the same code runs unmodified on iOS,
    // Android and the web.
    function sendToHost(msg) {
      try {
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(msg);
        } else if (window.parent && window.parent !== window) {
          window.parent.postMessage(msg, '*');
        }
      } catch (e) { /* ignore */ }
    }

    const startLat = ${start.lat};
    const startLng = ${start.lng};

    let map = null, marker = null, meMarker = null, geocoder = null;
    let currentPick = null;
    const $ = (id) => document.getElementById(id);

    function toast(msg) {
      const t = $('toast');
      t.textContent = msg;
      t.classList.add('show');
      setTimeout(() => t.classList.remove('show'), 1800);
    }

    function fmtCoord(v) { return Number(v).toFixed(5); }

    // Red teardrop pin (same shape as the old picker) as an SVG data URL.
    function pinIcon() {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 40"><path d="M16 0C7.16 0 0 7.16 0 16c0 11.2 16 24 16 24s16-12.8 16-24C32 7.16 24.84 0 16 0z" fill="#EF4444"/><circle cx="16" cy="16" r="6" fill="#FFFFFF"/></svg>';
      return {
        url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg),
        scaledSize: new google.maps.Size(36, 44),
        anchor: new google.maps.Point(18, 42),
      };
    }

    // place = { placeId, name, formattedAddress } when a real Google place
    // was chosen — the place's own name is shown (never a nearby area).
    function setPick(lat, lng, addressHint, place) {
      const p = { lat: Number(lat), lng: Number(lng) };
      if (!marker) {
        marker = new google.maps.Marker({ position: p, map: map, draggable: true, icon: pinIcon(), animation: google.maps.Animation.DROP });
        marker.addListener('dragend', () => {
          const ll = marker.getPosition();
          setPick(ll.lat(), ll.lng(), null);
        });
      } else {
        marker.setPosition(p);
      }
      map.panTo(p);
      if (map.getZoom() < 16) map.setZoom(16);
      currentPick = { lat: p.lat, lng: p.lng, address: addressHint || '' };
      $('pickedCoords').textContent = fmtCoord(p.lat) + ', ' + fmtCoord(p.lng);
      $('saveBtn').disabled = false;
      $('pickedText').classList.remove('finding');
      setAddrLine('');
      if (place && place.name) {
        const fa = place.formattedAddress || '';
        currentPick.placeId = place.placeId || '';
        currentPick.name = place.name;
        currentPick.formattedAddress = fa;
        currentPick.address = joinLabel(place.name, fa);
        $('pickedText').textContent = place.name;
        setAddrLine(fa);
      } else if (addressHint) {
        $('pickedText').textContent = addressHint;
      } else {
        reverseGeocode(p.lat, p.lng);
      }
    }

    function setAddrLine(t) {
      $('pickedAddr').textContent = t || '';
      $('pickedAddr').classList.toggle('show', !!t);
    }
    // "Name, full address" — skip the name when the address already starts with it.
    function joinLabel(name, addr) {
      if (!addr) return name || '';
      if (!name || addr.indexOf(name) === 0) return addr;
      return name + ', ' + addr;
    }

    // Place details by Place ID: Places API (New) first, legacy fallback.
    async function fetchPlace(placeId) {
      const lib = await ensurePlaces();
      if (lib.Place) {
        try {
          const pl = new lib.Place({ id: placeId });
          await pl.fetchFields({ fields: ['displayName', 'formattedAddress', 'location'] });
          if (pl.displayName && pl.location) {
            return { placeId: placeId, name: pl.displayName, formattedAddress: pl.formattedAddress || '', lat: pl.location.lat(), lng: pl.location.lng() };
          }
        } catch (e) { /* try legacy */ }
      }
      return new Promise((resolve, reject) => {
        const svc = new google.maps.places.PlacesService(map);
        svc.getDetails({ placeId: placeId, fields: ['name', 'formatted_address', 'geometry'], sessionToken: sessionToken || undefined }, (pl, st) => {
          if (st === 'OK' && pl && pl.name && pl.geometry && pl.geometry.location) {
            resolve({ placeId: placeId, name: pl.name, formattedAddress: pl.formatted_address || '', lat: pl.geometry.location.lat(), lng: pl.geometry.location.lng() });
          } else reject(new Error('details ' + st));
        });
      });
    }

    // GPS pick → the actual named place at the spot (Places API New,
    // nearest within 60 m). Pin stays on the GPS fix; only the label
    // becomes the real place name + its address.
    async function nameFromNearby(pick) {
      try {
        const lib = await ensurePlaces();
        if (!lib.Place || !lib.Place.searchNearby) return;
        const { places } = await lib.Place.searchNearby({
          fields: ['id', 'displayName', 'formattedAddress', 'location'],
          locationRestriction: { center: { lat: pick.lat, lng: pick.lng }, radius: 60 },
          maxResultCount: 1,
          rankPreference: (lib.SearchNearbyRankPreference && lib.SearchNearbyRankPreference.DISTANCE) || 'DISTANCE',
        });
        const pl = places && places[0];
        if (!pl || !pl.displayName || currentPick !== pick) return;
        // Update the SAME pick object so the GPS refinement in recenter()
        // still recognises it.
        const fa = pl.formattedAddress || '';
        pick.placeId = pl.id;
        pick.name = pl.displayName;
        pick.formattedAddress = fa;
        pick.address = joinLabel(pl.displayName, fa);
        $('pickedText').classList.remove('finding');
        $('pickedText').textContent = pl.displayName;
        setAddrLine(fa);
      } catch (e) { /* keep the reverse-geocoded label */ }
    }

    // Key-free OpenStreetMap lookup. zoom 18 → the exact named spot
    // (metro station, shop, colony); returns "Name, Area, City, State".
    function osmName(lat, lng, zoom) {
      return fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&namedetails=1&accept-language=en&zoom=' + zoom + '&lat=' + lat + '&lon=' + lng, { headers: { Accept: 'application/json' } })
        .then((r) => r.json())
        .then((j) => {
          const a = j.address || {};
          const nd = j.namedetails || {};
          const area = a.neighbourhood || a.suburb || a.quarter || a.village || '';
          const title = nd['name:en'] || j.name || area;
          const parts = [title, area, a.city || a.town || a.county || a.state_district, a.state]
            .filter((x) => x && String(x).trim());
          const uniq = parts.filter((x, i) => parts.indexOf(x) === i);
          return uniq.join(', ');
        });
    }

    // Google Geocoding API: pin → friendly address.
    function reverseGeocode(lat, lng) {
      $('pickedText').textContent = 'Finding address…';
      $('pickedText').classList.add('finding');
      const pickAt = currentPick;
      const apply = (name) => {
        if (currentPick !== pickAt) return; // a newer pin won
        if (pickAt && pickAt.name) return; // a real place name already won
        $('pickedText').classList.remove('finding');
        $('pickedText').textContent = name || 'Selected location';
        if (currentPick) currentPick.address = name || '';
      };
      geocoder.geocode({ location: { lat: lat, lng: lng } }, (results, status) => {
        if (status === 'OK' && results && results.length > 0) { apply(results[0].formatted_address); return; }
        // Google geocoding off (billing) → OpenStreetMap (street-level),
        // then BigDataCloud (area-level) as the last resort.
        osmName(lat, lng, 17).then((n) => { if (n) apply(n); else throw new Error('empty'); }).catch(() => fetch('https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=' + lat + '&longitude=' + lng + '&localityLanguage=en')
          .then((r) => r.json())
          .then((j) => {
            const parts = [j.locality, j.city, j.principalSubdivision].filter((p) => p && String(p).trim());
            const uniq = parts.filter((p, i) => i === 0 || p !== parts[i - 1]);
            apply(uniq.join(', '));
          })
          .catch(() => apply('')));
      });
    }

    // Live "me" dot (blue puck with white halo).
    function updateMeMarker(lat, lng) {
      const icon = { path: google.maps.SymbolPath.CIRCLE, scale: 8, fillColor: '#3B82F6', fillOpacity: 1, strokeColor: '#FFFFFF', strokeWeight: 3 };
      if (!meMarker) meMarker = new google.maps.Marker({ position: { lat: lat, lng: lng }, map: map, icon: icon, clickable: false });
      else meMarker.setPosition({ lat: lat, lng: lng });
    }

    // Last GPS fix seen on this map (warmed up as soon as the map opens).
    let lastFix = null; // { lat, lng, at }
    let locating = false;
    function noteFix(p) {
      lastFix = { lat: p.coords.latitude, lng: p.coords.longitude, at: Date.now() };
      updateMeMarker(lastFix.lat, lastFix.lng);
    }
    function metersBetween(a, b) {
      const R = 6371000, toR = Math.PI / 180;
      const dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) ** 2;
      return 2 * R * Math.asin(Math.sqrt(h));
    }

    // ⊙ "Use current location": instant pin from the warm fix (<60s old),
    // then a high-accuracy fix refines it in the background — the pin
    // only moves if the better fix is >20 m away and the user hasn't
    // re-picked meanwhile.
    function recenter() {
      if (locating) return;
      const btn = $('recenter');
      btn.classList.add('busy');
      locating = true;
      let instantPick = null;
      const done = () => { locating = false; btn.classList.remove('busy'); };
      const drop = (lat, lng) => {
        updateMeMarker(lat, lng);
        if (map.getZoom() < 17) map.setZoom(17);
        setPick(lat, lng, null); // pin + address lookup + Save enabled
        instantPick = currentPick;
        nameFromNearby(currentPick);
        sendToHost(JSON.stringify({ type: 'haptic' }));
      };
      if (lastFix && Date.now() - lastFix.at < 60000) {
        drop(lastFix.lat, lastFix.lng);
        btn.classList.remove('busy'); // instant result — refine silently
      }
      if (!navigator.geolocation) {
        if (!instantPick) toast('GPS not available');
        done();
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (p) => {
          noteFix(p);
          const fresh = { lat: lastFix.lat, lng: lastFix.lng };
          if (!instantPick) drop(fresh.lat, fresh.lng);
          else if (currentPick === instantPick && metersBetween(instantPick, fresh) > 20) {
            setPick(fresh.lat, fresh.lng, null);
            instantPick = currentPick;
            nameFromNearby(currentPick);
          }
          done();
        },
        () => {
          done();
          if (instantPick) return; // the warm fix already did the job
          toast('Turn on Location to use your current spot');
          sendToHost(JSON.stringify({ type: 'gps_denied' }));
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 10000 },
      );
    }

    function initMap() {
      map = new google.maps.Map($('map'), {
        center: { lat: startLat, lng: startLng },
        zoom: 15,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        gestureHandling: 'greedy',
        cameraControl: false,
        zoomControl: false,
        keyboardShortcuts: false,
      });
      geocoder = new google.maps.Geocoder();
      // A map tap is also an "outside the dropdown" tap — close the list
      // (the document-level pointerdown guard covers it too; this is a
      // belt-and-braces for engines where the map swallows pointer events).
      map.addListener('click', (e) => {
        $('results').classList.remove('open');
        // Tapped a named place (POI) → use ITS name + address, not the
        // coarse area from reverse geocoding; hide Google's info bubble.
        if (e.placeId) {
          if (e.stop) e.stop();
          const lat = e.latLng.lat(), lng = e.latLng.lng();
          setPick(lat, lng, 'Finding place…');
          currentPick.address = ''; // don't save the placeholder text
          $('pickedText').classList.add('finding');
          const pickAt = currentPick;
          const placeId = e.placeId;
          fetchPlace(placeId)
            .then((pl) => {
              if (currentPick !== pickAt) return;
              // Keep the pin exactly on the place itself.
              setPick(pl.lat, pl.lng, null, pl);
            })
            .catch(() => {
              if (currentPick !== pickAt) return;
              // Places unavailable → best-effort name from OpenStreetMap.
              osmName(lat, lng, 18)
                .then((n) => {
                  if (currentPick !== pickAt) return;
                  if (!n) { reverseGeocode(lat, lng); return; }
                  $('pickedText').classList.remove('finding');
                  $('pickedText').textContent = n;
                  currentPick.address = n;
                  currentPick.placeId = placeId;
                })
                .catch(() => { if (currentPick === pickAt) reverseGeocode(lat, lng); });
            });
          return;
        }
        setPick(e.latLng.lat(), e.latLng.lng(), null);
      });

      $('recenter').addEventListener('click', recenter);

      // Warm the GPS as soon as the map opens: a quick cached/network fix
      // first, then keep it fresh so ⊙ can drop the pin instantly.
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(noteFix, () => {}, { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 });
        try {
          navigator.geolocation.watchPosition(noteFix, () => {}, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
        } catch (e) {}
      }

      // If we opened with an existing selection, pre-drop the marker.
      ${initial ? `setPick(${initial.lat}, ${initial.lng}, ${JSON.stringify(initial.address || "")});` : ""}
      ${autoLocate ? "setTimeout(recenter, 0);" : ""}

      // Signal ready so the outer RN can hide its loading spinner.
      sendToHost(JSON.stringify({ type: 'ready' }));
    }
    window.initMap = initMap;

    // Google auth failures (bad key / missing APIs / referrer restrictions)
    // surface as a readable message instead of a dead grey map.
    window.gm_authFailure = function () {
      toast('Google Maps key error — check API key restrictions');
      $('pickedText').textContent = 'Map unavailable — Google API key rejected. Check Google Cloud settings.';
      sendToHost(JSON.stringify({ type: 'ready' }));
    };

    // ---------- Google-Maps-style place autocomplete ---------------------
    // Live suggestions as the user types, biased to India + the current
    // map center, each row showing icon / place name / address / distance.
    // Uses the NEW Places API (AutocompleteSuggestion + Place.fetchFields)
    // and falls back to the legacy AutocompleteService + PlacesService for
    // older keys. Any failure renders an inline error row — the screen
    // keeps working (map tap-to-pick unaffected), nobody is logged out.
    let searchTimer = null;
    let searchSeq = 0;
    let sessionToken = null;
    let placesLib = null;

    async function ensurePlaces() {
      if (!placesLib) placesLib = await google.maps.importLibrary('places');
      return placesLib;
    }

    function esc(s) {
      return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function fmtDist(m) {
      if (m == null || !isFinite(m)) return '';
      return m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1) + ' km';
    }

    function iconFor(types) {
      const t = types || [];
      const pin = '<svg viewBox="0 0 24 24" fill="none" stroke="#475569" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 1118 0z"/><circle cx="12" cy="10" r="3"/></svg>';
      const transit = '<svg viewBox="0 0 24 24" fill="none" stroke="#475569" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="14" rx="3"/><path d="M4 11h16M8 21l1.5-4M16 21l-1.5-4"/><circle cx="8.5" cy="14.5" r="0.5" fill="#475569"/><circle cx="15.5" cy="14.5" r="0.5" fill="#475569"/></svg>';
      const airport = '<svg viewBox="0 0 24 24" fill="none" stroke="#475569" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12l20-7-7 20-3-8-10-5z"/></svg>';
      const city = '<svg viewBox="0 0 24 24" fill="none" stroke="#475569" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 9h1M9 13h1M9 17h1M14 9h1M14 13h1M14 17h1"/></svg>';
      if (t.indexOf('airport') >= 0) return airport;
      if (t.indexOf('transit_station') >= 0 || t.indexOf('subway_station') >= 0 || t.indexOf('train_station') >= 0 || t.indexOf('bus_station') >= 0) return transit;
      if (t.indexOf('locality') >= 0 || t.indexOf('sublocality') >= 0 || t.indexOf('political') >= 0 || t.indexOf('neighborhood') >= 0) return city;
      return pin;
    }

    const GO_ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="#64748B" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17L17 7M9 7h8v8"/></svg>';

    function renderNote(text, isError) {
      $('results').innerHTML = '<div class="' + (isError ? 'result-error' : 'result-note') + '">' + esc(text) + '</div>';
      $('results').classList.add('open');
    }

    function renderRows(rows) {
      const el = $('results');
      if (!rows.length) { renderNote('No matching places', false); return; }
      el.innerHTML = rows.map((r, idx) => (
        '<div class="result-row" data-i="' + idx + '">' +
          '<div class="result-icocol">' +
            '<div class="result-icon">' + iconFor(r.types) + '</div>' +
            (r.dist ? '<div class="result-dist">' + esc(r.dist) + '</div>' : '') +
          '</div>' +
          '<div class="result-texts">' +
            '<div class="result-main">' + esc(r.main) + '</div>' +
            (r.sub ? '<div class="result-sub">' + esc(r.sub) + '</div>' : '') +
          '</div>' +
          '<div class="result-go">' + GO_ARROW + '</div>' +
        '</div>'
      )).join('');
      Array.from(el.querySelectorAll('.result-row')).forEach((row) => {
        // Plain 'click' — the browser only fires it for a real tap, never
        // mid-scroll, so swiping through the list can't select by accident.
        row.addEventListener('click', (ev) => {
          ev.preventDefault();
          const chosen = rows[Number(row.getAttribute('data-i'))];
          if (chosen) choosePlace(chosen);
        });
      });
      el.classList.add('open');
    }

    // Fetch place details (lat/lng + name + formatted address) and drop the
    // pin. New API first, legacy PlacesService as fallback.
    async function choosePlace(chosen) {
      try {
        $('results').classList.remove('open');
        $('search').value = chosen.main;
        $('clear').classList.add('show');
        $('search').blur();
        $('pickedText').textContent = 'Loading place details…';
        const pl = await fetchPlace(chosen.id);
        if (!pl.name) pl.name = chosen.main;
        if (!pl.formattedAddress) pl.formattedAddress = chosen.sub || '';
        setPick(pl.lat, pl.lng, null, pl);
        // A details call ends the autocomplete session (Google billing rule).
        sessionToken = null;
      } catch (e) {
        $('pickedText').textContent = 'Could not load that place — tap the map instead.';
        toast('Place details failed');
      }
    }

    async function runSearch(q, seq) {
      try {
        const lib = await ensurePlaces();
        const center = map.getCenter();
        const origin = { lat: center.lat(), lng: center.lng() };
        if (lib.AutocompleteSuggestion && lib.AutocompleteSessionToken) {
          // ---- Places API (New) ----
          if (!sessionToken) sessionToken = new lib.AutocompleteSessionToken();
          const res = await lib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input: q,
            sessionToken: sessionToken,
            includedRegionCodes: ['in'],
            origin: origin,
            locationBias: { center: origin, radius: 50000 },
          });
          if (seq !== searchSeq) return; // a newer keystroke superseded this one
          const rows = (res.suggestions || [])
            .map((s) => s.placePrediction)
            .filter(Boolean)
            .map((pp) => ({
              id: pp.placeId,
              main: pp.mainText ? pp.mainText.text : (pp.text ? pp.text.text : ''),
              sub: pp.secondaryText ? pp.secondaryText.text : '',
              types: pp.types || [],
              dist: fmtDist(pp.distanceMeters),
            }));
          renderRows(rows);
        } else {
          // ---- Legacy Places API fallback ----
          if (!sessionToken) sessionToken = new google.maps.places.AutocompleteSessionToken();
          const svc = new google.maps.places.AutocompleteService();
          const preds = await new Promise((resolve, reject) => {
            svc.getPlacePredictions({
              input: q,
              sessionToken: sessionToken,
              componentRestrictions: { country: 'in' },
              location: new google.maps.LatLng(origin.lat, origin.lng),
              radius: 50000,
            }, (list, status) => {
              if (status === 'OK' || status === 'ZERO_RESULTS') resolve(list || []);
              else reject(new Error('predictions ' + status));
            });
          });
          if (seq !== searchSeq) return;
          renderRows(preds.map((pp) => ({
            id: pp.place_id,
            main: pp.structured_formatting ? pp.structured_formatting.main_text : pp.description,
            sub: pp.structured_formatting ? (pp.structured_formatting.secondary_text || '') : '',
            types: pp.types || [],
            dist: fmtDist(pp.distance_meters),
          })));
        }
      } catch (e) {
        if (seq !== searchSeq) return;
        renderNote('Search unavailable — enable Places API + billing on the Google key. You can still tap the map to pick.', true);
      }
    }

    // Search-box wiring: debounce keystrokes, collapse on blur (delayed so
    // a row tap registers first), clear button wipes the query.
    $('search').addEventListener('input', (e) => {
      const v = e.target.value;
      $('clear').classList.toggle('show', !!(v && v.length > 0));
      clearTimeout(searchTimer);
      const s = (v || '').trim();
      if (s.length < 2) { $('results').classList.remove('open'); return; }
      const seq = ++searchSeq;
      searchTimer = setTimeout(() => runSearch(s, seq), 300);
    });
    $('search').addEventListener('focus', (e) => {
      const val = e.target.value.trim();
      if (val.length >= 2 && $('results').innerHTML.trim()) $('results').classList.add('open');
    });
    // IMPORTANT: no blur-to-hide. On touch devices, tapping/scrolling the
    // dropdown moves focus out of the input — a blur listener would
    // collapse the list mid-gesture (the reported bug). Instead, only an
    // explicit OUTSIDE tap hides the dropdown (capture phase so the map
    // can't swallow it first).
    document.addEventListener('pointerdown', (ev) => {
      const r = $('results');
      if (!r.classList.contains('open')) return;
      const t = ev.target;
      if (r.contains(t) || $('search').contains(t) || $('clear').contains(t)) return;
      r.classList.remove('open');
    }, true);
    // Touches INSIDE the open dropdown must never bubble into map/other
    // handlers — belt-and-braces so scrolling can't trigger map taps.
    $('results').addEventListener('pointerdown', (ev) => ev.stopPropagation());
    $('results').addEventListener('touchstart', (ev) => ev.stopPropagation(), { passive: true });
    $('clear').addEventListener('click', (ev) => {
      ev.preventDefault();
      const inp = $('search');
      inp.value = '';
      inp.dispatchEvent(new Event('input'));
      $('clear').classList.remove('show');
      $('results').classList.remove('open');
      inp.focus();
    });
    if ($('search').value && $('search').value.length > 0) $('clear').classList.add('show');



    $('saveBtn').addEventListener('click', () => {
      if (!currentPick) return;
      sendToHost(JSON.stringify({ type: 'save', payload: currentPick }));
    });

    // If Google fails to load at all (offline / blocked), don't leave the
    // outer spinner running forever.
    setTimeout(() => {
      if (!window.google || !window.google.maps) {
        $('pickedText').textContent = 'Map failed to load — check internet and the Google API key.';
        sendToHost(JSON.stringify({ type: 'ready' }));
      }
    }, 8000);
  </script>
  <script async defer src="https://maps.googleapis.com/maps/api/js?key=${GOOGLE_MAPS_KEY}&loading=async&libraries=places&callback=initMap"></script>
</body>
</html>`;
  }, [seedCoords, initial, autoLocate]);

  // Fresh iframe/webview each open so the search box starts empty.
  const webKey = `${visible ? "on" : "off"}-${seedCoords?.lat}-${seedCoords?.lng}`;

  // Never save raw coordinates as the "address" — resolve a place
  // name first (Google → BigDataCloud → OSM chain in geo.ts).
  const confirmPick = async (p: LocationPickerResult) => {
    let address = p.address || "";
    if (isCoordsText(address)) address = (await reverseGeocodeCoords(p.lat, p.lng)) || "";
    onConfirm({
      address,
      lat: p.lat,
      lng: p.lng,
      ...(p.placeId ? { placeId: p.placeId } : {}),
      ...(p.name ? { name: p.name } : {}),
      ...(p.formattedAddress ? { formattedAddress: p.formattedAddress } : {}),
    });
  };

  return (
    <Modal
        statusBarTranslucent
        navigationBarTranslucent
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.root,
          { paddingTop: insets.top },
        ]}
      >
        <View style={styles.header}>
          <Pressable
            testID="location-picker-close"
            onPress={onClose}
            hitSlop={12}
            style={styles.headerBtn}
          >
            <Ionicons name="close" size={22} color={colors.onSurface} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {title}
            </Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              Search, tap the map or use current location
            </Text>
          </View>
        </View>
        <View style={{ flex: 1 }}>
          {seedCoords ? (
            Platform.OS === "web" ? (
              <WebFrame
                key={webKey}
                html={html}
                onMessage={(data) => {
                  if (data.type === "save" && data.payload) {
                    void confirmPick(data.payload);
                    onClose();
                  } else if (data.type === "ready") {
                    setReady(true);
                  }
                }}
              />
            ) : (
              <WebView
                key={webKey}
                ref={webRef}
                originWhitelist={["*"]}
                source={{ html }}
                geolocationEnabled
                javaScriptEnabled
                domStorageEnabled
                onMessage={(evt) => {
                  try {
                    const data = JSON.parse(evt.nativeEvent.data);
                    if (data.type === "save" && data.payload) {
                      void confirmPick(data.payload);
                      onClose();
                    } else if (data.type === "ready") {
                      setReady(true);
                    } else if (data.type === "haptic") {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                    } else if (data.type === "gps_denied") {
                      // Never dead-end: offer the system Settings page.
                      Alert.alert(
                        "Location is off",
                        "Turn on Location to use your current spot, or tap the map to pick it.",
                        [
                          { text: "Not now", style: "cancel" },
                          { text: "Open Settings", onPress: () => Linking.openSettings() },
                        ],
                      );
                    }
                  } catch {
                    /* ignore */
                  }
                }}
                style={{ flex: 1, backgroundColor: colors.surface }}
              />
            )
          ) : null}
          {!ready ? (
            <View style={styles.loading} pointerEvents="none">
              <ActivityIndicator color={colors.brand} />
              <Text style={styles.loadingText}>Loading map…</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  headerBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: 0.2,
  },
  headerSub: {
    fontSize: 11.5,
    color: colors.muted,
    marginTop: 2,
    fontFamily: monoFont,
  },
  loading: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: colors.surface,
  },
  loadingText: {
    fontSize: 12,
    color: colors.muted,
    fontWeight: "700",
  },
});

// Suppress unused import warning while keeping symbol references stable
// for potential future refactors that access radius from styles.
void radius;

/**
 * Tiny web-only wrapper that renders a sandboxed <iframe> and pipes
 * `window.postMessage` events from it back into a normal React callback.
 * Filters incoming messages by matching `event.source` against the
 * iframe's `contentWindow` so noise from other frames on the page
 * (dev tools, hot-reload, etc.) is ignored.
 */
export function WebFrame({
  html,
  onMessage,
}: {
  html: string;
  onMessage: (data: any) => void;
}) {
  const ref = useRef<HTMLIFrameElement | null>(null);
  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      // Only accept messages from OUR iframe
      if (ref.current && ev.source !== ref.current.contentWindow) return;
      let data = ev.data as any;
      if (typeof data === "string") {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      if (data && typeof data === "object" && data.type) {
        onMessage(data);
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [onMessage]);
  return (
    <iframe
      ref={ref}
      srcDoc={html}
      style={{ border: 0, width: "100%", height: "100%" }}
      allow="geolocation"
      title="Location picker"
    />
  );
}
