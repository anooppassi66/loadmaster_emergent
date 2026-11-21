import React, { useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";
import { BillPhotoField } from "./BillPhotoField";
import { BillPhotoPreview, POD_LABELS, type PodItem, type PodLabel } from "./BillPhotoPreview";

/**
 * Multiple-photo picker (client request, Jun 2026) — used for POD photos
 * (front, back and any other proof). 3-column thumbnail grid with a
 * numbered badge + ✕ remove on each tile; tapping a tile opens the common
 * swipeable preview. The "Add Photo" button reuses BillPhotoField so the
 * Camera / Gallery chooser, compression and permission flow are identical.
 */
/** Default tag for a newly added photo: first Front, then Back, then Other. */
function nextLabel(items: PodItem[]): PodLabel {
  if (!items.some((x) => x.label === "Front")) return "Front";
  if (!items.some((x) => x.label === "Back")) return "Back";
  return "Other";
}

export function MultiPhotoField({
  label,
  items,
  onChange,
  max = 10,
  titlePrefix = "Photo",
  testID,
  showTags = true,
  titleCase = false,
  optional = false,
}: {
  label: string;
  items: PodItem[];
  onChange: (next: PodItem[]) => void;
  max?: number;
  titlePrefix?: string;
  testID?: string;
  /** Front / Back / Other tag pill on each tile (POD only). */
  showTags?: boolean;
  /** Title Case label instead of the default ALL CAPS caption. */
  titleCase?: boolean;
  /** Small grey "Optional" tag beside the label. */
  optional?: boolean;
}) {
  const [viewAt, setViewAt] = useState<number | null>(null);
  const values = items.map((x) => x.uri);
  const photos = items.map((x, i) => ({
    uri: x.uri,
    title: showTags ? `${titlePrefix} ${x.label} (${i + 1})` : `${titlePrefix} (${i + 1})`,
  }));
  const addMany = (uris: string[]) => {
    const next = [...items];
    for (const uri of uris) {
      if (next.length >= max) break;
      next.push({ uri, label: nextLabel(next) });
    }
    onChange(next);
  };
  // Tap the tag to cycle Front → Back → Other.
  const cycle = (i: number) =>
    onChange(
      items.map((x, j) =>
        j === i
          ? { ...x, label: POD_LABELS[(POD_LABELS.indexOf(x.label) + 1) % POD_LABELS.length] }
          : x,
      ),
    );

  return (
    <View>
      <View style={s.head}>
        <Text style={[s.label, titleCase ? s.labelTitle : null]} numberOfLines={1}>
          {label}
          {optional ? <Text style={s.optionalTag}>  Optional</Text> : null}
        </Text>
        <Text style={s.count} testID={testID ? `${testID}-count` : undefined}>
          {values.length} / {max}
        </Text>
      </View>

      {values.length ? (
        <View style={s.grid}>
          {items.map(({ uri, label: tag }, i) => (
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
              {showTags ? (
              <Pressable
                testID={testID ? `${testID}-tag-${i}` : undefined}
                onPress={() => cycle(i)}
                hitSlop={6}
                style={[s.tag, tag === "Front" ? s.tagFront : tag === "Back" ? s.tagBack : s.tagOther]}
                accessibilityLabel={`Photo ${i + 1} tag ${tag}, tap to change`}
              >
                <Text style={s.tagText}>{tag}</Text>
                <Ionicons name="swap-horizontal" size={10} color="#FFFFFF" />
              </Pressable>
              ) : null}
              <Pressable
                testID={testID ? `${testID}-remove-${i}` : undefined}
                onPress={() => onChange(items.filter((_, j) => j !== i))}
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
          onChange={(uri) => uri && addMany([uri])}
          onChangeMany={addMany}
          maxSelect={max - values.length}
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
  labelTitle: { textTransform: "none", fontSize: 12.5, fontWeight: "500", letterSpacing: 0 },
  optionalTag: { fontSize: 12, fontWeight: "500", color: colors.muted, textTransform: "none", letterSpacing: 0 },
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
  tag: {
    position: "absolute",
    left: 8,
    top: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  tagFront: { backgroundColor: colors.brandPrimary },
  tagBack: { backgroundColor: colors.success },
  tagOther: { backgroundColor: "rgba(71,85,105,0.9)" },
  tagText: { color: "#FFFFFF", fontSize: 10, fontWeight: "800" },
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
