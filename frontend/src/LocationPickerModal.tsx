import Ionicons from "@react-native-vector-icons/ionicons";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { getCurrentCoords } from "./geo";
import { suspendAppLockRelock, resumeAppLockRelock } from "./AppLock";
import { colors, monoFont, radius, spacing } from "./theme";

// Google Maps browser key — set in frontend/.env. A client-side Maps key is
// public by design; restrict it in Google Cloud to Maps JavaScript API +
// Places API + Geocoding API (and enable billing on the project).
const GOOGLE_MAPS_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_BROWSER_KEY || "";

export type LocationPickerResult = {
  address: string;
  lat: number;
  lng: number;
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
}: {
  visible: boolean;
  onClose: () => void;
  onConfirm: (r: LocationPickerResult) => void;
  title: string;
  initial?: LocationPickerResult | null;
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
    #map { flex:1; position:relative; z-index:1; background:#E2E8F0; }
    /* Google Places Autocomplete dropdown must float above the map panes */
    .pac-container { z-index:99999 !important; border:1px solid #E2E8F0; border-radius:12px; margin-top:6px; box-shadow:0 12px 32px rgba(15,23,42,0.18); font-family:inherit; overflow:hidden; }
    .pac-item { padding:10px 12px; font-size:13px; color:#0F172A; cursor:pointer; }
    .pac-item:hover { background:#F0F9FF; }
    .pac-item-query { font-size:13px; color:#0F172A; }
    /* Recenter button on the right */
    .recenter { position:absolute; right:12px; bottom:16px; width:52px; height:52px; border-radius:26px; background:#FFFFFF; box-shadow:0 6px 18px rgba(15,23,42,0.28); display:flex; align-items:center; justify-content:center; cursor:pointer; z-index:900; border:none; }
    .recenter svg { width:22px; height:22px; }
    .recenter.busy { opacity:0.6; }
    .card { background:#FFFFFF; border-top:1px solid #E2E8F0; padding:12px 14px; padding-bottom:calc(12px + env(safe-area-inset-bottom, 0px)); }
    .picked { display:flex; align-items:flex-start; gap:8px; margin-bottom:10px; }
    .picked-icon { width:28px; height:28px; border-radius:14px; background:#EFF6FF; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
    .picked-icon svg { width:14px; height:14px; }
    .picked-text { flex:1; font-size:13px; color:#0F172A; font-weight:600; line-height:1.35; }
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
    </div>
    <div id="map"></div>
    <div id="recenter" class="recenter" title="My location">
      <svg viewBox="0 0 24 24" fill="none" stroke="#1A365D" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3" fill="#1A365D"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>
    </div>
    <div class="card">
      <div class="picked">
        <div class="picked-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="#1A365D" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 1118 0z"/><circle cx="12" cy="10" r="3"/></svg>
        </div>
        <div style="flex:1">
          <div id="pickedText" class="picked-text">Drop a pin on the map</div>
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

    function setPick(lat, lng, addressHint) {
      const p = { lat: Number(lat), lng: Number(lng) };
      if (!marker) {
        marker = new google.maps.Marker({ position: p, map: map, draggable: true, icon: pinIcon() });
        marker.addListener('dragend', () => {
          const ll = marker.getPosition();
          setPick(ll.lat(), ll.lng(), null);
        });
      } else {
        marker.setPosition(p);
      }
      map.panTo(p);
      if (map.getZoom() < 16) map.setZoom(16);
      currentPick = { lat: p.lat, lng: p.lng, address: addressHint || (currentPick ? currentPick.address : '') || '' };
      $('pickedCoords').textContent = fmtCoord(p.lat) + ', ' + fmtCoord(p.lng);
      $('saveBtn').disabled = false;
      if (addressHint) {
        $('pickedText').textContent = addressHint;
      } else {
        reverseGeocode(p.lat, p.lng);
      }
    }

    // Google Geocoding API: pin → friendly address.
    function reverseGeocode(lat, lng) {
      $('pickedText').textContent = 'Looking up address…';
      geocoder.geocode({ location: { lat: lat, lng: lng } }, (results, status) => {
        const ok = status === 'OK' && results && results.length > 0;
        const name = ok ? results[0].formatted_address : (fmtCoord(lat) + ', ' + fmtCoord(lng));
        $('pickedText').textContent = name;
        if (currentPick) currentPick.address = name;
      });
    }

    // Live "me" dot (blue puck with white halo).
    function updateMeMarker(lat, lng) {
      const icon = { path: google.maps.SymbolPath.CIRCLE, scale: 8, fillColor: '#3B82F6', fillOpacity: 1, strokeColor: '#FFFFFF', strokeWeight: 3 };
      if (!meMarker) meMarker = new google.maps.Marker({ position: { lat: lat, lng: lng }, map: map, icon: icon, clickable: false });
      else meMarker.setPosition({ lat: lat, lng: lng });
    }

    // Right-side recenter button — pans to the last known "me" location,
    // or requests a fresh fix if we don't have one yet.
    function recenter() {
      const btn = $('recenter');
      btn.classList.add('busy');
      if (meMarker) {
        map.panTo(meMarker.getPosition());
        map.setZoom(17);
        btn.classList.remove('busy');
        return;
      }
      if (!navigator.geolocation) { toast('GPS not available'); btn.classList.remove('busy'); return; }
      navigator.geolocation.getCurrentPosition((p) => {
        updateMeMarker(p.coords.latitude, p.coords.longitude);
        map.panTo({ lat: p.coords.latitude, lng: p.coords.longitude });
        map.setZoom(17);
        btn.classList.remove('busy');
      }, () => { btn.classList.remove('busy'); toast('Turn on Location to recenter'); }, { enableHighAccuracy: false, timeout: 10000 });
    }

    function initMap() {
      map = new google.maps.Map($('map'), {
        center: { lat: startLat, lng: startLng },
        zoom: 15,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        gestureHandling: 'greedy',
      });
      geocoder = new google.maps.Geocoder();
      map.addListener('click', (e) => setPick(e.latLng.lat(), e.latLng.lng(), null));

      // Google Places Autocomplete bound to the search input — suggestions
      // render in Google's own .pac-container dropdown (styled in <style>).
      // Guarded: if the Places API isn't enabled on the key yet, the map
      // picker must still work — only the search is unavailable.
      try {
        if (google.maps.places) {
          const ac = new google.maps.places.Autocomplete($('search'), { fields: ['geometry', 'formatted_address', 'name'] });
          ac.addListener('place_changed', () => {
            const place = ac.getPlace();
            if (!place || !place.geometry || !place.geometry.location) { toast('Pick a suggestion from the list'); return; }
            const loc = place.geometry.location;
            const label = place.formatted_address || place.name || '';
            setPick(loc.lat(), loc.lng(), label);
            $('clear').classList.add('show');
            $('search').blur();
          });
        } else {
          $('search').placeholder = 'Search unavailable — tap the map to pick';
        }
      } catch (e) {
        $('search').placeholder = 'Search unavailable — tap the map to pick';
      }

      $('recenter').addEventListener('click', recenter);

      // Silently paint the blue "me" dot at startup so the map looks alive.
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition((p) => {
          updateMeMarker(p.coords.latitude, p.coords.longitude);
        }, () => {}, { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 });
      }

      // If we opened with an existing selection, pre-drop the marker.
      ${initial ? `setPick(${initial.lat}, ${initial.lng}, ${JSON.stringify(initial.address || "")});` : ""}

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

    // Search-box helpers that do not depend on the Maps library.
    $('search').addEventListener('input', (e) => {
      $('clear').classList.toggle('show', !!(e.target.value && e.target.value.length > 0));
    });
    $('clear').addEventListener('click', (ev) => {
      ev.preventDefault();
      const inp = $('search');
      inp.value = '';
      inp.dispatchEvent(new Event('input'));
      $('clear').classList.remove('show');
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
  }, [seedCoords, initial]);

  // Fresh iframe/webview each open so the search box starts empty.
  const webKey = `${visible ? "on" : "off"}-${seedCoords?.lat}-${seedCoords?.lng}`;

  return (
    <Modal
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
            <Text style={styles.headerSub}>
              Search, tap the map or use the ⊙ button to recenter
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
                    onConfirm({
                      address: data.payload.address || "",
                      lat: data.payload.lat,
                      lng: data.payload.lng,
                    });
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
                      onConfirm({
                        address: data.payload.address || "",
                        lat: data.payload.lat,
                        lng: data.payload.lng,
                      });
                      onClose();
                    } else if (data.type === "ready") {
                      setReady(true);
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
function WebFrame({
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
