import { startLoading } from "./globalLoading";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Modal } from "./AppModal";
import { PortalNode } from "./OverlayPortal";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";

/**
 * LoadMaster common action popup (client request, Jun 2026).
 * One centered white card — soft shadow, rounded corners — used for every
 * Loading / Success / Error / Confirm (Edit, Delete) / Info message in the
 * app so all actions look and behave the same on Expo Go, APK and web.
 *
 *  - <ActionPopup />   declarative, for screen-owned state (e.g. Save flow)
 *  - <ConfirmPopup />  drop-in for the old confirm ActionSheets
 *  - appAlert()        drop-in for Alert.alert (rendered by <ActionPopupHost/>)
 */

export type PopupVariant =
  | "loading"
  | "success"
  | "error"
  | "danger"
  | "confirm"
  | "info";

export type PopupButton = {
  label: string;
  onPress?: () => void | Promise<void>;
  tone?: "primary" | "danger" | "cancel";
  testID?: string;
};

const ICONS: Record<Exclude<PopupVariant, "loading">, { name: string; color: string; bg: string }> = {
  success: { name: "checkmark-circle", color: colors.success, bg: colors.successBg },
  error: { name: "alert-circle", color: colors.error, bg: colors.errorBg },
  danger: { name: "trash", color: colors.error, bg: colors.errorBg },
  confirm: { name: "help-circle", color: colors.brandPrimary, bg: colors.brandTertiary },
  info: { name: "information-circle", color: colors.brandPrimary, bg: colors.brandTertiary },
};

export function ActionPopup({
  visible,
  variant,
  title,
  message,
  children,
  buttons = [],
  onRequestClose,
  testID,
}: {
  visible: boolean;
  variant: PopupVariant;
  title: string;
  message?: string;
  children?: React.ReactNode;
  buttons?: PopupButton[];
  /** Back button / backdrop. Omit to make the popup non-dismissible. */
  onRequestClose?: () => void;
  testID?: string;
}) {
  const icon = variant === "loading" ? null : ICONS[variant];
  const main = buttons.filter((b) => b.tone !== "cancel");
  const cancels = buttons.filter((b) => b.tone === "cancel");
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => {
        if (variant !== "loading") onRequestClose?.();
      }}
    >
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={variant !== "loading" ? onRequestClose : undefined}
          testID="popup-backdrop"
        />
        <View style={styles.card} testID={testID}>
          {variant === "loading" ? (
            <ActivityIndicator
              testID="popup-spinner"
              size="large"
              color={colors.brandPrimary}
              style={{ marginVertical: spacing.md }}
            />
          ) : (
            <View style={[styles.iconWrap, { backgroundColor: icon!.bg }]}>
              <Ionicons name={icon!.name as any} size={40} color={icon!.color} />
            </View>
          )}
          <Text style={styles.title}>{title}</Text>
          {message ? <Text style={styles.message}>{message}</Text> : null}
          {children}
          {buttons.length > 0 ? (
            <View style={styles.btnCol}>
              <View style={styles.btnRow}>
                {cancels.length > 0 && main.length === 1 ? (
                  <PopupBtn b={cancels[0]} />
                ) : null}
                {main.length === 1 ? <PopupBtn b={main[0]} /> : null}
              </View>
              {main.length > 1
                ? main.map((b) => <PopupBtn key={b.label} b={b} block />)
                : null}
              {main.length !== 1
                ? cancels.map((b) => <PopupBtn key={b.label} b={b} block />)
                : null}
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

function PopupBtn({ b, block }: { b: PopupButton; block?: boolean }) {
  const tone = b.tone || "primary";
  return (
    <Pressable
      testID={b.testID}
      onPress={() => void b.onPress?.()}
      style={({ pressed }) => [
        styles.btn,
        block ? styles.btnBlock : styles.btnFlex,
        tone === "primary" && { backgroundColor: colors.brandPrimary },
        tone === "danger" && { backgroundColor: colors.error },
        tone === "cancel" && styles.btnCancel,
        pressed && { opacity: 0.85 },
      ]}
    >
      <Text
        style={[styles.btnText, tone === "cancel" && { color: colors.onSurfaceSecondary }]}
        numberOfLines={1}
      >
        {b.label}
      </Text>
    </Pressable>
  );
}

/* ---------------- ConfirmPopup (replaces confirm ActionSheets) ------------- */

export type ConfirmAction = {
  key: string;
  label: string;
  tone?: "default" | "danger" | "success" | "brand";
  icon?: string;
  onPress: () => void | Promise<void>;
  testID?: string;
  /** Close the popup at once and run in the background — no loader
   *  (local, undo-able actions such as Delete). */
  instant?: boolean;
};

export function ConfirmPopup({
  visible,
  onClose,
  title,
  subtitle,
  actions,
  testID,
  cancelLabel = "Cancel",
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  actions: ConfirmAction[];
  testID?: string;
  cancelLabel?: string;
}) {
  const [phase, setPhase] = useState<"ask" | "busy" | "error">("ask");
  const [err, setErr] = useState("");
  useEffect(() => {
    if (visible) setPhase("ask");
  }, [visible]);

  const run = async (a: ConfirmAction) => {
    if (a.instant) {
      onClose();
      Promise.resolve(a.onPress()).catch((e) => console.log("[popup] action failed", e));
      return;
    }
    setPhase("busy");
    const stop = startLoading("Please wait...");
    try {
      await a.onPress();
      onClose();
    } catch (e: any) {
      setErr(e?.message || "Something went wrong. Please try again.");
      setPhase("error");
    } finally {
      stop();
    }
  };

  const danger = actions.some((a) => a.tone === "danger");
  if (phase === "busy") {
    // Global Loading Popup (see run) is shown instead.
    return null;
  }
  if (phase === "error") {
    return (
      <ActionPopup
        visible={visible}
        variant="error"
        title="Action failed"
        message={err}
        onRequestClose={onClose}
        testID={testID}
        buttons={[{ label: "OK", onPress: onClose, testID: "popup-ok" }]}
      />
    );
  }
  return (
    <ActionPopup
      visible={visible}
      variant={danger ? "danger" : "confirm"}
      title={title || "Are you sure?"}
      message={subtitle}
      onRequestClose={onClose}
      testID={testID}
      buttons={[
        { label: cancelLabel, tone: "cancel", onPress: onClose, testID: "popup-cancel" },
        ...actions.map((a) => ({
          label: a.label,
          tone: (a.tone === "danger" ? "danger" : "primary") as PopupButton["tone"],
          testID: a.testID,
          onPress: () => run(a),
        })),
      ]}
    />
  );
}

/* ---------------- appAlert (drop-in for Alert.alert) ---------------------- */

export type AlertButton = {
  text: string;
  style?: "default" | "cancel" | "destructive";
  onPress?: () => void | Promise<void>;
  /** Close at once and run without the loader (see ConfirmAction.instant). */
  instant?: boolean;
};

type AlertState = {
  title: string;
  message?: string;
  buttons: AlertButton[];
  variant: PopupVariant;
  cancelable: boolean;
};

let _setAlert: ((s: AlertState | null) => void) | null = null;

export function appAlert(
  title: string,
  message?: string,
  buttons?: AlertButton[],
  opts?: { cancelable?: boolean; variant?: PopupVariant },
): void {
  const list = buttons && buttons.length ? buttons : [{ text: "OK" }];
  const variant =
    opts?.variant ??
    (list.some((b) => b.style === "destructive")
      ? "danger"
      : list.length > 1
        ? "confirm"
        : "info");
  _setAlert?.({ title, message, buttons: list, variant, cancelable: opts?.cancelable ?? true });
}

export function ActionPopupHost() {
  const [state, setState] = useState<AlertState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    _setAlert = (s) => {
      setBusy(false);
      setState(s);
    };
    return () => {
      _setAlert = null;
    };
  }, []);

  const cancelBtn = state?.buttons.find((b) => b.style === "cancel");
  const close = () => setState(null);

  const press = async (b: AlertButton) => {
    const current = state;
    if (b.instant) {
      setState((s) => (s === current ? null : s));
      Promise.resolve(b.onPress?.()).catch((e) => console.log("[popup] action failed", e));
      return;
    }
    setBusy(true);
    const stop = startLoading("Please wait...");
    try {
      await b.onPress?.();
    } finally {
      stop();
      // Only close if the callback didn't open a new popup.
      setState((s) => (s === current ? null : s));
      setBusy(false);
    }
  };

  // While a button's action runs the Global Loading Popup is shown.
  if (busy) return null;
  // Portal: rendered inside the top-most open Modal so the alert is never
  // hidden behind an active bottom sheet / popup.
  return (
    <PortalNode name="popup">
    <ActionPopup
      visible={!!state}
      variant={state?.variant || "info"}
      title={state?.title || ""}
      message={state?.message}
      testID="app-popup"
      onRequestClose={
        state?.cancelable
          ? () => {
              close();
              void cancelBtn?.onPress?.();
            }
          : undefined
      }
      buttons={(state?.buttons || []).map((b, i) => ({
        label: b.text,
        tone: b.style === "cancel" ? "cancel" : b.style === "destructive" ? "danger" : "primary",
        testID: `app-popup-btn-${i}`,
        onPress: () => press(b),
      }))}
    />
    </PortalNode>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
  },
  card: {
    width: "100%",
    maxWidth: 340,
    backgroundColor: colors.surface,
    borderRadius: radius.lg + 6,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
    alignItems: "center",
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOpacity: 0.18,
        shadowRadius: 18,
        shadowOffset: { width: 0, height: 8 },
      },
      android: { elevation: 10 },
      default: { boxShadow: "0px 8px 24px rgba(0,0,0,0.18)" } as any,
    }),
  },
  iconWrap: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.xs,
  },
  title: {
    fontSize: 19,
    fontWeight: "900",
    color: colors.onSurface,
    textAlign: "center",
    marginTop: spacing.sm,
  },
  message: {
    fontSize: 13.5,
    fontWeight: "600",
    color: colors.muted,
    textAlign: "center",
    marginTop: 6,
    lineHeight: 20,
  },
  btnCol: { width: "100%", marginTop: spacing.lg, gap: spacing.sm },
  btnRow: { flexDirection: "row", gap: spacing.sm },
  btn: {
    minHeight: 40,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.md,
  },
  btnFlex: { flex: 1 },
  btnBlock: { width: "100%" },
  btnCancel: { backgroundColor: colors.surfaceTertiary },
  btnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
});
