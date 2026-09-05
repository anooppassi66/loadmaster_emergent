import * as ImagePicker from "expo-image-picker";
import React, { useState } from "react";
import {
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { colors, radius, spacing } from "./theme";

async function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function BillPhotoField({
  label,
  value,
  onChange,
  testID,
}: {
  label: string;
  value?: string;
  onChange: (uri?: string) => void;
  testID?: string;
}) {
  const [preview, setPreview] = useState(false);
  const [permBlocked, setPermBlocked] = useState(false);

  const pickFromWeb = async () => {
    // eslint-disable-next-line no-undef
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.onchange = async (e: any) => {
      const file: File | undefined = e.target.files?.[0];
      if (!file) return;
      const dataUrl = await readFileAsBase64(file);
      onChange(dataUrl);
    };
    input.click();
  };

  const pickFromLibrary = async () => {
    if (Platform.OS === "web") {
      await pickFromWeb();
      return;
    }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      if (!perm.canAskAgain) setPermBlocked(true);
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.5,
      base64: true,
    });
    if (res.canceled) return;
    const asset = res.assets?.[0];
    if (!asset) return;
    onChange(asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : asset.uri);
  };

  const pickFromCamera = async () => {
    if (Platform.OS === "web") {
      await pickFromWeb();
      return;
    }
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      if (!perm.canAskAgain) setPermBlocked(true);
      return;
    }
    const res = await ImagePicker.launchCameraAsync({
      quality: 0.5,
      base64: true,
    });
    if (res.canceled) return;
    const asset = res.assets?.[0];
    if (!asset) return;
    onChange(asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : asset.uri);
  };

  return (
    <View style={s.wrap}>
      <Text style={s.label}>{label}</Text>
      {value ? (
        <View style={s.previewCard}>
          <Pressable
            testID={`${testID}-preview`}
            onPress={() => setPreview(true)}
            style={s.thumbWrap}
          >
            <Image source={{ uri: value }} style={s.thumb} />
          </Pressable>
          <View style={{ flex: 1, marginLeft: spacing.md }}>
            <Text style={s.attachedText}>Bill photo attached</Text>
            <Text style={s.hint}>Tap thumbnail to preview</Text>
            <View style={s.actionRow}>
              <Pressable
                testID={`${testID}-replace`}
                onPress={pickFromLibrary}
                style={[s.miniBtn, { backgroundColor: colors.brandTertiary }]}
              >
                <Text style={[s.miniBtnText, { color: colors.brand }]}>Replace</Text>
              </Pressable>
              <Pressable
                testID={`${testID}-remove`}
                onPress={() => onChange(undefined)}
                style={[s.miniBtn, { backgroundColor: colors.errorBg }]}
              >
                <Text style={[s.miniBtnText, { color: colors.error }]}>Remove</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : (
        <View style={s.buttons}>
          <Pressable
            testID={`${testID}-camera`}
            onPress={pickFromCamera}
            style={({ pressed }) => [s.btn, pressed && { opacity: 0.85 }]}
          >
            <Text style={s.btnIcon}>📷</Text>
            <Text style={s.btnText}>
              {Platform.OS === "web" ? "Choose Photo" : "Take Photo"}
            </Text>
          </Pressable>
          {Platform.OS !== "web" ? (
            <Pressable
              testID={`${testID}-gallery`}
              onPress={pickFromLibrary}
              style={({ pressed }) => [s.btn, pressed && { opacity: 0.85 }]}
            >
              <Text style={s.btnIcon}>🖼</Text>
              <Text style={s.btnText}>From Gallery</Text>
            </Pressable>
          ) : null}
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

      <Modal
        visible={preview}
        transparent
        animationType="fade"
        onRequestClose={() => setPreview(false)}
      >
        <Pressable style={s.modalBg} onPress={() => setPreview(false)}>
          {value ? (
            <Image
              source={{ uri: value }}
              style={s.modalImg}
              resizeMode="contain"
            />
          ) : null}
          <Text style={s.tapClose}>Tap anywhere to close</Text>
        </Pressable>
      </Modal>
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
  buttons: { flexDirection: "row", gap: spacing.sm },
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
  thumbWrap: {
    width: 72,
    height: 72,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: colors.surfaceTertiary,
  },
  thumb: { width: "100%", height: "100%" },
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
  modalImg: { width: "100%", height: "85%" },
  tapClose: { color: "#fff", marginTop: spacing.md, fontSize: 12 },
});
