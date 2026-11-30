import React, { useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { BillPhotoField } from "./BillPhotoField";
import { BillPhotoPreview, type PreviewPhoto, tripPodItems } from "./BillPhotoPreview";
import { colors, radius, spacing } from "./theme";
import { formatDcNo } from "./store";
import type { QuoteRecord, Trip } from "./types";

/** POD photos of the loads billed on (or reserved by) an invoice. */
export function invoiceLoadPhotos(rec: Pick<QuoteRecord, "id" | "pendingTripIds">, trips: Trip[]): PreviewPhoto[] {
  const pending = new Set(rec.pendingTripIds || []);
  const out: PreviewPhoto[] = [];
  for (const t of trips) {
    if (t.invoicedInInvoiceId !== rec.id && !pending.has(t.id)) continue;
    const pods = tripPodItems(t);
    pods.forEach((p, i) =>
      out.push({ uri: p.uri, title: `${t.dcNo ? `DC ${formatDcNo(t.dcNo)} · ` : ""}POD ${p.label}${pods.length > 1 ? ` (${i + 1})` : ""}` }),
    );
  }
  return out;
}

/** Total attachments shown on an invoice card (loads + manual). */
export function invoiceAttachmentCount(rec: QuoteRecord, trips: Trip[]): number {
  return invoiceLoadPhotos(rec, trips).length + (rec.attachments || []).length;
}

/**
 * Centre popup listing an invoice's POD / Bill photos:
 *  • "From Loads" — POD photos of the billed loads (view only)
 *  • "Added Manually" — photos attached to the invoice itself; admins can
 *    add (camera / gallery) and remove them.
 * Photos are never printed on the invoice PDF.
 */
export function InvoiceAttachmentsSheet({
  visible,
  onClose,
  title,
  loadPhotos,
  manual,
  canEdit,
  onChange,
  onShare,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  loadPhotos: PreviewPhoto[];
  manual: string[];
  canEdit: boolean;
  onChange: (next: string[]) => void;
  /** Share every photo as one PDF; hidden when not provided. */
  onShare?: (photos: PreviewPhoto[]) => void;
}) {
  const [viewer, setViewer] = useState<{ open: boolean; index: number }>({ open: false, index: 0 });
  const all: PreviewPhoto[] = [
    ...loadPhotos,
    ...manual.map((uri, i) => ({ uri, title: `Attachment (${i + 1})` })),
  ];
  const thumb = (uri: string, index: number, onRemove?: () => void) => (
    <View key={`${index}-${uri.slice(-16)}`} style={s.thumbWrap}>
      <Pressable
        testID={`inv-att-thumb-${index}`}
        onPress={() => setViewer({ open: true, index })}
        style={s.thumb}
      >
        <Image source={{ uri }} style={s.thumbImg} resizeMode="cover" />
      </Pressable>
      {onRemove ? (
        <Pressable testID={`inv-att-remove-${index}`} onPress={onRemove} hitSlop={14} style={s.removeBtn}>
          <Ionicons name="close" size={14} color="#FFFFFF" />
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={s.card} testID="inv-att-sheet">
          <View style={s.head}>
            <Ionicons name="attach" size={18} color={colors.brand} />
            <Text style={s.title} numberOfLines={1}>POD / Bill Attachments</Text>
            <Pressable testID="inv-att-close-x" onPress={onClose} hitSlop={10} style={s.closeX}>
              <Ionicons name="close" size={20} color={colors.onSurfaceSecondary} />
            </Pressable>
          </View>
          <Text style={s.sub} numberOfLines={1}>{title}</Text>
          <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ paddingBottom: spacing.sm }}>
            {loadPhotos.length ? (
              <>
                <Text style={s.section}>From Loads</Text>
                <View style={s.grid}>{loadPhotos.map((p, i) => thumb(p.uri, i))}</View>
              </>
            ) : null}
            <Text style={s.section}>Added Manually</Text>
            {manual.length ? (
              <View style={s.grid}>
                {manual.map((uri, i) =>
                  thumb(uri, loadPhotos.length + i, canEdit ? () => onChange(manual.filter((_, j) => j !== i)) : undefined),
                )}
              </View>
            ) : (
              <Text style={s.empty}>{canEdit ? "No photos added yet." : "No photos added."}</Text>
            )}
            {canEdit ? (
              <View style={{ marginTop: spacing.md }}>
                <BillPhotoField
                  testID="inv-att-add"
                  label="Add Photo"
                  hideLabel
                  emptyText="+ Add Photo"
                  value={undefined}
                  maxSelect={10}
                  onChange={(uri) => uri && onChange([...manual, uri])}
                  onChangeMany={(uris) => onChange([...manual, ...uris])}
                />
              </View>
            ) : null}
          </ScrollView>
          {onShare && all.length ? (
            <Pressable testID="inv-att-share-wa" onPress={() => onShare(all)} style={s.waBtn}>
              <Ionicons name="logo-whatsapp" size={18} color="#FFFFFF" />
              <Text style={s.waText}>{`Share on WhatsApp (${all.length})`}</Text>
            </Pressable>
          ) : null}
          <Pressable testID="inv-att-close" onPress={onClose} style={s.closeBtn}>
            <Text style={s.closeText}>Close</Text>
          </Pressable>
        </View>
      </View>
      <BillPhotoPreview
        testID="inv-att-preview"
        visible={viewer.open}
        photos={all}
        initialIndex={viewer.index}
        onClose={() => setViewer({ open: false, index: 0 })}
      />
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.55)", alignItems: "center", justifyContent: "center", padding: spacing.lg },
  card: { width: "100%", maxWidth: 440, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  title: { flex: 1, fontSize: 16, fontWeight: "800", color: colors.onSurface },
  closeX: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  sub: { color: colors.onSurfaceSecondary, fontSize: 13, marginBottom: spacing.sm },
  section: { fontSize: 12, fontWeight: "800", color: colors.onSurfaceSecondary, letterSpacing: 0.4, marginTop: spacing.sm, marginBottom: spacing.sm, textTransform: "uppercase" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  thumbWrap: { width: 84, height: 84 },
  thumb: { width: 84, height: 84, borderRadius: radius.md, overflow: "hidden", borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceSecondary },
  thumbImg: { width: "100%", height: "100%" },
  removeBtn: { position: "absolute", top: -6, right: -6, width: 22, height: 22, borderRadius: 11, backgroundColor: colors.error, alignItems: "center", justifyContent: "center" },
  empty: { color: colors.muted, fontSize: 13 },
  waBtn: { marginTop: spacing.md, backgroundColor: "#128C7E", borderRadius: radius.md, minHeight: 40, flexDirection: "row", gap: spacing.sm, alignItems: "center", justifyContent: "center" },
  waText: { color: "#FFFFFF", fontWeight: "800", fontSize: 15 },
  closeBtn: { marginTop: spacing.md, backgroundColor: colors.brand, borderRadius: radius.md, minHeight: 40, alignItems: "center", justifyContent: "center" },
  closeText: { color: colors.onBrand, fontWeight: "800", fontSize: 15 },
});
