import Ionicons from "@react-native-vector-icons/ionicons";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { AppText as Text } from "./AppText";
import { colors, monoFont } from "./theme";

type Tile = { icon: string; label: string; value: string; bg: string; fg: string; mono?: boolean; testID?: string };

/** Icon + label + value info tiles for an invoice card (date, GSTIN).
 *  On very narrow phones the GSTIN tile drops to its own full-width line. */
export function InvoiceMetaTiles({ date, gstin, testID, dateLabel = "Invoice Date" }: { date: string; gstin?: string; testID?: string; dateLabel?: string }) {
  // Below ~360dp the date + full GSTIN can't share one line without
  // truncating, so the GSTIN drops to its own full-width line instead.
  const narrow = useWindowDimensions().width < 360;
  const tiles: Tile[] = [
    { icon: "calendar-outline", label: dateLabel, value: date, bg: colors.brandTertiary, fg: colors.brandPrimary },
  ];
  const gstTile: Tile | null = gstin
    ? { icon: "document-text-outline", label: "GSTIN", value: gstin, bg: "#F3E8FF", fg: "#7C3AED", mono: true, testID: testID && `${testID}-gstin` }
    : null;
  if (gstTile && !narrow) tiles.push(gstTile);

  return (
    <View testID={testID}>
      <View style={styles.row}>
        {tiles.map((t, i) => (
          <View key={t.label} style={[styles.tileWrap, i > 0 && styles.sep, i === 0 ? styles.noShrink : styles.grow]}>
            <TileView t={t} />
          </View>
        ))}
      </View>
      {gstTile && narrow ? (
        <View style={styles.gstLine}>
          <TileView t={gstTile} />
        </View>
      ) : null}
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
  gstLine: { marginTop: 10 },
  tile: { flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 },
  iconBox: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  textCol: { flex: 1, minWidth: 0 },
  label: { fontSize: 10, color: colors.muted, fontWeight: "600" },
  value: { fontSize: 12, color: colors.onSurface, fontWeight: "700", marginTop: 1 },
  mono: { fontFamily: monoFont, fontSize: 11.5, letterSpacing: -0.2 },
});
