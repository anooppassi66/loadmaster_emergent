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
import { colors, monoFont, radius, spacing } from "./theme";

export type LocationPickerResult = {
  address: string;
  lat: number;
  lng: number;
};

/**
 * Full-screen bottom-sheet map picker built on **free**, no-key stacks:
 *
 *   • Leaflet + OpenStreetMap tiles for the map rendering
 *   • Nominatim (OpenStreetMap) for text address search & reverse geocoding
 *
 * Rendered inside a `WebView` so the same code works on Android, iOS and
 * Web without pulling in `react-native-maps` (which requires Google keys
 * on Android). All UI chrome — search bar, "Save Location" button — is
 * built inside the WebView HTML so the map, search and marker feel like
 * one native surface.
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
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
  <style>
    html,body { margin:0; padding:0; height:100%; width:100%; font-family:-apple-system,"Helvetica Neue",Roboto,Arial,sans-serif; background:#F1F5F9; }
    #app { display:flex; flex-direction:column; height:100vh; position:relative; }
    .search-wrap { position:relative; padding:10px 12px; background:#FFFFFF; border-bottom:1px solid #E2E8F0; box-shadow:0 1px 2px rgba(15,23,42,0.03); z-index:9000; }
    .search-input { width:100%; box-sizing:border-box; padding:12px 82px 12px 14px; border:1px solid #E2E8F0; border-radius:12px; font-size:14px; outline:none; background:#F8FAFC; color:#0F172A; }
    .search-input:focus { border-color:#1A365D; background:#FFFFFF; }
    .clear-btn { position:absolute; top:20px; right:56px; width:26px; height:26px; border-radius:13px; background:#E2E8F0; border:none; display:none; align-items:center; justify-content:center; cursor:pointer; padding:0; }
    .clear-btn.show { display:flex; }
    .clear-btn:active { background:#CBD5E1; }
    .clear-btn svg { width:12px; height:12px; }
    .locate-btn { position:absolute; top:16px; right:20px; width:34px; height:34px; border-radius:17px; background:#EFF6FF; border:1px solid #BFDBFE; display:flex; align-items:center; justify-content:center; cursor:pointer; }
    .locate-btn svg { width:16px; height:16px; }
    .locate-btn.busy { opacity:0.6; }
    .results { position:absolute; left:12px; right:12px; top:60px; background:#FFFFFF; border:1px solid #E2E8F0; border-radius:12px; max-height:260px; overflow-y:auto; z-index:9999; box-shadow:0 12px 32px rgba(15,23,42,0.18); display:none; }
    .results.open { display:block; }
    .result-row { padding:12px; border-bottom:1px solid #F1F5F9; cursor:pointer; font-size:13px; color:#0F172A; }
    .result-row:last-child { border-bottom:none; }
    .result-row:active, .result-row:hover { background:#F0F9FF; }
    .result-row .sub { font-size:11px; color:#64748B; margin-top:3px; }
    #map { flex:1; position:relative; z-index:1; background:#F5F1E9; }
    .leaflet-top, .leaflet-bottom { z-index:800 !important; }
    /* Compact zoom control on the left */
    .leaflet-control-zoom { border:none !important; margin:12px 0 0 12px !important; box-shadow:0 4px 12px rgba(15,23,42,0.25); border-radius:10px; overflow:hidden; }
    .leaflet-control-zoom a { background:#FFFFFF; color:#0F172A; width:36px; height:36px; line-height:36px; font-size:18px; font-weight:800; border:none !important; }
    /* Recenter button on the right */
    .recenter { position:absolute; right:12px; bottom:16px; width:52px; height:52px; border-radius:26px; background:#FFFFFF; box-shadow:0 6px 18px rgba(15,23,42,0.28); display:flex; align-items:center; justify-content:center; cursor:pointer; z-index:900; }
    .recenter svg { width:22px; height:22px; }
    .recenter.busy { opacity:0.6; }
    /* Style the Leaflet attribution to be tiny in the corner */
    .leaflet-control-attribution { background:rgba(255,255,255,0.72) !important; font-size:9px !important; padding:1px 5px !important; }
    /* Google-Maps-style live "me" dot (blue with soft white halo) */
    .me-dot { width:16px; height:16px; border-radius:8px; background:#3B82F6; border:3px solid #FFFFFF; box-shadow:0 0 0 4px rgba(59,130,246,0.25); }
    /* Selected pin */
    .pick-pin svg { width:36px; height:44px; filter:drop-shadow(0 3px 4px rgba(15,23,42,0.35)); }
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
    .leaflet-container { background:#E2E8F0; }
  </style>
</head>
<body>
  <div id="app">
    <div class="search-wrap">
      <input id="search" class="search-input" type="text" placeholder="Search address or place…" autocomplete="off" value="${seedAddr.replace(/"/g, "&quot;")}"/>
      <button id="clear" class="clear-btn" type="button" title="Clear">
        <svg viewBox="0 0 24 24" fill="none" stroke="#334155" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="6" y1="18" x2="18" y2="6"/></svg>
      </button>
      <div class="locate-btn" id="locate" title="Use current location">
        <svg viewBox="0 0 24 24" fill="none" stroke="#1A365D" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>
      </div>
      <div id="results" class="results"></div>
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
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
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
    const map = L.map('map', { zoomControl: true, attributionControl: true }).setView([startLat, startLng], 15);
    // ---- Google-Maps-style light basemap ------------------------------
    // Uses **Carto Voyager** raster tiles which closely mimic Google's
    // default light street map (cream landmass, blue water, green
    // highways, muted road hierarchy) — completely free and no API key.
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      maxZoom: 19,
      subdomains: 'abcd',
      attribution: 'Map &copy; CARTO &nbsp;|&nbsp; &copy; OpenStreetMap contributors',
    }).addTo(map);

    // Live "me" dot (Google-Maps-style blue puck with halo)
    let meMarker = null;
    function updateMeMarker(lat, lng) {
      const icon = L.divIcon({ className: 'me-dot-wrap', html: '<div class="me-dot"></div>', iconSize: [22, 22], iconAnchor: [11, 11] });
      if (!meMarker) meMarker = L.marker([lat, lng], { icon, interactive: false, keyboard: false }).addTo(map);
      else meMarker.setLatLng([lat, lng]);
    }

    // Selected pin uses a custom teardrop SVG so it stands out on satellite
    const pinIcon = L.divIcon({
      className: 'pick-pin',
      html: '<svg viewBox="0 0 32 40"><path d="M16 0C7.16 0 0 7.16 0 16c0 11.2 16 24 16 24s16-12.8 16-24C32 7.16 24.84 0 16 0z" fill="#EF4444"/><circle cx="16" cy="16" r="6" fill="#FFFFFF"/></svg>',
      iconSize: [36, 44],
      iconAnchor: [18, 42],
    });

    let marker = null;
    let currentPick = null;
    const $ = (id) => document.getElementById(id);

    function toast(msg) {
      const t = $('toast');
      t.textContent = msg;
      t.classList.add('show');
      setTimeout(() => t.classList.remove('show'), 1800);
    }

    function fmtCoord(v) { return Number(v).toFixed(5); }

    function setPick(lat, lng, addressHint) {
      const p = { lat: Number(lat), lng: Number(lng) };
      if (!marker) {
        marker = L.marker(p, { draggable: true, icon: pinIcon }).addTo(map);
        marker.on('dragend', () => {
          const ll = marker.getLatLng();
          setPick(ll.lat, ll.lng, null);
        });
      } else {
        marker.setLatLng(p);
      }
      map.setView(p, Math.max(map.getZoom(), 16));
      currentPick = { lat: p.lat, lng: p.lng, address: addressHint || currentPick?.address || '' };
      $('pickedCoords').textContent = fmtCoord(p.lat) + ', ' + fmtCoord(p.lng);
      $('saveBtn').disabled = false;
      if (addressHint) {
        $('pickedText').textContent = addressHint;
      } else {
        // Reverse-geocode to fill a friendlier label. Fire-and-forget.
        reverseGeocode(p.lat, p.lng);
      }
    }

    async function reverseGeocode(lat, lng) {
      try {
        $('pickedText').textContent = 'Looking up address…';
        const url = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=' + lat + '&lon=' + lng;
        const r = await fetch(url, { headers: { 'Accept-Language': 'en' } });
        const j = await r.json();
        const name = j.display_name || (fmtCoord(lat) + ', ' + fmtCoord(lng));
        $('pickedText').textContent = name;
        if (currentPick) currentPick.address = name;
      } catch (e) {
        $('pickedText').textContent = fmtCoord(lat) + ', ' + fmtCoord(lng);
      }
    }

    let searchTimer = null;
    function scheduleSearch(q) {
      clearTimeout(searchTimer);
      const s = q.trim();
      if (s.length < 2) { $('results').classList.remove('open'); return; }
      searchTimer = setTimeout(() => runSearch(s), 300);
    }
    async function runSearch(q) {
      try {
        $('results').innerHTML = '<div class="result-row"><div class="sub">Searching…</div></div>';
        $('results').classList.add('open');
        const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&addressdetails=1&q=' + encodeURIComponent(q);
        const r = await fetch(url, { headers: { 'Accept-Language': 'en' } });
        if (!r.ok) throw new Error('http ' + r.status);
        const list = await r.json();
        renderResults(list);
      } catch (e) {
        $('results').innerHTML = '<div class="result-row"><div class="sub">Search failed. Check internet and try again.</div></div>';
        $('results').classList.add('open');
      }
    }
    function renderResults(list) {
      const el = $('results');
      if (!list || list.length === 0) {
        el.innerHTML = '<div class="result-row"><div class="sub">No matches</div></div>';
        el.classList.add('open');
        return;
      }
      el.innerHTML = list.map((it, idx) => {
        const parts = (it.display_name || '').split(',');
        const label = parts.slice(0, 2).join(',').trim();
        const sub = parts.slice(2).join(',').trim();
        return '<div class="result-row" data-i="' + idx + '"><div>' + label + '</div>' + (sub ? '<div class="sub">' + sub + '</div>' : '') + '</div>';
      }).join('');
      Array.from(el.querySelectorAll('.result-row')).forEach((row) => {
        // Use mousedown/touchstart so the click fires before the input's
        // blur handler collapses the dropdown.
        const fire = (ev) => {
          ev.preventDefault();
          const i = Number(row.getAttribute('data-i'));
          const chosen = list[i];
          if (!chosen) return;
          const lat = Number(chosen.lat);
          const lng = Number(chosen.lon);
          setPick(lat, lng, chosen.display_name);
          $('results').classList.remove('open');
          $('search').value = chosen.display_name;
          $('clear').classList.add('show');
          $('search').blur();
        };
        row.addEventListener('mousedown', fire);
        row.addEventListener('touchstart', fire);
      });
      el.classList.add('open');
    }

    $('search').addEventListener('input', (e) => {
      scheduleSearch(e.target.value);
      $('clear').classList.toggle('show', !!(e.target.value && e.target.value.length > 0));
    });
    $('search').addEventListener('focus', (e) => {
      // Re-open if we already have suggestions and user re-focuses.
      const val = e.target.value.trim();
      if (val.length >= 2 && $('results').innerHTML.trim()) $('results').classList.add('open');
    });
    // Close on blur with a delay so touchstart on a row has time to fire.
    $('search').addEventListener('blur', () => setTimeout(() => $('results').classList.remove('open'), 220));
    // Clear (✕) inside the input — wipes the query, hides suggestions,
    // hides itself, and refocuses so the user can type immediately.
    $('clear').addEventListener('click', (ev) => {
      ev.preventDefault();
      const inp = $('search');
      inp.value = '';
      $('clear').classList.remove('show');
      $('results').classList.remove('open');
      inp.focus();
    });
    // Reflect initial value in the clear button visibility.
    if ($('search').value && $('search').value.length > 0) $('clear').classList.add('show');

    $('locate').addEventListener('click', () => {
      const btn = $('locate');
      btn.classList.add('busy');
      if (!navigator.geolocation) { toast('GPS not available'); btn.classList.remove('busy'); return; }
      navigator.geolocation.getCurrentPosition((p) => {
        btn.classList.remove('busy');
        updateMeMarker(p.coords.latitude, p.coords.longitude);
        setPick(p.coords.latitude, p.coords.longitude, null);
      }, () => { btn.classList.remove('busy'); toast('Location permission denied'); }, { enableHighAccuracy: false, timeout: 10000 });
    });

    // Right-side recenter button — pans to the last known "me" location,
    // or requests a fresh fix if we don't have one yet. Distinct from
    // "Locate" which also drops the selection pin at your feet.
    function recenter() {
      const btn = $('recenter');
      btn.classList.add('busy');
      if (meMarker) {
        map.setView(meMarker.getLatLng(), 17, { animate: true });
        btn.classList.remove('busy');
        return;
      }
      if (!navigator.geolocation) { toast('GPS not available'); btn.classList.remove('busy'); return; }
      navigator.geolocation.getCurrentPosition((p) => {
        updateMeMarker(p.coords.latitude, p.coords.longitude);
        map.setView([p.coords.latitude, p.coords.longitude], 17, { animate: true });
        btn.classList.remove('busy');
      }, () => { btn.classList.remove('busy'); toast('Turn on Location to recenter'); }, { enableHighAccuracy: false, timeout: 10000 });
    }
    $('recenter').addEventListener('click', recenter);

    map.on('click', (e) => setPick(e.latlng.lat, e.latlng.lng, null));

    // Silently paint the blue "me" dot at startup so the map looks alive.
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition((p) => {
        updateMeMarker(p.coords.latitude, p.coords.longitude);
      }, () => {}, { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 });
    }

    $('saveBtn').addEventListener('click', () => {
      if (!currentPick) return;
      sendToHost(JSON.stringify({ type: 'save', payload: currentPick }));
    });

    // If we opened with an existing selection, pre-drop the marker.
    ${initial ? `setPick(${initial.lat}, ${initial.lng}, ${JSON.stringify(initial.address || "")});` : ""}

    // Signal ready so the outer RN can hide its loading spinner.
    setTimeout(() => sendToHost(JSON.stringify({ type: 'ready' })), 200);
  </script>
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
              Search, drop a pin or use current location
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
