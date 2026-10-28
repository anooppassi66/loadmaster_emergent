import { useLoadingPopup } from "./globalLoading";
import React, { useEffect, useState } from "react";
import {
  Image,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { Modal } from "./AppModal";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { ZoomableImage } from "./ZoomableImage";
import Ionicons from "@react-native-vector-icons/ionicons";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as ImageManipulator from "expo-image-manipulator";
// expo-media-library throws at module-load where its native module is
// missing (web preview AND Expo Go: 'Cannot find native module
// ExpoMediaLibraryNext'). Load it lazily, only when Download is tapped, so
// a missing module can never crash app start-up. null → fall back to the
// OS share sheet ("Save to Photos / Files").
let _ml: any | undefined;
function mediaLibrary(): any | null {
  if (_ml !== undefined) return _ml;
  try {
    _ml = Platform.OS === "web" ? null : require("expo-media-library");
  } catch {
    _ml = null;
  }
  return _ml;
}
import { AppText as Text } from "./AppText";
import { colors, spacing } from "./theme";

/**
 * LoadMaster common Image / Bill preview (client request, Jun 2026).
 * Dark backdrop, "1 / 1" counter pill, circular Share · Download · Close
 * buttons on top, and the photo centered in a white-bordered rounded
 * frame at its natural aspect ratio (no crop, no quality loss).
 * Used by View Bill, View Royalty Bill, View POD Photo and every other
 * photo preview in the app.
 */

function fileNameFor(title?: string) {
  const base = (title || "Photo").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}_${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}${String(d.getSeconds()).padStart(2, "0")}`;
  return `LoadMaster_${base || "Photo"}_${stamp}.jpg`;
}

/** Native: materialise any uri (data:, http(s), file://) as a local file. */
async function toLocalFile(uri: string, name: string): Promise<string> {
  if (uri.startsWith("file://")) return uri;
  const target = `${FileSystem.cacheDirectory}${name}`;
  if (uri.startsWith("data:")) {
    const b64 = uri.slice(uri.indexOf(",") + 1);
    await FileSystem.writeAsStringAsync(target, b64, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return target;
  }
  const r = await FileSystem.downloadAsync(uri, target);
  return r.uri;
}

async function webBlob(uri: string): Promise<Blob> {
  return (await fetch(uri)).blob();
}

function webDownload(uri: string, name: string) {
  const a = (globalThis as any).document.createElement("a");
  a.href = uri;
  a.download = name;
  a.rel = "noopener";
  (globalThis as any).document.body.appendChild(a);
  a.click();
  a.remove();
}

export type PreviewPhoto = { uri: string; title: string };

const TRIP_PHOTO_FIELDS = [
  ["billPhoto", "Bill"],
  ["royaltyPhoto", "Royalty Bill"],
  ["podPhoto", "POD Photo"],
] as const;

/** All photos of one trip (Bill · Royalty · POD) for a swipeable preview,
 *  opened at the one the user tapped. */
export function openTripPhotos(
  trip: {
    billPhoto?: string | null;
    royaltyPhoto?: string | null;
    podPhoto?: string | null;
    podPhotos?: string[] | null;
    podPhotoLabels?: string[] | null;
    purchasePhotos?: string[] | null;
  },
  field: (typeof TRIP_PHOTO_FIELDS)[number][0],
): { photos: PreviewPhoto[]; index: number } {
  const photos: PreviewPhoto[] = [];
  let index = 0;
  for (const [k, title] of TRIP_PHOTO_FIELDS) {
    // Purchase photos (any number) replace the old Bill + Royalty pair.
    if (k === "royaltyPhoto") continue;
    if (k === "billPhoto") {
      const list = tripPurchasePhotos(trip);
      if (field === "billPhoto") index = photos.length;
      if (field === "royaltyPhoto") index = photos.length + (list.length > 1 ? 1 : 0);
      list.forEach((uri, i) => photos.push({ uri, title: `Purchase Photo (${i + 1})` }));
      continue;
    }
    if (k === "podPhoto") {
      const pods = tripPodItems(trip);
      if (field === k && pods.length) index = photos.length;
      pods.forEach((p, i) =>
        photos.push({ uri: p.uri, title: `POD ${p.label}${pods.length > 1 ? ` (${i + 1})` : ""}` }),
      );
      continue;
    }
    const uri = trip[k];
    if (!uri) continue;
    if (k === field) index = photos.length;
    photos.push({ uri, title });
  }
  return { photos, index };
}

export type PodLabel = "Front" | "Back" | "Other";
export type PodItem = { uri: string; label: PodLabel };
export const POD_LABELS: PodLabel[] = ["Front", "Back", "Other"];

/** Every POD photo of a trip with its Front / Back / Other tag — the
 *  multi-photo list plus the legacy single `podPhoto` (older trips). */
export function tripPodItems(trip: {
  podPhoto?: string | null;
  podPhotos?: string[] | null;
  podPhotoLabels?: string[] | null;
}): PodItem[] {
  const list = (trip.podPhotos || []).filter(Boolean);
  const labels = trip.podPhotoLabels || [];
  const items: PodItem[] = list.map((uri, i) => ({
    uri,
    label: (POD_LABELS as string[]).includes(labels[i]) ? (labels[i] as PodLabel) : "Other",
  }));
  if (trip.podPhoto && !list.includes(trip.podPhoto))
    items.unshift({ uri: trip.podPhoto, label: "Front" });
  return items;
}

/** Every purchase photo of a trip — the multi-photo list, or the legacy
 *  Weight Slip + Royalty pair on older trips. */
export function tripPurchasePhotos(trip: {
  billPhoto?: string | null;
  royaltyPhoto?: string | null;
  purchasePhotos?: string[] | null;
}): string[] {
  const list = (trip.purchasePhotos || []).filter(Boolean);
  if (list.length) return list;
  return [trip.billPhoto, trip.royaltyPhoto].filter(Boolean) as string[];
}

/** Trip fields to save for the purchase photo list. billPhoto/royaltyPhoto
 *  mirror the first two so older screens and the "no weigh slip" flag
 *  keep working. */
export function purchasePhotosPatch(list: string[]) {
  return {
    purchasePhotos: list,
    billPhoto: (list[0] ?? null) as any,
    royaltyPhoto: (list[1] ?? null) as any,
  };
}

/** Trip fields to save for a POD list (podPhoto mirrors the first). */
export function podItemsPatch(items: PodItem[]) {
  return {
    podPhoto: items[0]?.uri ?? null,
    podPhotos: items.map((x) => x.uri),
    podPhotoLabels: items.map((x) => x.label),
  };
}

type Notice =
  | { kind: "ok" | "err"; text: string }
  | { kind: "perm"; text: string; settings: boolean }
  | null;

export function BillPhotoPreview({
  uri: singleUri,
  visible,
  onClose,
  testID,
  title: singleTitle,
  photos: photoList,
  initialIndex = 0,
}: {
  uri?: string;
  visible: boolean;
  onClose: () => void;
  testID?: string;
  /** Used for the shared / downloaded file name, e.g. "POD Photo". */
  title?: string;
  /** Several photos → swipe left/right between them (1 / 3, 2 / 3…). */
  photos?: PreviewPhoto[];
  initialIndex?: number;
}) {
  const photos: PreviewPhoto[] =
    photoList ?? (singleUri ? [{ uri: singleUri, title: singleTitle || "Photo" }] : []);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (visible) setIndex(Math.min(initialIndex, Math.max(0, photos.length - 1)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, initialIndex]);
  const current = photos[index];
  const uri = current?.uri;
  const title = current?.title ?? singleTitle;
  const total = photos.length;
  const go = (d: number) => {
    if (total < 2) return;
    setIndex((i) => Math.min(total - 1, Math.max(0, i + d)));
  };
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const [ratio, setRatio] = useState(0.75);
  const [busy, setBusy] = useState<"" | "share" | "download">("");
  useLoadingPopup(busy, busy === "share" ? "Preparing to share..." : "Downloading...");
  const [notice, setNotice] = useState<Notice>(null);
  const [rotation, setRotation] = useState(0);

  useEffect(() => {
    setNotice(null);
    setRotation(0);
    if (!uri) return;
    Image.getSize(
      uri,
      (w, h) => w > 0 && h > 0 && setRatio(w / h),
      () => undefined,
    );
  }, [uri]);

  useEffect(() => {
    if (notice?.kind !== "ok") return;
    const t = setTimeout(() => setNotice(null), 2500);
    return () => clearTimeout(t);
  }, [notice]);

  // Fit inside the screen below the action row, keeping aspect ratio.
  const maxW = win.width - spacing.lg * 2;
  const maxH = win.height - insets.top - insets.bottom - (total > 1 ? 220 : 150);
  // Sideways photos (90° / 270°) swap their on-screen aspect ratio.
  const shown = rotation % 180 ? 1 / ratio : ratio;
  let w = maxW;
  let h = w / shown;
  if (h > maxH) {
    h = maxH;
    w = h * shown;
  }

  /** The photo exactly as shown — rotated copy when the user turned it
   *  (client request, Jun 2026); untouched original otherwise. */
  const outputUri = async (): Promise<string> => {
    if (!uri || !rotation) return uri!;
    const r = await ImageManipulator.manipulateAsync(uri, [{ rotate: rotation }], {
      compress: 0.95,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    return r.uri;
  };

  const onShare = async () => {
    if (!uri || busy) return;
    setBusy("share");
    setNotice(null);
    const name = fileNameFor(title);
    try {
      const out = await outputUri();
      if (Platform.OS === "web") {
        const nav: any = (globalThis as any).navigator;
        const file = new File([await webBlob(out)], name, { type: "image/jpeg" });
        if (nav?.canShare?.({ files: [file] })) {
          await nav.share({ files: [file], title: title || "Photo" });
        } else {
          webDownload(out, name);
        }
      } else {
        const local = await toLocalFile(out, name);
        await Sharing.shareAsync(local, {
          mimeType: "image/jpeg",
          dialogTitle: title || "Share photo",
          UTI: "public.jpeg",
        });
      }
    } catch (e: any) {
      if (e?.name !== "AbortError")
        setNotice({ kind: "err", text: "Could not share. Please try again." });
    } finally {
      setBusy("");
    }
  };

  const saveNative = async () => {
    const name = fileNameFor(title);
    const local = await toLocalFile(await outputUri(), name);
    await mediaLibrary().saveToLibraryAsync(local);
    setNotice({ kind: "ok", text: "Saved to Gallery" });
  };

  const onDownload = async () => {
    if (!uri || busy) return;
    setNotice(null);
    if (Platform.OS === "web") {
      try {
        webDownload(await outputUri(), fileNameFor(title));
        setNotice({ kind: "ok", text: "Download started" });
      } catch {
        setNotice({ kind: "err", text: "Could not download. Please try again." });
      }
      return;
    }
    setBusy("download");
    const MediaLibrary = mediaLibrary();
    if (!MediaLibrary) {
      // Expo Go: no gallery module — hand the file to the share sheet.
      setBusy("");
      await onShare();
      return;
    }
    try {
      const perm = await MediaLibrary.getPermissionsAsync(true);
      if (perm.granted) {
        await saveNative();
      } else if (perm.canAskAgain) {
        setNotice({
          kind: "perm",
          text: "Allow photo access to save this bill to your Gallery.",
          settings: false,
        });
      } else {
        setNotice({
          kind: "perm",
          text: "Photo access is off. Enable it in Settings to save photos.",
          settings: true,
        });
      }
    } catch {
      setNotice({ kind: "err", text: "Could not save. Please try again." });
    } finally {
      setBusy("");
    }
  };

  const onAllow = async () => {
    if (notice?.kind !== "perm") return;
    if (notice.settings) {
      Linking.openSettings();
      return;
    }
    setBusy("download");
    try {
      const r = await mediaLibrary().requestPermissionsAsync(true);
      if (r.granted) await saveNative();
      else
        setNotice({
          kind: "perm",
          text: "Photo access is off. Enable it in Settings to save photos.",
          settings: !r.canAskAgain,
        });
    } catch {
      setNotice({ kind: "err", text: "Could not save. Please try again." });
    } finally {
      setBusy("");
    }
  };

  return (
    <Modal
      statusBarTranslucent
      navigationBarTranslucent
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      {/* Modals render outside the app root, so gestures need their own root. */}
      <GestureHandlerRootView style={{ flex: 1 }}>
      <View testID={testID} style={s.bg}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          testID={testID ? `${testID}-backdrop` : undefined}
        />
        <View style={[s.topRow, { paddingTop: Math.max(insets.top, spacing.md) + spacing.md }]}>
          <View style={s.counter}>
            <Text style={s.counterText} testID={testID ? `${testID}-counter` : undefined}>
              {total ? `${index + 1} / ${total}` : "0 / 0"}
            </Text>
          </View>
          <View style={s.actions}>
            <CircleBtn
              icon="share-social-outline"
              onPress={onShare}
              busy={busy === "share"}
              disabled={!uri}
              testID={testID ? `${testID}-share` : "photo-preview-share"}
              label="Share"
            />
            <CircleBtn
              icon="download-outline"
              onPress={onDownload}
              busy={busy === "download"}
              disabled={!uri}
              testID={testID ? `${testID}-download` : "photo-preview-download"}
              label="Download"
            />
            <CircleBtn
              icon="refresh-outline"
              onPress={() => setRotation((r) => (r + 90) % 360)}
              disabled={!uri}
              testID={testID ? `${testID}-rotate` : "photo-preview-rotate"}
              label="Rotate"
            />
            <CircleBtn
              icon="close"
              onPress={onClose}
              testID={testID ? `${testID}-close` : "photo-preview-close"}
              label="Close"
            />
          </View>
        </View>

        <View style={s.center} pointerEvents="box-none">
          {uri ? (
            <View style={[s.frame, { width: w + 6, height: h + 6 }]}>
              <ZoomableImage
                uri={uri}
                width={w}
                height={h}
                rotation={rotation}
                onSwipe={go}
                testID={testID ? `${testID}-image` : undefined}
              />
            </View>
          ) : (
            <View style={s.emptyBox}>
              <Ionicons name="image-outline" size={40} color="rgba(255,255,255,0.6)" />
              <Text style={s.empty}>No photo attached</Text>
            </View>
          )}
          {total > 1 ? (
            <View style={s.navRow}>
              <Pressable
                testID={testID ? `${testID}-prev` : undefined}
                onPress={() => go(-1)}
                disabled={index === 0}
                hitSlop={8}
                style={[s.navBtn, index === 0 && { opacity: 0.3 }]}
              >
                <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
              </Pressable>
              <View style={{ alignItems: "center", gap: 6 }}>
                <Text style={s.photoTitle} testID={testID ? `${testID}-title` : undefined}>
                  {title}
                </Text>
                <View style={s.dots}>
                  {photos.map((p, i) => (
                    <View key={p.title + i} style={[s.dot, i === index && s.dotOn]} />
                  ))}
                </View>
              </View>
              <Pressable
                testID={testID ? `${testID}-next` : undefined}
                onPress={() => go(1)}
                disabled={index === total - 1}
                hitSlop={8}
                style={[s.navBtn, index === total - 1 && { opacity: 0.3 }]}
              >
                <Ionicons name="chevron-forward" size={22} color="#FFFFFF" />
              </Pressable>
            </View>
          ) : null}
        </View>

        {notice ? (
          <View
            style={[s.notice, { marginBottom: insets.bottom + spacing.lg }]}
            testID="photo-preview-notice"
          >
            <Ionicons
              name={
                notice.kind === "ok"
                  ? "checkmark-circle"
                  : notice.kind === "err"
                    ? "alert-circle"
                    : "images-outline"
              }
              size={18}
              color={notice.kind === "ok" ? colors.success : notice.kind === "err" ? colors.error : colors.brandPrimary}
            />
            <Text style={s.noticeText}>{notice.text}</Text>
            {notice.kind === "perm" ? (
              <Pressable onPress={onAllow} style={s.noticeBtn} testID="photo-preview-allow">
                <Text style={s.noticeBtnText}>{notice.settings ? "Open Settings" : "Allow"}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

function CircleBtn({
  icon,
  onPress,
  busy,
  disabled,
  testID,
  label,
}: {
  icon: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  testID?: string;
  label: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled || busy}
      hitSlop={4}
      style={({ pressed }) => [
        s.circle,
        pressed && { backgroundColor: "rgba(255,255,255,0.18)" },
        disabled && { opacity: 0.4 },
      ]}
    >
      {(
        <Ionicons name={icon as any} size={24} color="#FFFFFF" />
      )}
    </Pressable>
  );
}

/**
 * Reusable small tappable thumbnail for a bill photo.
 * Falls back to an em-dash character when no photo is attached.
 */
export function BillThumb({
  uri,
  size = 40,
  onPress,
  testID,
}: {
  uri?: string;
  size?: number;
  onPress?: () => void;
  testID?: string;
}) {
  if (!uri) {
    return (
      <View
        style={[
          s.empty64,
          { width: size, height: size, borderRadius: 6 },
        ]}
      >
        <Text style={s.emptyDash}>—</Text>
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [
        s.thumbWrap,
        { width: size, height: size, borderRadius: 6 },
        pressed && { opacity: 0.8 },
      ]}
    >
      <Image source={{ uri }} style={s.thumb} />
      <View style={s.iconBadge}>
        <Text style={s.iconBadgeText}>🔍</Text>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  bg: {
    flex: 1,
    backgroundColor: "rgba(10,14,20,0.94)",
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  counter: {
    backgroundColor: "rgba(255,255,255,0.12)",
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  counterText: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
  actions: { flexDirection: "row", gap: spacing.sm },
  circle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.75)",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.06)",
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
  },
  frame: {
    borderRadius: 14,
    borderWidth: 3,
    borderColor: "#FFFFFF",
    backgroundColor: "#FFFFFF",
    overflow: "hidden",
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOpacity: 0.4,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 8 },
      },
      android: { elevation: 12 },
      default: { boxShadow: "0px 8px 28px rgba(0,0,0,0.45)" } as any,
    }),
  },
  navRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    alignSelf: "stretch",
    marginTop: spacing.md,
  },
  navBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  photoTitle: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
  dots: { flexDirection: "row", gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.35)" },
  dotOn: { backgroundColor: "#FFFFFF", width: 18 },
  emptyBox: { alignItems: "center", gap: spacing.sm },
  empty: { color: "rgba(255,255,255,0.8)", fontSize: 14, fontWeight: "600" },
  notice: {
    position: "absolute",
    left: spacing.lg,
    right: spacing.lg,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  noticeText: { flex: 1, color: colors.onSurface, fontSize: 13, fontWeight: "700" },
  noticeBtn: {
    backgroundColor: colors.brandPrimary,
    borderRadius: 10,
    paddingHorizontal: spacing.md,
    minHeight: 36,
    justifyContent: "center",
  },
  noticeBtnText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  thumbWrap: {
    overflow: "hidden",
    backgroundColor: "#F1F5F9",
  },
  thumb: { width: "100%", height: "100%" },
  empty64: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F1F5F9",
  },
  emptyDash: { color: "#94A3B8", fontSize: 14, fontWeight: "700" },
  iconBadge: {
    position: "absolute",
    bottom: 2,
    right: 2,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderRadius: 6,
    paddingHorizontal: 3,
    paddingVertical: 1,
  },
  iconBadgeText: { color: "#fff", fontSize: 8 },
});
