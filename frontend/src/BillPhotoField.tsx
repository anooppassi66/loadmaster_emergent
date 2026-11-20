import Ionicons from "@react-native-vector-icons/ionicons";
import { useLoadingPopup } from "./globalLoading";
import { BillPhotoPreview } from "./BillPhotoPreview";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import React, { useState } from "react";
import {
  Image,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";
import { withNativePickerSuspension } from "./AppLock";
import { ActionSheet } from "./ActionSheet";

async function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/**
 * Web-only: downscale + JPEG-compress an image `File` using a hidden
 * `<canvas>` so it fits inside the ~5 MB `localStorage` quota that
 * `@react-native-async-storage/async-storage` uses on web.
 *
 * Max width: 1024 px, quality: 0.6. Falls back to the raw data URL if
 * anything blows up in the canvas pipeline (e.g. Safari private mode).
 */
async function compressImageOnWeb(file: File): Promise<string> {
  const rawDataUrl = await readFileAsBase64(file);
  try {
    const img: HTMLImageElement = await new Promise((resolve, reject) => {
      const i = new window.Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = rawDataUrl;
    });
    const MAX_W = 1024;
    const scale = Math.min(1, MAX_W / (img.width || MAX_W));
    const w = Math.round((img.width || MAX_W) * scale);
    const h = Math.round((img.height || MAX_W) * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return rawDataUrl;
    ctx.drawImage(img, 0, 0, w, h);
    const jpeg = canvas.toDataURL("image/jpeg", 0.6);
    // Only use the compressed version if it actually shrunk the payload
    return jpeg.length < rawDataUrl.length ? jpeg : rawDataUrl;
  } catch {
    return rawDataUrl;
  }
}

/**
 * Compress + resize an image on device so the resulting base64 is small
 * enough to persist to AsyncStorage AND POST to the backend without
 * hitting size limits. Returns a data:image/jpeg;base64 URI.
 */
async function toCompressedDataUri(uri: string): Promise<string | null> {
  try {
    const result = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: 1024 } }],
      {
        compress: 0.6,
        format: ImageManipulator.SaveFormat.JPEG,
        base64: true,
      },
    );
    if (result.base64) return `data:image/jpeg;base64,${result.base64}`;
    return null;
  } catch {
    return null;
  }
}

export function BillPhotoField({
  label,
  value,
  onChange,
  testID,
  compact = false,
  hideLabel = false,
  emptyText = "Choose Photo",
  onChangeMany,
  maxSelect = 1,
}: {
  /** Multi-select mode: gallery picks up to `maxSelect` photos at once
   *  and they are delivered together here (camera still adds one). */
  onChangeMany?: (uris: string[]) => void;
  maxSelect?: number;
  label: string;
  /** Hide the field's own label (parent renders its own header). */
  hideLabel?: boolean;
  /** Text on the empty-state button. */
  emptyText?: string;
  value?: string;
  onChange: (uri?: string) => void;
  testID?: string;
  /** Stacked, narrow-column layout used when two fields sit side by side. */
  compact?: boolean;
}) {
  const [preview, setPreview] = useState(false);
  const [permBlocked, setPermBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  useLoadingPopup(busy, "Uploading photo...");
  const [imgFailed, setImgFailed] = useState(false);
  // Camera / Gallery chooser — every entry point (empty-state tap on
  // web, Replace on all platforms) offers BOTH so a photo input is
  // never gallery-only.
  const [chooser, setChooser] = useState(false);

  // Detect URIs we know won't render inside the installed APK:
  //   - Any `file://` URI from a prior install becomes a dangling path
  //     because Android reallocates the app sandbox on reinstall.
  //   - Any Expo `ph://` / `content://` URI captured before compression
  //     needed a runtime permission from the previous session.
  // We fall back to the placeholder immediately for those so users see
  // the "unreadable — replace it" hint without waiting for onError.
  const isLegacyUri = React.useMemo(() => {
    if (!value) return false;
    if (value.startsWith("data:")) return false;
    if (value.startsWith("http://") || value.startsWith("https://")) return false;
    // Anything else on native (file://, content://, ph://, asset-library://)
    // is treated as legacy and shown as fallback.
    if (Platform.OS !== "web") return true;
    return false;
  }, [value]);

  const shouldShowFallback = imgFailed || isLegacyUri;

  // Reset failure flag when value changes.
  React.useEffect(() => {
    setImgFailed(false);
  }, [value]);

  const multi = !!onChangeMany && maxSelect > 1;
  const deliver = (uris: string[]) => {
    if (!uris.length) return;
    if (onChangeMany) onChangeMany(uris);
    else onChange(uris[0]);
  };

  const pickFromWeb = async (fromCamera = false) => {
    // The mobile browser HIDES the document while its camera / file
    // picker UI is open, and the App Lock gate reads that as the user
    // leaving the app → PIN screen on return (the exact bug reported on
    // the Driver Loading page). Suspend re-locking for the WHOLE picker
    // session: this promise resolves only after a file is processed or
    // the picker is dismissed, not when it opens.
    return withNativePickerSuspension(
      () =>
        new Promise<void>((resolve) => {
          const input = document.createElement("input");
          input.type = "file";
          input.accept = "image/*";
          if (multi && !fromCamera) input.multiple = true;
          // Mobile browsers open the camera directly when `capture` is
          // set; desktop browsers just show the regular file picker.
          if (fromCamera) input.setAttribute("capture", "environment");
          let settled = false;
          const done = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          input.onchange = async (e: any) => {
            const files: File[] = Array.from(e.target.files || []).slice(
              0,
              Math.max(1, maxSelect),
            ) as File[];
            if (!files.length) return done();
            setBusy(true);
            try {
              const out: string[] = [];
              for (const file of files) out.push(await compressImageOnWeb(file));
              deliver(out);
            } finally {
              setBusy(false);
              done();
            }
          };
          // Chrome/Android fires `cancel` when the picker is dismissed
          // without a file. Older browsers: fall back to a focus timer.
          input.addEventListener("cancel", done);
          const onFocusFallback = () => {
            // Picker closed; give onchange a beat to deliver the file
            // before treating the session as cancelled, so the
            // suspension always unwinds either way.
            setTimeout(done, 1500);
            window.removeEventListener("focus", onFocusFallback);
          };
          window.addEventListener("focus", onFocusFallback);
          input.click();
        }),
    );
  };

  const pickFromLibrary = async () => {
    if (Platform.OS === "web") {
      await pickFromWeb();
      return;
    }
    setBusy(true);
    try {
      // Suppression wraps the WHOLE transition — the system permission
      // dialog AND the picker both background the app, and either one
      // must never drop the user back to the App Lock / Login screen.
      await withNativePickerSuspension(async () => {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          if (!perm.canAskAgain) setPermBlocked(true);
          return;
        }
        const res = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          quality: 0.7,
          ...(multi
            ? { allowsMultipleSelection: true, selectionLimit: maxSelect, orderedSelection: true }
            : {}),
        });
        if (res.canceled) return;
        const out: string[] = [];
        for (const asset of (res.assets || []).slice(0, Math.max(1, maxSelect))) {
          if (!asset?.uri) continue;
          out.push((await toCompressedDataUri(asset.uri)) || asset.uri);
        }
        deliver(out);
      });
    } finally {
      setBusy(false);
    }
  };

  const pickFromCamera = async () => {
    if (Platform.OS === "web") {
      // Mobile browsers honour the capture hint and open the camera.
      await pickFromWeb(true);
      return;
    }
    setBusy(true);
    try {
      // Same full-transition suppression as the gallery path — the
      // camera intent + its permission prompt must preserve the
      // session and return to this screen with the photo attached.
      await withNativePickerSuspension(async () => {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          if (!perm.canAskAgain) setPermBlocked(true);
          return;
        }
        const res = await ImagePicker.launchCameraAsync({ quality: 0.7 });
        if (res.canceled) return;
        const asset = res.assets?.[0];
        if (!asset?.uri) return;
        const compressed = await toCompressedDataUri(asset.uri);
        deliver([compressed || asset.uri]);
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={s.wrap}>
      {hideLabel ? null : (
        <Text style={[s.label, compact && s.labelCompact]} numberOfLines={1}>
          {label}
        </Text>
      )}
      {value ? (
        <View style={[s.previewCard, compact && s.previewCardCompact]}>
          <Pressable
            testID={`${testID}-preview`}
            onPress={() => (shouldShowFallback ? null : setPreview(true))}
            style={compact ? s.thumbWrapCompact : s.thumbWrap}
          >
            {/* Fallback icon sits absolutely UNDER the image so users on
                Android APKs never see an empty hole while the image is
                still decoding. The image itself uses plain 100% sizing —
                an absolute-fill Image inside an aspectRatio-only parent
                collapses on some Android builds (the "empty thumbnail
                box" bug), so it must not be positioned. */}
            <View style={s.thumbFallback}>
              <Text style={s.thumbFallbackIcon}>🧾</Text>
            </View>
            {!shouldShowFallback ? (
              <Image
                source={{ uri: value }}
                style={s.thumbFill}
                resizeMode="cover"
                onError={() => setImgFailed(true)}
              />
            ) : null}
          </Pressable>
          <View
            style={
              compact
                ? { width: "100%", marginTop: spacing.sm }
                : { flex: 1, marginLeft: spacing.md }
            }
          >
            {compact ? null : (
              <Text style={s.attachedText}>
                {shouldShowFallback ? "Bill photo unreadable" : "Bill photo attached"}
              </Text>
            )}
            {compact ? null : (
              <Text style={s.hint}>
                {shouldShowFallback
                  ? "Old photo can't be shown here. Tap Replace to re-attach."
                  : "Tap thumbnail to preview"}
              </Text>
            )}
            <View style={[s.actionRow, compact && s.actionRowCompact]}>
              <Pressable
                testID={`${testID}-replace`}
                onPress={() => setChooser(true)}
                disabled={busy}
                style={[
                  s.miniBtn,
                  compact && s.miniBtnCompact,
                  { backgroundColor: colors.brandTertiary },
                ]}
              >
                <Text style={[s.miniBtnText, { color: colors.brand }]}>
                  Replace
                </Text>
              </Pressable>
              <Pressable
                testID={`${testID}-remove`}
                onPress={() => onChange(undefined)}
                style={[
                  s.miniBtn,
                  compact && s.miniBtnCompact,
                  { backgroundColor: colors.errorBg },
                ]}
              >
                <Text style={[s.miniBtnText, { color: colors.error }]}>
                  Remove
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : (
        /* Every tap opens the Camera / Gallery chooser popup — the
           standalone "or pick from Gallery" link was removed per
           request; the gallery option lives inside the popup only. */
        <View>
          <Pressable
            testID={`${testID}-camera`}
            onPress={() => setChooser(true)}
            disabled={busy}
            style={({ pressed }) => [
              s.cameraPrimary,
              compact && s.cameraPrimaryCompact,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="camera-outline" size={20} color={colors.brand} />
            <Text
              style={[
                s.cameraPrimaryText,
                compact && s.cameraPrimaryTextCompact,
              ]}
              numberOfLines={1}
            >
              {emptyText}
            </Text>
          </Pressable>
        </View>
      )}
      {permBlocked ? (
        <View style={s.permBlockedBox}>
          <Text style={s.permBlockedText}>
            Permission denied. Enable Camera/Photos access from Settings.
          </Text>
          <Pressable
            testID={`${testID}-open-settings`}
            onPress={() => Linking.openSettings()}
            style={s.openSettingsBtn}
          >
            <Text style={s.openSettingsText}>Open Settings</Text>
          </Pressable>
        </View>
      ) : null}

      <ActionSheet
        visible={chooser}
        onClose={() => setChooser(false)}
        title={label}
        subtitle="Camera or gallery"
        testID={`${testID}-source`}
        actions={[
          {
            key: "camera",
            label: "Take Photo",
            icon: "📷",
            tone: "brand",
            testID: `${testID}-choose-camera`,
            onPress: pickFromCamera,
          },
          {
            key: "gallery",
            label: "Choose from Gallery",
            icon: "🖼️",
            testID: `${testID}-choose-gallery`,
            onPress: pickFromLibrary,
          },
        ]}
      />

      <BillPhotoPreview
        testID={`${testID}-preview`}
        title={label}
        uri={value && !shouldShowFallback ? value : undefined}
        visible={preview}
        onClose={() => setPreview(false)}
      />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginBottom: spacing.lg },
  label: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.onSurfaceSecondary,
    marginBottom: spacing.xs + 2,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  labelCompact: {
    fontSize: 11,
    letterSpacing: 0.3,
  },
  buttons: { flexDirection: "row", gap: spacing.sm },
  cameraPrimary: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingVertical: 18,
  },
  cameraPrimaryText: {
    color: colors.brand,
    fontWeight: "800",
    fontSize: 15,
  },
  btn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingVertical: 16,
  },
  btnIcon: { fontSize: 18 },
  btnText: { color: colors.brand, fontWeight: "700", fontSize: 13 },
  previewCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  // Column layout used when two BillPhotoFields sit side by side —
  // horizontal room is scarce so the thumbnail sits on top and the
  // Replace/Remove buttons stack below it.
  previewCardCompact: {
    flexDirection: "column",
    alignItems: "stretch",
    padding: spacing.sm,
  },
  cameraPrimaryCompact: {
    paddingVertical: 12,
    paddingHorizontal: 8,
  },
  cameraPrimaryTextCompact: {
    fontSize: 12,
  },
  thumbWrapCompact: {
    width: "100%",
    // Explicit height — an aspectRatio-only box can't reliably size an
    // absolutely-positioned child Image on Android (empty thumbnail bug).
    height: 120,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: colors.surfaceTertiary,
    position: "relative",
  },
  actionRowCompact: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 4,
  },
  miniBtnCompact: {
    flex: 1,
    paddingHorizontal: 6,
    paddingVertical: 6,
    alignItems: "center",
  },
  thumbWrap: {
    width: 72,
    height: 72,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: colors.surfaceTertiary,
    position: "relative",
  },
  // The thumbnail image — plain 100% sizing (NEVER absolute fill; see
  // the comment at the Pressable above).
  thumbFill: { width: "100%", height: "100%" },
  thumbFallback: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  thumbFallbackIcon: { fontSize: 26 },
  attachedText: { fontWeight: "800", color: colors.onSurface, fontSize: 14 },
  hint: { fontSize: 12, color: colors.muted, marginTop: 2 },
  actionRow: { flexDirection: "row", gap: spacing.xs + 2, marginTop: spacing.sm },
  miniBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.sm,
  },
  miniBtnText: { fontSize: 12, fontWeight: "700" },
  permBlockedBox: {
    marginTop: spacing.sm,
    padding: spacing.md,
    backgroundColor: colors.errorBg,
    borderRadius: radius.md,
  },
  permBlockedText: { color: colors.error, fontSize: 12, marginBottom: spacing.sm },
  openSettingsBtn: {
    alignSelf: "flex-start",
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.sm,
    backgroundColor: colors.error,
  },
  openSettingsText: { color: "#fff", fontWeight: "700", fontSize: 12 },
  modalBg: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.92)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
  },
  // Framed preview card — a neat professional border around the photo,
  // with the ✕ close button in the header row (never ON the image).
  previewModalCard: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  previewHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  previewTitle: {
    flex: 1,
    marginRight: spacing.md,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: colors.onSurfaceSecondary,
  },
  previewCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  previewCloseText: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  previewFrame: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: colors.surfaceTertiary,
  },
});
