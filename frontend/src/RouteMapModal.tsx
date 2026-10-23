import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { GOOGLE_MAPS_KEY, WebFrame } from "./LocationPickerModal";
import { colors, radius, spacing } from "./theme";

export type RouteEnd = { lat: number; lng: number; label: string };

/**
 * Read-only driving-route preview: given the trip's Loading Point and Site
 * Location, shows the Google Maps driving route between them along with the
 * road distance and estimated travel time. Powered by the Google Directions
 * API inside the same WebView/iframe shell as the location picker.
 *
 * No saving happens here — it's purely a visual "Direction" preview, so the
 * only message the page sends is `ready` (to hide the spinner).
 */
export function RouteMapModal({
  visible,
  origin,
  destination,
  onClose,
}: {
  visible: boolean;
  origin: RouteEnd | null;
  destination: RouteEnd | null;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!visible) setReady(false);
  }, [visible]);

  const html = useMemo(() => {
    if (!visible || !origin || !destination) return "";
    return `<!doctype html>
<html>
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"/>
  <style>
    html,body { margin:0; padding:0; height:100%; width:100%; font-family:-apple-system,"Helvetica Neue",Roboto,Arial,sans-serif; background:#F1F5F9; }
    #app { display:flex; flex-direction:column; height:100vh; }
    #map { flex:1; background:#E2E8F0; }
    .card { background:#FFFFFF; border-top:1px solid #E2E8F0; padding:12px 14px; padding-bottom:calc(12px + env(safe-area-inset-bottom, 0px)); }
    .route-cols { display:flex; align-items:center; gap:8px; margin-bottom:8px; }
    .route-point { flex:1; min-width:0; display:flex; align-items:center; gap:6px; font-size:13px; font-weight:700; color:#0F172A; }
    .route-point span:last-child { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .dot { width:10px; height:10px; border-radius:5px; flex-shrink:0; }
    .dot.origin { background:#2563EB; }
    .dot.dest { background:#EF4444; }
    .route-arrow { color:#94A3B8; font-weight:800; }
    .stats { display:flex; align-items:center; gap:8px; }
    .stat-chip { background:#EFF6FF; color:#1D4ED8; font-weight:900; font-size:13px; padding:6px 12px; border-radius:999px; font-family:ui-monospace,Menlo,Consolas,monospace; }
    .stat-chip.time { background:#ECFDF5; color:#047857; }
    .stats-error { font-size:12px; color:#B91C1C; font-weight:600; }
    .stat-loading { font-size:12px; color:#64748B; }
  </style>
</head>
<body>
  <div id="app">
    <div id="map"></div>
    <div class="card">
      <div class="route-cols">
        <div class="route-point"><span class="dot origin"></span><span>${origin.label.replace(/</g, "&lt;") || "Loading Point"}</span></div>
        <div class="route-arrow">→</div>
        <div class="route-point"><span class="dot dest"></span><span>${destination.label.replace(/</g, "&lt;") || "Site Location"}</span></div>
      </div>
      <div class="stats">
        <span id="statLoading" class="stat-loading">Fetching driving route…</span>
        <span id="dist" class="stat-chip" style="display:none"></span>
        <span id="dur" class="stat-chip time" style="display:none"></span>
        <span id="err" class="stats-error" style="display:none"></span>
      </div>
    </div>
  </div>
  <script>
    function sendToHost(msg) {
      try {
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(msg);
        } else if (window.parent && window.parent !== window) {
          window.parent.postMessage(msg, '*');
        }
      } catch (e) { /* ignore */ }
    }
    function initMap() {
      const org = { lat: ${origin.lat}, lng: ${origin.lng} };
      const dst = { lat: ${destination.lat}, lng: ${destination.lng} };
      const map = new google.maps.Map(document.getElementById('map'), {
        center: org,
        zoom: 12,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        gestureHandling: 'greedy',
      });
      const ds = new google.maps.DirectionsService();
      const dr = new google.maps.DirectionsRenderer({
        map: map,
        polylineOptions: { strokeColor: '#2563EB', strokeWeight: 5, strokeOpacity: 0.85 },
      });
      ds.route({ origin: org, destination: dst, travelMode: google.maps.TravelMode.DRIVING }, (res, status) => {
        document.getElementById('statLoading').style.display = 'none';
        if (status === 'OK' && res && res.routes && res.routes.length > 0) {
          dr.setDirections(res); // auto-fits the map to the route
          const leg = res.routes[0].legs[0];
          const dist = document.getElementById('dist');
          const dur = document.getElementById('dur');
          dist.textContent = leg.distance.text;
          dur.textContent = '~' + leg.duration.text;
          dist.style.display = '';
          dur.style.display = '';
        } else {
          const err = document.getElementById('err');
          err.textContent = 'Route unavailable (' + status + ') — enable Directions API + billing on the Google key.';
          err.style.display = '';
          // Still show both points so the user sees SOMETHING useful.
          new google.maps.Marker({ position: org, map: map, label: 'A' });
          new google.maps.Marker({ position: dst, map: map, label: 'B' });
          const bounds = new google.maps.LatLngBounds();
          bounds.extend(org); bounds.extend(dst);
          map.fitBounds(bounds, 60);
        }
        sendToHost(JSON.stringify({ type: 'ready' }));
      });
    }
    window.initMap = initMap;
    window.gm_authFailure = function () {
      document.getElementById('statLoading').style.display = 'none';
      const err = document.getElementById('err');
      err.textContent = 'Google Maps key error — check API key restrictions.';
      err.style.display = '';
      sendToHost(JSON.stringify({ type: 'ready' }));
    };
    setTimeout(() => {
      if (!window.google || !window.google.maps) {
        document.getElementById('statLoading').textContent = 'Map failed to load — check internet and the Google API key.';
        sendToHost(JSON.stringify({ type: 'ready' }));
      }
    }, 8000);
  </script>
  <script async defer src="https://maps.googleapis.com/maps/api/js?key=${GOOGLE_MAPS_KEY}&loading=async&callback=initMap"></script>
</body>
</html>`;
  }, [visible, origin, destination]);

  const onMessage = (raw: string) => {
    try {
      const data = JSON.parse(raw);
      if (data?.type === "ready") setReady(true);
    } catch {
      /* ignore malformed */
    }
  };

  return (
    <Modal
        statusBarTranslucent
        navigationBarTranslucent
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <Pressable
            onPress={onClose}
            style={styles.closeBtn}
            hitSlop={12}
            testID="route-map-close"
          >
            <Ionicons name="close" size={22} color={colors.onSurface} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Route Direction</Text>
            <Text style={styles.headerSub}>
              Driving route  distance & travel time
            </Text>
          </View>
          <Ionicons name="navigate" size={20} color={colors.brand} />
        </View>
        {origin && destination ? (
          <WebFrame html={html} onMessage={onMessage} />
        ) : null}
        {!ready ? (
          <View style={styles.loaderOverlay} pointerEvents="none">
            <ActivityIndicator color={colors.brand} size="large" />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: 0.3,
  },
  headerSub: { fontSize: 12, color: colors.muted, marginTop: 1 },
  loaderOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
});
