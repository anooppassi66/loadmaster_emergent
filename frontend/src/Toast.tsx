import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Animated, Modal, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, monoFont, radius, spacing } from "./theme";

export type ToastKind = "success" | "error" | "info";

type ToastMessage = {
  id: string;
  message: string;
  kind: ToastKind;
};

type ToastCtx = {
  show: (message: string, kind?: ToastKind) => void;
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

  const show = useCallback((message: string, kind: ToastKind = "info") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setItems((prev) => [...prev, { id, message, kind }]);
    setTimeout(() => {
      setItems((prev) => prev.filter((i) => i.id !== id));
    }, 2600);
  }, []);

  const ctx: ToastCtx = {
    show,
    success: (m) => show(m, "success"),
    error: (m) => show(m, "error"),
  };

  return (
    <Ctx.Provider value={ctx}>
      {children}
      <ToastHost items={items} />
    </Ctx.Provider>
  );
}

function ToastHost({ items }: { items: ToastMessage[] }) {
  const insets = useSafeAreaInsets();
  const visible = items.length > 0;
  // Wrapping the toast layer in its own transparent Modal guarantees it
  // sits above every other Modal in the tree — including the Give
  // Advance / Settle Paid popups. On both iOS and Android a Modal
  // mounted AFTER another Modal is drawn on top, and this one mounts
  // dynamically whenever a toast fires so the ordering is always right.
  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      hardwareAccelerated
      // `overFullScreen` on iOS guarantees the toast layer sits over
      // every underlying view including the Give Advance / Settle Paid
      // popup without dimming or dismissing them.
      presentationStyle="overFullScreen"
      // The modal only shows the toast layer — everything under it
      // stays fully interactive.
      onRequestClose={() => {}}
    >
      <View
        pointerEvents="box-none"
        style={[
          styles.host,
          { paddingTop: insets.top + spacing.md },
        ]}
      >
        {items.map((it) => (
          <ToastCard key={it.id} item={it} />
        ))}
      </View>
    </Modal>
  );
}

function ToastCard({ item }: { item: ToastMessage }) {
  const [opacity] = useState(() => new Animated.Value(0));
  const [translate] = useState(() => new Animated.Value(-16));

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
    const t = setTimeout(() => {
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
      ]).start();
    }, 2200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const palette = getPalette(item.kind);
  const icon = item.kind === "success" ? "✓" : item.kind === "error" ? "✕" : "!";
  return (
    <Animated.View
      testID={`toast-${item.kind}`}
      pointerEvents="none"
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
      <Text style={[styles.message, { color: palette.text }]} numberOfLines={2}>
        {item.message}
      </Text>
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
});
