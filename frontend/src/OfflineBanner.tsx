import React, { useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import NetInfo from "@react-native-community/netinfo";
import { useSafeAreaInsets } from "./safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors } from "./theme";
import { fullResync } from "./sync";
import { getCurrentUser } from "./store";
import { getSessionToken } from "./sessionToken";
import { tryRestoreSession } from "./sessionRestore";

/**
 * OfflineBanner — a small professional strip pinned to the very top of
 * the app (above every screen, mounted once in the root layout).
 *
 * Behaviour (client spec, Oct 2026 — English-only):
 *  - Connectivity drops  → red pill "No Internet Connection" (stays up
 *    while offline).
 *  - Connectivity returns → green pill "Back Online" for ~2.5s, then it
 *    disappears automatically; a full resync is kicked off so the app
 *    reconciles with the backend.
 *  - No polling — connectivity events only. `isConnected === false` is
 *    the only offline state; `null` (unknown) never shows the banner.
 *
 * Web note: when `navigator.connection` exists, NetInfo's web shim only
 * subscribes to its `change` event, which some browsers never fire on
 * connectivity loss — so on web we ALSO listen to the window
 * online/offline events directly and let either source drive the banner.
 */
export function OfflineBanner() {
  const insets = useSafeAreaInsets();
  // "offline" (persistent red) | "reconnected" (brief green) | null
  const [status, setStatus] = useState<"offline" | "reconnected" | null>(
    null,
  );
  const wasOffline = useRef(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const apply = (isOffline: boolean) => {
      if (hideTimer.current) {
        clearTimeout(hideTimer.current);
        hideTimer.current = null;
      }
      if (isOffline) {
        setStatus("offline");
      } else if (wasOffline.current) {
        // Back online — offline sign-in? get a server session first
        // (silent, no PIN), then pull the latest data and flush writes.
        (async () => {
          try {
            if (!(await getSessionToken())) {
              const u = await getCurrentUser();
              if (u) await tryRestoreSession(u.id);
            }
          } catch {
            /* noop */
          }
          await fullResync();
        })().catch(() => {
          /* best-effort; the regular sync poll will retry */
        });
        setStatus("reconnected");
        hideTimer.current = setTimeout(() => setStatus(null), 2500);
      } else {
        setStatus(null);
      }
      wasOffline.current = isOffline;
    };
    const unsub = NetInfo.addEventListener((state) => {
      if (state.isConnected === null) return; // unknown — keep as-is
      apply(state.isConnected === false);
    });
    if (Platform.OS === "web" && typeof window !== "undefined") {
      const onOff = () => apply(true);
      const onOn = () => apply(false);
      window.addEventListener("offline", onOff);
      window.addEventListener("online", onOn);
      return () => {
        unsub();
        window.removeEventListener("offline", onOff);
        window.removeEventListener("online", onOn);
        if (hideTimer.current) clearTimeout(hideTimer.current);
      };
    }
    return () => {
      unsub();
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, []);

  if (!status) return null;
  const offline = status === "offline";
  return (
    <View
      pointerEvents="none"
      style={[styles.banner, { paddingTop: insets.top + 6 }]}
      testID="offline-banner"
    >
      <View
        style={[
          styles.pill,
          { backgroundColor: offline ? colors.error : colors.success },
        ]}
      >
        <Ionicons
          name={offline ? "cloud-offline-outline" : "wifi"}
          size={14}
          color="#FFFFFF"
        />
        <Text style={styles.text}>
          {offline ? "No Internet Connection" : "Back Online"}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 9999,
    alignItems: "center",
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 10,
  },
  text: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
});
