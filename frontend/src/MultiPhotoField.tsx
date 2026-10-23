import React, { useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";
import { BillPhotoField } from "./BillPhotoField";
import { BillPhotoPreview } from "./BillPhotoPreview";

/**
 * Multiple-photo picker (client request, Jun 2026) — used for POD photos
 * (front, back and any other proof). 3-column thumbnail grid with a
 * numbered badge + ✕ remove on each tile; tapping a tile opens the common
 * swipeable preview. The "Add Photo" button reuses BillPhotoField so the
 * Camera / Gallery chooser, compression and permission flow are identical.
 */
export function MultiPhotoField({
  label,
  values,
  onChange,
  max = 10,
  titlePrefix = "Photo",
  testID,
}: {
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  max?: number;
  titlePrefix?: string;
  testID?: string;
}) {
  const [viewAt, setViewAt] = useState<number | null>(null);
  const photos = values.map((uri, i) => ({ uri, title: `${titlePrefix} ${i + 1}` }));

  return (
    <View>
      <View style={s.head}>
        <Text style={s.label} numberOfLines={1}>
          {label}
        </Text>
        <Text style={s.count} testID={testID ? `${testID}-count` : undefined}>
          {values.length} / {max}
        </Text>
      </View>

      {values.length ? (
        <View style={s.grid}>
          {values.map((uri, i) => (
            <View key={`${i}-${uri.length}`} style={s.tileWrap}>
              <Pressable
                testID={testID ? `${testID}-thumb-${i}` : undefined}
                onPress={() => setViewAt(i)}
                style={({ pressed }) => [s.tile, pressed && { opacity: 0.85 }]}
              >
                <Image source={{ uri }} style={s.img} resizeMode="cover" />
                <View style={s.badge}>
                  <Text style={s.badgeText}>{i + 1}</Text>
                </View>
              </Pressable>
              <Pressable
                testID={testID ? `${testID}-remove-${i}` : undefined}
                onPress={() => onChange(values.filter((_, j) => j !== i))}
                hitSlop={8}
                style={s.remove}
                accessibilityLabel={`Remove photo ${i + 1}`}
              >
                <Ionicons name="close" size={14} color="#FFFFFF" />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      {values.length < max ? (
        <BillPhotoField
          testID={testID ? `${testID}-add` : undefined}
          label={label}
          hideLabel
          compact
          emptyText={values.length ? "Add More Photos" : "Add Photos"}
          value={undefined}
          onChange={(uri) => uri && onChange([...values, uri].slice(0, max))}
        />
      ) : (
        <Text style={s.maxNote}>Maximum {max} photos reached</Text>
      )}

      <BillPhotoPreview
        testID={testID ? `${testID}-preview` : undefined}
        photos={photos}
        initialIndex={viewAt ?? 0}
        visible={viewAt !== null}
        onClose={() => setViewAt(null)}
      />
    </View>
  );
}

const s = StyleSheet.create({
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.xs + 2,
  },
  label: {
    flex: 1,
    fontSize: 11,
    fontWeight: "600",
    color: colors.onSurfaceSecondary,
    textTransform: "uppercase",
    letterSpacing: 0.3,
  },
  count: { fontSize: 12, fontWeight: "800", color: colors.muted },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginHorizontal: -4,
    marginBottom: spacing.sm,
  },
  tileWrap: { width: "33.333%", padding: 4 },
  tile: {
    aspectRatio: 1,
    borderRadius: radius.md,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceTertiary,
  },
  img: { width: "100%", height: "100%" },
  badge: {
    position: "absolute",
    left: 6,
    bottom: 6,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(15,23,42,0.75)",
  },
  badgeText: { color: "#FFFFFF", fontSize: 11, fontWeight: "800" },
  remove: {
    position: "absolute",
    top: 0,
    right: 0,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.error,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  maxNote: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.muted,
    textAlign: "center",
    paddingVertical: spacing.sm,
  },
});
