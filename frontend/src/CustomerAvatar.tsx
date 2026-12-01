import { useState } from "react";
import { Image, Linking, Pressable, StyleSheet, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { ActionSheet } from "./ActionSheet";
import { ActionPopup } from "./ActionPopup";
import { withNativePickerSuspension } from "./AppLock";
import { colors } from "./theme";

/** Soft, stable colour per name (same customer → same colour). */
const TINTS = [
  { bg: "#E0E7FF", fg: "#3730A3" },
  { bg: "#DCFCE7", fg: "#166534" },
  { bg: "#FEF3C7", fg: "#92400E" },
  { bg: "#FCE7F3", fg: "#9D174D" },
  { bg: "#E0F2FE", fg: "#075985" },
  { bg: "#EDE9FE", fg: "#5B21B6" },
];
export function initials(name: string) {
  const w = name.trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] || "") + (w.length > 1 ? w[w.length - 1][0] : w[0]?.[1] || "")).toUpperCase();
}
function tint(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TINTS[h % TINTS.length];
}

/** Small JPEG data URI (256 px) — same on-device storage as bill photos. */
async function compress(uri: string) {
  const r = await ImageManipulator.manipulateAsync(uri, [{ resize: { width: 256 } }], {
    compress: 0.7,
    format: ImageManipulator.SaveFormat.JPEG,
    base64: true,
  });
  return r.base64 ? `data:image/jpeg;base64,${r.base64}` : null;
}

export function CustomerAvatar({
  name,
  photo,
  size = 72,
  onChange,
}: {
  name: string;
  photo?: string | null;
  size?: number;
  /** When set, the avatar is tappable: take / choose / remove photo. */
  onChange?: (photo: string | null) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [blocked, setBlocked] = useState<"" | "camera" | "photos">("");
  const t = tint(name || "?");

  const pick = async (from: "camera" | "photos") => {
    setMenu(false);
    await withNativePickerSuspension(async () => {
      const cur =
        from === "camera" ? await ImagePicker.getCameraPermissionsAsync() : await ImagePicker.getMediaLibraryPermissionsAsync();
      let ok = cur.granted;
      if (!ok && cur.canAskAgain) {
        const req =
          from === "camera"
            ? await ImagePicker.requestCameraPermissionsAsync()
            : await ImagePicker.requestMediaLibraryPermissionsAsync();
        ok = req.granted;
        if (!ok && !req.canAskAgain) setBlocked(from);
      } else if (!ok) setBlocked(from);
      if (!ok) return;
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.8 };
      const res = from === "camera" ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      const uri = res.canceled ? null : res.assets?.[0]?.uri;
      if (!uri) return;
      const small = await compress(uri).catch(() => null);
      if (small) onChange?.(small);
    });
  };

  const circle = { width: size, height: size, borderRadius: size / 2 };
  return (
    <>
      <Pressable testID="customer-avatar" disabled={!onChange} onPress={() => setMenu(true)} accessibilityLabel="Customer photo">
        {photo ? (
          <Image source={{ uri: photo }} style={circle} />
        ) : (
          <View style={[circle, s.center, { backgroundColor: t.bg }]}>
            <Text style={{ fontSize: size * 0.38, fontWeight: "800", color: t.fg }}>{initials(name) || "?"}</Text>
          </View>
        )}
        {onChange ? (
          <View style={s.badge}>
            <Ionicons name="camera" size={14} color={colors.onBrand} />
          </View>
        ) : null}
      </Pressable>
      {onChange ? (
        <ActionSheet
          visible={menu}
          onClose={() => setMenu(false)}
          title="Customer Photo"
          actions={[
            { key: "cam", label: "Take Photo", ionicon: "camera-outline", testID: "avatar-camera", onPress: () => pick("camera") },
            { key: "lib", label: "Choose from Gallery", ionicon: "images-outline", testID: "avatar-gallery", onPress: () => pick("photos") },
            ...(photo
              ? [
                  {
                    key: "rm",
                    label: "Remove Photo",
                    ionicon: "trash-outline",
                    tone: "danger" as const,
                    testID: "avatar-remove",
                    onPress: () => {
                      setMenu(false);
                      onChange(null);
                    },
                  },
                ]
              : []),
          ]}
        />
      ) : null}
      <ActionPopup
        visible={!!blocked}
        variant="info"
        onRequestClose={() => setBlocked("")}
        title={blocked === "camera" ? "Camera access is off" : "Photo access is off"}
        message="Turn it on in Settings to add a customer photo."
        buttons={[
          { label: "Not now", tone: "cancel", onPress: () => setBlocked("") },
          {
            label: "Open Settings",
            tone: "primary",
            testID: "avatar-open-settings",
            onPress: () => {
              setBlocked("");
              Linking.openSettings();
            },
          },
        ]}
      />
    </>
  );
}

const s = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  badge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.brand,
    borderWidth: 2,
    borderColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
});
