import { useLoadingPopup } from "./globalLoading";
/**
 * SupplierPayFlow — the Pay Now flow for OUTGOING supplier/vendor
 * payments only. This is never a collection / "Receive Money" flow.
 *
 *   1. Scan    — device camera scans the supplier's UPI QR code
 *                (`upi://pay?pa=…&pn=…`). Camera permission is asked in
 *                context (the user just tapped Pay Now); blocked state
 *                offers "Open Settings". Web gets a paste fallback
 *                because browsers may lack a usable camera.
 *   2. Confirm — "Pay ₹<Total Cost> to <Payee Name>" with the UPI ID
 *                shown. The amount ALWAYS comes from the card's
 *                existing Total Cost — it is never editable here.
 *   3. Pay     — standard UPI intent with pa/pn + the exact amount:
 *                Android app → VIEW intent (system UPI app chooser),
 *                Android Chrome → upi:// handoff, iOS → Linking.
 *   4. Result  — Android app: RESULT_OK (-1) marks success, anything
 *                else (or a Status=FAILED response) is treated as
 *                cancelled/failed. Browsers / iOS can't report results,
 *                so the user confirms manually after returning.
 *                Success → purchasePaid* fields saved on the trip (when
 *                tripId is known) + "Payment Successful".
 *                Cancel/fail → the purchase is NOT marked paid.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Modal } from "./AppModal";
import { AppText as Text, AppTextInput as TextInput } from "./AppText";
import Ionicons from "@react-native-vector-icons/ionicons";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as IntentLauncher from "expo-intent-launcher";
import * as Clipboard from "expo-clipboard";
import { useSafeAreaInsets } from "./safeArea";
import { colors, monoFont, radius, spacing, input } from "./theme";
import { formatCurrency, updateTrip } from "./store";
import { useToast } from "./Toast";

export type SupplierPaymentInfo = {
  purchasePaidVia: "upi";
  purchasePaidAt: string;
  purchasePaidToName: string;
  purchasePaidToVpa: string;
  purchasePaidAmount: number;
};

type ScannedPayee = {
  vpa: string;
  name: string;
  rawParams?: Record<string, string>;
};

/**
 * WebQrScanner — the browser camera done properly. expo-camera's web
 * path uses a low-res getUserMedia with no focus control, which is why
 * the preview looked blurred and QRs never decoded. Here we request a
 * high-resolution stream with CONTINUOUS AUTOFOCUS (sharp QR pixels)
 * and decode with Chrome's native BarcodeDetector (fast, on-device,
 * reads every standard PhonePe / Google Pay / Paytm UPI QR). Any
 * failure → onError, and the paste fallback below takes over.
 */
function WebQrScanner({
  onScan,
  onError,
  torch,
  onTorchSupport,
}: {
  onScan: (data: string) => void;
  onError: () => void;
  /** Flashlight for dim quarry cabins — applied via track constraints
   *  where the browser/device supports it. */
  torch: boolean;
  /** Reports whether this camera can do torch at all; the toggle
   *  button stays hidden when it can't. */
  onTorchSupport: (supported: boolean) => void;
}) {
  const videoEl = useRef<HTMLVideoElement | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onTorchSupportRef = useRef(onTorchSupport);
  onTorchSupportRef.current = onTorchSupport;

  useEffect(() => {
    if (Platform.OS !== "web") return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    (async () => {
      try {
        const constraints: any = {
          audio: false,
          video: {
            facingMode: { ideal: "environment" },
            // High-res stream — default VGA is exactly what made the QR
            // look blurred and undecodable.
            width: { ideal: 1920 },
            height: { ideal: 1080 },
            // Continuous autofocus (honored by Chrome on Android).
            focusMode: "continuous",
          },
        };
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        if (stopped) throw new Error("unmounted");
        const v = videoEl.current;
        if (!v) throw new Error("no-video");
        v.srcObject = stream;
        v.muted = true;
        v.setAttribute("playsinline", "true");
        await v.play().catch(() => {});
        // Some devices only honor autofocus via applyConstraints after
        // the track is live — best effort, harmless when unsupported.
        const track = stream.getVideoTracks()[0];
        trackRef.current = track;
        try {
          await (track as any).applyConstraints({
            advanced: [{ focusMode: "continuous" } as any],
          });
        } catch {
          /* best effort */
        }
        // Torch capability — Chrome/Android exposes it on rear cameras.
        try {
          const caps = (track as any).getCapabilities?.();
          onTorchSupportRef.current(!!caps?.torch);
        } catch {
          /* no torch */
        }

        const Detector = (window as any).BarcodeDetector;
        if (!Detector) throw new Error("no-barcode-detector");
        const detector = new Detector({ formats: ["qr_code"] });

        const tick = async () => {
          if (stopped) return;
          try {
            if (v.readyState >= 2) {
              const codes = await detector.detect(v);
              if (codes && codes.length && codes[0].rawValue) {
                onScanRef.current(String(codes[0].rawValue));
                return; // parent advances to the confirm stage
              }
            }
          } catch {
            /* keep polling */
          }
          timer = setTimeout(tick, 200);
        };
        tick();
      } catch {
        if (!stopped) onErrorRef.current();
      }
    })();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      trackRef.current = null;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // Flip the flashlight once the track is live — no-op where the
  // capability check above already said torch is unsupported.
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    try {
      (track as any)
        .applyConstraints({ advanced: [{ torch } as any] })
        .catch(() => {});
    } catch {
      /* unsupported */
    }
  }, [torch]);

  // Plain DOM <video> — RN-web renders lowercase tags as real elements.
  return (
    <video
      ref={videoEl as any}
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: "100%",
        height: "100%",
        objectFit: "cover",
      }}
      muted
      playsInline
    />
  );
}

/** Round flashlight toggle overlaid on the scanner viewfinder. */
function TorchButton({
  torch,
  onToggle,
}: {
  torch: boolean;
  onToggle: () => void;
}) {
  return (
    <Pressable
      testID="pay-torch-toggle"
      onPress={onToggle}
      hitSlop={8}
      accessibilityLabel={torch ? "Turn flashlight off" : "Turn flashlight on"}
      style={({ pressed }) => [
        st.torchBtn,
        torch && st.torchBtnOn,
        pressed && { opacity: 0.8 },
      ]}
    >
      <Ionicons
        name={torch ? "flashlight" : "flashlight-outline"}
        size={18}
        color={torch ? "#0B1220" : "#FFFFFF"}
      />
    </Pressable>
  );
}

/** Parse a UPI QR payload like `upi://pay?pa=vendor@okhdfc&pn=Vendor` —
 *  a bare `vendor@bank` handle is also accepted (payee name unknown). */
function parseUpiQr(raw: string): ScannedPayee | null {
  try {
    const t = raw.trim();
    if (!t) return null;
    if (/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(t)) return { vpa: t, name: "" };
    const m = t.match(/^upi:\/\/pay\?(.+)$/i);
    if (!m) return null;
    const params = new URLSearchParams(m[1]);
    const vpa = (params.get("pa") || "").trim();
    if (!vpa) return null;
    const rawParams: Record<string, string> = {};
    params.forEach((val, key) => {
      rawParams[key] = val;
    });
    return { vpa, name: (params.get("pn") || "").trim(), rawParams };
  } catch {
    return null;
  }
}

export function SupplierPayFlow({
  visible,
  amount,
  tripId,
  onClose,
  onPaid,
}: {
  visible: boolean;
  /** The existing Total Cost (Quantity × Rate) — read-only here. */
  amount: number;
  /** When set, a successful payment is written onto the trip at once. */
  tripId?: string;
  onClose: () => void;
  /** Hosts without a trip id yet (Add Trip create form) merge this
   *  into their own save payload. */
  onPaid?: (info: SupplierPaymentInfo) => void;
}) {
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [stage, setStage] = useState<"scan" | "confirm" | "verify">("scan");
  const [payee, setPayee] = useState<ScannedPayee | null>(null);
  const [scanError, setScanError] = useState("");
  const [manual, setManual] = useState("");
  const [busy, setBusy] = useState(false);
  useLoadingPopup(busy, "Processing payment...");
  const [camError, setCamError] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const scannedRef = useRef(false);
  // Flashlight toggle for dim quarry cabins. Native always offers it;
  // on web the button appears only if the camera reports torch support.
  const [torch, setTorch] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);

  // Fresh state every time the flow opens.
  useEffect(() => {
    if (!visible) return;
    setStage("scan");
    setPayee(null);
    setScanError("");
    setManual("");
    setBusy(false);
    setCamError(false);
    setTorch(false);
    setTorchSupported(false);
    scannedRef.current = false;
  }, [visible]);

  // Camera permission is requested only in this context (clear user
  // intent: they tapped Pay Now). Nothing is asked at app start. Web
  // handles its own getUserMedia prompt inside CameraView.
  useEffect(() => {
    if (!visible || Platform.OS === "web") return;
    if (permission && !permission.granted && permission.canAskAgain) {
      requestPermission();
    }
  }, [visible, permission, requestPermission]);

  const onScanned = useCallback((raw: string) => {
    if (scannedRef.current) return;
    const p = parseUpiQr(raw);
    if (!p) {
      // Keep scanning — just flag that the last frame wasn't a UPI QR.
      setScanError("Not a UPI QR code — scan the supplier's payment QR");
      return;
    }
    scannedRef.current = true;
    setScanError("");
    setPayee(p);
    setStage("confirm");
  }, []);

  const markPaid = useCallback(async () => {
    const info: SupplierPaymentInfo = {
      purchasePaidVia: "upi",
      purchasePaidAt: new Date().toISOString(),
      purchasePaidToName: payee?.name || "",
      purchasePaidToVpa: payee?.vpa || "",
      purchasePaidAmount: amount,
    };
    if (tripId) {
      try {
        await updateTrip(tripId, info);
      } catch {
        /* offline — the sync outbox replays it */
      }
    }
    onPaid?.(info);
    toast.success("Payment Successful");
    onClose();
  }, [amount, payee, tripId, onPaid, onClose, toast]);

  const cancelUnpaid = useCallback(
    (msg: string) => {
      toast.error(msg);
      onClose();
    },
    [onClose, toast],
  );

  const copyUpiId = useCallback(async () => {
    if (!payee?.vpa) return;
    try {
      await Clipboard.setStringAsync(payee.vpa);
      toast.success(`Copied UPI ID: ${payee.vpa}`);
    } catch {
      toast.error("Could not copy UPI ID");
    }
  }, [payee?.vpa, toast]);

  const launchPayment = useCallback(
    async (targetApp?: "any" | "phonepe" | "gpay") => {
      if (!payee || busy) return;
      setBusy(true);
      const params = new URLSearchParams(payee.rawParams || {});
      params.set("pa", payee.vpa);
      if (payee.name) params.set("pn", payee.name);
      params.set("am", amount.toFixed(2)); // exact Total Cost
      params.set("cu", "INR");
      if (!params.has("tn")) params.set("tn", "Supplier payment");
      const upiUrl = `upi://pay?${params.toString()}`;
      try {
        if (Platform.OS === "android") {
          const packageName =
            targetApp === "phonepe"
              ? "com.phonepe.app"
              : targetApp === "gpay"
                ? "com.google.android.apps.nbu.paisa.user"
                : undefined;
          const res = await IntentLauncher.startActivityAsync(
            "android.intent.action.VIEW",
            packageName ? { data: upiUrl, packageName } : { data: upiUrl },
          );
          const blob = `${res?.data ?? ""} ${JSON.stringify(res?.extra ?? {})}`;
          const failed = /status\s*=\s*fail/i.test(blob);
          if (res && res.resultCode === -1 && !failed) {
            await markPaid();
          } else {
            // Keep on verify stage so user can manually confirm if app didn't return result
            setStage("verify");
          }
        } else if (Platform.OS === "web") {
          // Android Chrome: trigger custom scheme without navigating the window away
          const isAndroid =
            typeof navigator !== "undefined" &&
            /Android/i.test(navigator.userAgent);
          let targetUrl: string;
          if (isAndroid) {
            const pkg =
              targetApp === "phonepe"
                ? "com.phonepe.app"
                : targetApp === "gpay"
                  ? "com.google.android.apps.nbu.paisa.user"
                  : null;
            targetUrl = pkg
              ? `intent://pay?${params.toString()}#Intent;scheme=upi;package=${pkg};end`
              : `upi://pay?${params.toString()}`;
          } else {
            targetUrl =
              targetApp === "phonepe"
                ? `phonepe://pay?${params.toString()}`
                : targetApp === "gpay"
                  ? `tez://upi/pay?${params.toString()}`
                  : `upi://pay?${params.toString()}`;
          }
          try {
            const a = document.createElement("a");
            a.href = targetUrl;
            a.target = "_blank";
            a.rel = "noopener noreferrer";
            document.body.appendChild(a);
            a.click();
            setTimeout(() => {
              try {
                document.body.removeChild(a);
              } catch {
                /* noop */
              }
            }, 600);
          } catch {
            window.location.assign(targetUrl);
          }
          // Move to verify so user can confirm upon returning
          setStage("verify");
        } else {
          const can = await Linking.canOpenURL(upiUrl).catch(() => false);
          if (!can) throw new Error("no-upi-app");
          await Linking.openURL(upiUrl);
          setStage("verify");
        }
      } catch {
        toast.error("Could not open payment app. Use 'Copy UPI ID' to pay directly.");
        setStage("verify");
      } finally {
        setBusy(false);
      }
    },
    [payee, busy, amount, markPaid, toast],
  );

  return (
    <Modal
      avoidKeyboard
        statusBarTranslucent
        navigationBarTranslucent
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={st.root}>
        {/* Header */}
        <View style={[st.header, { paddingTop: insets.top + spacing.md }]}>
          <Text style={st.title}>
            {stage === "scan"
              ? "Scan Supplier's UPI QR"
              : stage === "confirm"
                ? "Confirm Payment"
                : "Finish in Your UPI App"}
          </Text>
          <Pressable
            testID="pay-flow-close"
            onPress={onClose}
            hitSlop={10}
            style={({ pressed }) => [st.closeBtn, pressed && { opacity: 0.7 }]}
          >
            <Ionicons name="close" size={20} color="#FFFFFF" />
          </Pressable>
        </View>

        {stage === "scan" ? (
          <View style={st.scanBody}>
            {Platform.OS === "web" ? (
              // Browser: hi-res autofocus stream + native BarcodeDetector
              // (WebQrScanner). On any failure the paste box below is
              // the fallback.
              camError ? null : (
                <View style={st.cameraWrap}>
                  <WebQrScanner
                    onScan={onScanned}
                    onError={() => setCamError(true)}
                    torch={torch}
                    onTorchSupport={setTorchSupported}
                  />
                  <View pointerEvents="none" style={st.frameWrap}>
                    <View style={st.frame} />
                  </View>
                  {/* Flashlight — only when this camera supports torch */}
                  {torchSupported ? (
                    <TorchButton
                      torch={torch}
                      onToggle={() => setTorch((v) => !v)}
                    />
                  ) : null}
                </View>
              )
            ) : !permission ? (
              <ActivityIndicator color="#FFFFFF" size="large" />
            ) : permission.granted ? (
              <View style={st.cameraWrap}>
                <CameraView
                  style={StyleSheet.absoluteFill}
                  facing="back"
                  enableTorch={torch}
                  barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                  onBarcodeScanned={(e) => onScanned(e.data)}
                  onMountError={() => setCamError(true)}
                />
                {/* Viewfinder frame */}
                <View pointerEvents="none" style={st.frameWrap}>
                  <View style={st.frame} />
                </View>
                <TorchButton
                  torch={torch}
                  onToggle={() => setTorch((v) => !v)}
                />
              </View>
            ) : permission.canAskAgain ? (
              <View style={st.permBox}>
                <Ionicons name="camera-outline" size={40} color="#FFFFFF" />
                <Text style={st.permText}>
                  Camera access is needed to scan the supplier&apos;s UPI QR
                  code.
                </Text>
                <Pressable
                  testID="pay-allow-camera"
                  onPress={() => requestPermission()}
                  style={({ pressed }) => [
                    st.primaryBtn,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Text style={st.primaryBtnText}>Allow Camera</Text>
                </Pressable>
              </View>
            ) : (
              <View style={st.permBox}>
                <Ionicons name="camera-outline" size={40} color="#FFFFFF" />
                <Text style={st.permText}>
                  Camera access is blocked. Enable it in Settings to scan the
                  supplier&apos;s UPI QR code.
                </Text>
                <Pressable
                  testID="pay-open-settings"
                  onPress={() => Linking.openSettings()}
                  style={({ pressed }) => [
                    st.primaryBtn,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Text style={st.primaryBtnText}>Open Settings</Text>
                </Pressable>
              </View>
            )}

            {scanError ? (
              <Text style={st.scanError} testID="pay-scan-error">
                {scanError}
              </Text>
            ) : null}
            <Text style={st.hint}>
              Point at the supplier&apos;s PhonePe / Google Pay / Paytm QR
            </Text>

            {/* Web / no-camera fallback: paste the QR contents or a bare
                UPI ID. Keeps the flow testable end-to-end in a browser. */}
            {Platform.OS === "web" ? (
              <View style={st.manualBox}>
                <TextInput
                  testID="pay-manual-upi"
                  placeholder="Paste UPI QR link or UPI ID"
                  placeholderTextColor="rgba(255,255,255,0.55)"
                  value={manual}
                  onChangeText={setManual}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={st.manualInput}
                />
                <Pressable
                  testID="pay-manual-continue"
                  onPress={() => {
                    scannedRef.current = false;
                    onScanned(manual);
                  }}
                  style={({ pressed }) => [
                    st.primaryBtn,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Text style={st.primaryBtnText}>Continue</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        ) : (
          /* ── Confirm / Verify — same compact card language as the
               rest of the app ── */
          <View style={st.confirmBody}>
            <View style={st.card} testID="pay-confirm-card">
              <Text style={st.cardKicker}>
                {stage === "confirm" ? "PAY" : "PAYING"}
              </Text>
              <Text style={st.cardAmount} testID="pay-confirm-amount">
                {formatCurrency(amount)}
              </Text>
              <Text style={st.cardTo}>to</Text>
              <Text style={st.cardPayee} testID="pay-confirm-payee">
                {payee?.name || payee?.vpa}
              </Text>

              {payee?.vpa ? (
                <Pressable
                  testID="pay-copy-vpa"
                  onPress={copyUpiId}
                  style={({ pressed }) => [
                    st.vpaChip,
                    pressed && { opacity: 0.75 },
                  ]}
                  hitSlop={8}
                >
                  <Text style={st.cardVpa} testID="pay-confirm-vpa">
                    {payee.vpa}
                  </Text>
                  <Ionicons name="copy-outline" size={13} color={colors.brandPrimary} />
                </Pressable>
              ) : null}
              <Text style={st.cardNote}>Amount = Total Cost of this trip</Text>

              {stage === "confirm" ? (
                <>
                  <Pressable
                    testID="pay-confirm-pay"
                    onPress={() => launchPayment("any")}
                    disabled={busy}
                    style={({ pressed }) => [
                      st.primaryBtn,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    {(
                      <>
                        <Ionicons
                          name="arrow-up-circle"
                          size={16}
                          color="#FFFFFF"
                        />
                        <Text style={st.primaryBtnText}>
                          Pay {formatCurrency(amount)}
                        </Text>
                      </>
                    )}
                  </Pressable>

                  {/* Direct App Launchers */}
                  <View style={st.directAppRow}>
                    <Pressable
                      testID="pay-app-phonepe"
                      onPress={() => launchPayment("phonepe")}
                      disabled={busy}
                      style={({ pressed }) => [
                        st.directAppBtn,
                        pressed && { opacity: 0.8 },
                      ]}
                    >
                      <Ionicons
                        name="phone-portrait-outline"
                        size={14}
                        color="#5F259F"
                      />
                      <Text style={[st.directAppText, { color: "#5F259F" }]}>
                        PhonePe
                      </Text>
                    </Pressable>

                    <Pressable
                      testID="pay-app-gpay"
                      onPress={() => launchPayment("gpay")}
                      disabled={busy}
                      style={({ pressed }) => [
                        st.directAppBtn,
                        pressed && { opacity: 0.8 },
                      ]}
                    >
                      <Ionicons name="logo-google" size={14} color="#1A73E8" />
                      <Text style={[st.directAppText, { color: "#1A73E8" }]}>
                        GPay
                      </Text>
                    </Pressable>

                    <Pressable
                      testID="pay-app-copy"
                      onPress={copyUpiId}
                      style={({ pressed }) => [
                        st.directAppBtn,
                        pressed && { opacity: 0.8 },
                      ]}
                    >
                      <Ionicons
                        name="copy-outline"
                        size={14}
                        color={colors.onSurface}
                      />
                      <Text style={st.directAppText}>Copy ID</Text>
                    </Pressable>
                  </View>

                  <Pressable
                    testID="pay-confirm-rescan"
                    onPress={() => {
                      scannedRef.current = false;
                      setPayee(null);
                      setStage("scan");
                    }}
                    hitSlop={8}
                    style={({ pressed }) => [
                      st.linkBtn,
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <Text style={st.linkText}>Scan a different QR</Text>
                  </Pressable>
                  <Pressable
                    testID="pay-confirm-cancel"
                    onPress={() =>
                      cancelUnpaid("Payment cancelled — purchase not marked as paid.")
                    }
                    hitSlop={8}
                    style={({ pressed }) => [
                      st.linkBtn,
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <Text style={st.cancelText}>Cancel</Text>
                  </Pressable>
                </>
              ) : (
                <>
                  <Text style={st.verifyText}>
                    Complete payment in your UPI app, then tap below to mark this trip purchase as paid.
                  </Text>
                  <Pressable
                    testID="pay-verify-done"
                    onPress={markPaid}
                    disabled={busy}
                    style={({ pressed }) => [
                      st.primaryBtn,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Ionicons
                      name="checkmark-circle"
                      size={16}
                      color="#FFFFFF"
                    />
                    <Text style={st.primaryBtnText}>Payment Done — Save</Text>
                  </Pressable>

                  <Pressable
                    testID="pay-verify-retry"
                    onPress={() => setStage("confirm")}
                    hitSlop={8}
                    style={({ pressed }) => [
                      st.linkBtn,
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <Text style={st.linkText}>Try another payment app</Text>
                  </Pressable>

                  <Pressable
                    testID="pay-verify-cancel"
                    onPress={() =>
                      cancelUnpaid("Payment not completed — not marked as paid.")
                    }
                    hitSlop={8}
                    style={({ pressed }) => [
                      st.linkBtn,
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <Text style={st.cancelText}>Cancel</Text>
                  </Pressable>
                </>
              )}
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#0B1220",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 17,
    fontWeight: "800",
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  scanBody: {
    flex: 1,
    paddingHorizontal: spacing.lg,
  },
  cameraWrap: {
    flex: 1,
    borderRadius: radius.md,
    overflow: "hidden",
    backgroundColor: "#000000",
  },
  frameWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  frame: {
    width: 230,
    height: 230,
    borderWidth: 3,
    borderColor: colors.success,
    borderRadius: 18,
    backgroundColor: "transparent",
  },
  torchBtn: {
    position: "absolute",
    right: 12,
    bottom: 12,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  torchBtnOn: {
    backgroundColor: "#FDE047",
  },
  permBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  permText: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 13,
    textAlign: "center",
    lineHeight: 19,
  },
  scanError: {
    color: "#FCA5A5",
    fontSize: 12,
    fontWeight: "700",
    textAlign: "center",
    marginTop: spacing.md,
  },
  hint: {
    color: "rgba(255,255,255,0.65)",
    fontSize: 12,
    textAlign: "center",
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
  manualBox: {
    gap: spacing.sm,
    paddingBottom: spacing.lg,
  },
  manualInput: {
    backgroundColor: "rgba(255,255,255,0.10)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.25)",
    borderRadius: input.radius,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    color: "#FFFFFF",
    fontSize: 14,
    minHeight: input.height,
  },
  confirmBody: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.lg,
    alignItems: "center",
  },
  cardKicker: {
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 1.2,
    color: colors.muted,
  },
  cardAmount: {
    fontFamily: monoFont,
    fontSize: 30,
    fontWeight: "800",
    color: colors.onSurface,
    marginTop: 4,
  },
  cardTo: {
    fontSize: 12,
    color: colors.muted,
    marginTop: spacing.sm,
  },
  cardPayee: {
    fontSize: 17,
    fontWeight: "800",
    color: colors.onSurface,
    textAlign: "center",
  },
  cardVpa: {
    fontFamily: monoFont,
    fontSize: 12,
    color: colors.brandPrimary,
    fontWeight: "700",
  },
  vpaChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    marginTop: 4,
  },
  directAppRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    width: "100%",
    marginTop: spacing.sm,
  },
  directAppBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: 10,
    paddingHorizontal: 6,
  },
  directAppText: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.onSurface,
  },
  cardNote: {
    fontSize: 11,
    color: colors.muted,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
  verifyText: {
    fontSize: 12.5,
    color: colors.onSurfaceSecondary,
    textAlign: "center",
    lineHeight: 18,
    marginBottom: spacing.md,
  },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: colors.success,
    borderRadius: radius.md,
    paddingVertical: 12,
    paddingHorizontal: spacing.lg,
    alignSelf: "stretch",
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800",
  },
  linkBtn: {
    marginTop: spacing.sm,
    paddingVertical: 6,
  },
  linkText: {
    color: colors.brand,
    fontSize: 12.5,
    fontWeight: "700",
  },
  cancelText: {
    color: colors.muted,
    fontSize: 12.5,
    fontWeight: "700",
  },
});
