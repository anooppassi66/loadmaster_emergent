import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  Animated,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, monoFont, radius, spacing } from "./theme";

export type ToastKind = "success" | "error" | "info";

/**
 * Optional action attached to a toast — used by the "Undo" affordance
 * after destructive operations like clearing a day of transactions.
 * The label is rendered as a right-aligned pill; pressing it fires the
 * callback and dismisses the toast immediately.
 */
export type ToastAction = {
  label: string;
  onPress: () => void;
};

type ToastMessage = {
  id: string;
  message: string;
  kind: ToastKind;
  action?: ToastAction;
  durationMs: number;
};

type ShowOpts = {
  action?: ToastAction;
  durationMs?: number;
};

type ToastCtx = {
  show: (message: string, kind?: ToastKind, opts?: ShowOpts) => void;
  success: (message: string) => void;
  error: (message: string) => void;
};

const Ctx = createContext<ToastCtx>({
  show: () => {},
  success: () => {},
  error: () => {},
});

export function useToast() {
  return useContext(Ctx);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastMessage[]>([]);

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((i) => i.id !== id));
  }, []);

  const show = useCallback(
    (message: string, kind: ToastKind = "info", opts?: ShowOpts) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      // Actionable toasts (Undo) get a longer default so users have time
      // to notice and tap; regular toasts stay snappy at 2.6s.
      const durationMs =
        opts?.durationMs ?? (opts?.action ? 5000 : 2600);
      setItems((prev) => [
        ...prev,
        { id, message, kind, action: opts?.action, durationMs },
      ]);
    },
    [],
  );

  const ctx: ToastCtx = {
    show,
    success: (m) => show(m, "success"),
    error: (m) => show(m, "error"),
  };

  return (
    <Ctx.Provider value={ctx}>
      {children}
      <ToastHost items={items} onDismiss={dismiss} />
    </Ctx.Provider>
  );
}

function ToastHost({
  items,
  onDismiss,
}: {
  items: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const visible = items.length > 0;
  const layer = (
    <View
      pointerEvents="box-none"
      style={[styles.host, { paddingTop: insets.top + spacing.md }]}
    >
      {items.map((it) => (
        <ToastCard key={it.id} item={it} onDismiss={onDismiss} />
      ))}
    </View>
  );
  // Web: RN-web Modal portals stack by mount order, and the bottom
  // sheets force `zIndex: 999` on their fixed backdrops — which beats
  // a default-stacked Modal portal and clips the toast. So on web we
  // skip the Modal entirely and render a plain fixed layer with a much
  // higher z-index in the root stacking context. Guaranteed on top.
  if (Platform.OS === "web") {
    if (!visible) return null;
    return (
      <View pointerEvents="box-none" style={styles.hostWeb}>
        {layer}
      </View>
    );
  }
  // Native: a transparent Modal mounted AFTER every other Modal is
  // drawn on top — including the Give Advance / Settle Paid popups.
  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      hardwareAccelerated
      presentationStyle="overFullScreen"
      onRequestClose={() => {}}
    >
      {layer}
    </Modal>
  );
}

function ToastCard({
  item,
  onDismiss,
}: {
  item: ToastMessage;
  onDismiss: (id: string) => void;
}) {
  const [opacity] = useState(() => new Animated.Value(0));
  const [translate] = useState(() => new Animated.Value(-16));
  const dismissRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }),
      Animated.timing(translate, {
        toValue: 0,
        duration: 220,
        useNativeDriver: true,
      }),
    ]).start();
    dismissRef.current = setTimeout(() => {
      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.timing(translate, {
          toValue: -12,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start(() => onDismiss(item.id));
    }, Math.max(1000, item.durationMs - 200));
    return () => {
      if (dismissRef.current) clearTimeout(dismissRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const palette = getPalette(item.kind);
  const icon =
    item.kind === "success" ? "✓" : item.kind === "error" ? "✕" : "!";
  return (
    <Animated.View
      testID={`toast-${item.kind}`}
      // Actionable toasts need pointer events so the Undo button is
      // tappable; passive toasts stay non-interactive so they can't
      // accidentally swallow taps meant for underlying content.
      pointerEvents={item.action ? "box-none" : "none"}
      style={[
        styles.card,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          opacity,
          transform: [{ translateY: translate }],
        },
      ]}
    >
      <View style={[styles.iconBox, { backgroundColor: palette.iconBg }]}>
        <Text style={[styles.iconText, { color: palette.iconFg }]}>{icon}</Text>
      </View>
      <Text
        style={[styles.message, { color: palette.text }]}
        numberOfLines={2}
      >
        {item.message}
      </Text>
      {item.action ? (
        <Pressable
          testID="toast-action"
          onPress={() => {
            if (dismissRef.current) clearTimeout(dismissRef.current);
            item.action?.onPress();
            onDismiss(item.id);
          }}
          style={({ pressed }) => [
            styles.actionBtn,
            { borderColor: palette.iconBg },
            pressed && { opacity: 0.7 },
          ]}
          hitSlop={6}
        >
          <Text style={[styles.actionTxt, { color: palette.iconBg }]}>
            {item.action.label}
          </Text>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

function getPalette(kind: ToastKind) {
  if (kind === "success")
    return {
      bg: "#F0FDF4",
      border: "#86EFAC",
      iconBg: colors.success,
      iconFg: "#FFFFFF",
      text: "#166534",
    };
  if (kind === "error")
    return {
      bg: colors.errorBg,
      border: "#FCA5A5",
      iconBg: colors.error,
      iconFg: "#FFFFFF",
      text: "#991B1B",
    };
  return {
    bg: colors.brandTertiary,
    border: colors.brandSecondary,
    iconBg: colors.brand,
    iconFg: "#FFFFFF",
    text: colors.brand,
  };
}

const styles = StyleSheet.create({
  host: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    alignItems: "center",
    zIndex: 9999,
  },
  // Web-only outer layer: fixed to the viewport with a z-index far above
  // the bottom sheets' fixed backdrops (zIndex 999).
  hostWeb: {
    position: "fixed" as any,
    top: 0,
    left: 0,
    right: 0,
    zIndex: 99999,
  },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minWidth: 260,
    maxWidth: "90%",
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderWidth: 1,
    borderRadius: radius.md,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 6,
  },
  iconBox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  iconText: { fontFamily: monoFont, fontSize: 14, fontWeight: "800" },
  message: {
    flex: 1,
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  actionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    backgroundColor: "#FFFFFF",
  },
  actionTxt: {
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
});
