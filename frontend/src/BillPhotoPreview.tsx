import React from "react";
import {
  Image,
  Modal,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "./AppText";
import { spacing } from "./theme";

export function BillPhotoPreview({
  uri,
  visible,
  onClose,
  testID,
}: {
  uri?: string;
  visible: boolean;
  onClose: () => void;
  testID?: string;
}) {
  return (
    <Modal
        statusBarTranslucent
        navigationBarTranslucent
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable testID={testID} style={s.bg} onPress={onClose}>
        {uri ? (
          <Image source={{ uri }} style={s.img} resizeMode="contain" />
        ) : (
          <Text style={s.empty}>No bill photo</Text>
        )}
        <Text style={s.tapClose}>Tap anywhere to close</Text>
      </Pressable>
    </Modal>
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
    backgroundColor: "rgba(0,0,0,0.92)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
  },
  img: { width: "100%", height: "85%" },
  empty: { color: "#fff", fontSize: 14 },
  tapClose: { color: "#fff", marginTop: spacing.md, fontSize: 12 },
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
