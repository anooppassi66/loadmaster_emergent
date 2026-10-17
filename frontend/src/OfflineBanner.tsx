import React, { useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import NetInfo from "@react-native-community/netinfo";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors } from "./theme";
import { fullResync } from "./sync";

/**
 * OfflineBanner — a small professional strip pinned to the very top of
 * the app (above every screen, mounted once in the root layout).
 *
 * Behaviour (client spec, Oct 2026):
 *  - The instant connectivity drops, the banner appears.
 *  - The instant connectivity returns, it disappears AND a full resync
 *    is kicked off so the app reconciles with the backend.
 *  - No timers, no polling here — connectivity events only.
 *
 * `isConnected === false` is the only state treated as offline; `null`
 * (unknown / still determining) keeps the banner hidden so it never
 * flashes wrongly at app start.
 *
 * Web note: when `navigator.connection` exists, NetInfo's web shim only
 * subscribes to its `change` event, which some browsers never fire on
 * connectivity loss — so on web we ALSO listen to the window
 * online/offline events directly and let either source drive the banner.
 */
export function OfflineBanner() {
  const insets = useSafeAreaInsets();
  const [offline, setOffline] = useState(false);
  const wasOffline = useRef(false);

  useEffect(() => {
    const apply = (isOffline: boolean) => {
      setOffline(isOffline);
      if (wasOffline.current && !isOffline) {
        // Back online — pull the latest data and flush any queued writes.
        fullResync().catch(() => {
          /* best-effort; the regular sync poll will retry */
        });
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
      };
    }
    return unsub;
  }, []);

  if (!offline) return null;
  return (
    <View
      pointerEvents="none"
      style={[styles.banner, { paddingTop: insets.top + 6 }]}
      testID="offline-banner"
    >
      <View style={styles.pill}>
        <Ionicons name="cloud-offline-outline" size={14} color="#FFFFFF" />
        <Text style={styles.text}>ఇంటర్నెట్ కనెక్షన్ లేదు</Text>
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
    backgroundColor: colors.error,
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
