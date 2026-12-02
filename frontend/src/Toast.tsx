import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { AppText as Text } from "./AppText";
import { PortalNode } from "./OverlayPortal";
import { useSafeAreaInsets } from "./safeArea";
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
      // One app-wide rule: every normal toast (add / update / delete /
      // error) shows for 3s. Only toasts with an Undo button stay 5s so
      // the undo window matches the delayed delete (UNDO_MS).
      const durationMs =
        opts?.durationMs ?? (opts?.action ? 5000 : 3000);
      // Timer lives here (not in the card) so the toast keeps its
      // lifetime even when it moves to another overlay layer as
      // sheets/popups open or close.
      setTimeout(() => dismiss(id), durationMs);
      setItems((prev) =>
        // Same message already on screen → don't stack a duplicate.
        prev.some((p) => p.message === message && p.kind === kind && !opts?.action)
          ? prev
          : [...prev, { id, message, kind, action: opts?.action, durationMs }],
      );
    },
    [dismiss],
  );

  const ctx: ToastCtx = useMemo(
    () => ({
      show,
      success: (m) => show(m, "success"),
      error: (m) => show(m, "error"),
    }),
    [show],
  );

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
  // Rendered through the overlay portal: always inside the top-most open
  // Modal / popup, so it is never hidden behind an active sheet.
  return (
    <PortalNode name="toast">
      {items.length > 0 ? (
        <View
          pointerEvents="box-none"
          style={[styles.host, { paddingTop: insets.top + spacing.md }]}
        >
          {items.map((it) => (
            <ToastCard key={it.id} item={it} onDismiss={onDismiss} />
          ))}
        </View>
      ) : null}
    </PortalNode>
  );
}

const animatedToastIds = new Set<string>();

function ToastCard({
  item,
  onDismiss,
}: {
  item: ToastMessage;
  onDismiss: (id: string) => void;
}) {
  // Ids that already played their entry animation — a toast re-mounted
  // in a different overlay layer must not animate (or restart) again.
  const seen = animatedToastIds;
  const first = !seen.has(item.id);
  const [opacity] = useState(() => new Animated.Value(first ? 0 : 1));
  const [translate] = useState(() => new Animated.Value(first ? -16 : 0));

  useEffect(() => {
    if (!first) return;
    seen.add(item.id);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const palette = getPalette(item.kind);
  const icon =
    item.kind === "success" ? "✓" : item.kind === "error" ? "✕" : "i";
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
