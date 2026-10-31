import Ionicons from "@react-native-vector-icons/ionicons";
import { StyleSheet, View } from "react-native";
import { AppText as Text } from "./AppText";
import { colors, monoFont } from "./theme";

type Tile = { icon: string; label: string; value: string; bg: string; fg: string; mono?: boolean; testID?: string };

/** Icon + label + value info tiles for an invoice card (date, GSTIN).
 *  Always shown side by side on one row; values shrink to fit, never wrap. */
export function InvoiceMetaTiles({ date, gstin, testID, dateLabel = "Invoice Date" }: { date: string; gstin?: string; testID?: string; dateLabel?: string }) {
  const tiles: Tile[] = [
    { icon: "calendar-outline", label: dateLabel, value: date, bg: colors.brandTertiary, fg: colors.brandPrimary },
  ];
  const gstTile: Tile | null = gstin
    ? { icon: "document-text-outline", label: "GSTIN", value: gstin, bg: "#F3E8FF", fg: "#7C3AED", mono: true, testID: testID && `${testID}-gstin` }
    : null;
  if (gstTile) tiles.push(gstTile);

  return (
    <View testID={testID}>
      <View style={styles.row}>
        {tiles.map((t, i) => (
          <View key={t.label} style={[styles.tileWrap, i > 0 && styles.sep, i === 0 ? styles.noShrink : styles.grow]}>
            <TileView t={t} />
          </View>
        ))}
      </View>
    </View>
  );
}

function TileView({ t }: { t: Tile }) {
  return (
    <View style={styles.tile} testID={t.testID}>
      <View style={[styles.iconBox, { backgroundColor: t.bg }]}>
        <Ionicons name={t.icon as any} size={15} color={t.fg} />
      </View>
      <View style={styles.textCol}>
        <Text style={styles.label} numberOfLines={1}>{t.label}</Text>
        <Text
          style={[styles.value, t.mono && styles.mono]}
          numberOfLines={1}
          ellipsizeMode="clip"
          adjustsFontSizeToFit
          minimumFontScale={0.75}
        >
          {t.value}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", marginTop: 12 },
  tileWrap: { flexShrink: 1, minWidth: 0, paddingRight: 8 },
  noShrink: { flexShrink: 0 },
  grow: { flex: 1, paddingRight: 0 },
  sep: { borderLeftWidth: 1, borderLeftColor: colors.border, paddingLeft: 8 },
  tile: { flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 },
  iconBox: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  textCol: { flex: 1, minWidth: 0 },
  label: { fontSize: 10, color: colors.muted, fontWeight: "600" },
  value: { fontSize: 12, color: colors.onSurface, fontWeight: "700", marginTop: 1 },
  mono: { fontFamily: monoFont, fontSize: 11.5, letterSpacing: -0.2 },
});
