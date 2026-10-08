/**
 * TripPaidBadge — the small "Supplier Paid ✓" tag shown on trip cards
 * once the purchase was paid via the Pay Now QR flow. Reads the
 * purchasePaid* fields written by SupplierPayFlow; renders nothing for
 * unpaid trips. Shows the payee (name, else UPI ID) and the paid date.
 */

import {
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "./AppText";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, radius, spacing } from "./theme";
import type { Trip } from "./types";

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

export function TripPaidBadge({
  trip,
  testID,
}: {
  trip: Trip;
  testID?: string;
}) {
  if (trip.purchasePaidVia !== "upi") return null;
  const who = trip.purchasePaidToName || trip.purchasePaidToVpa || "";
  let when = "";
  if (trip.purchasePaidAt) {
    const d = new Date(trip.purchasePaidAt);
    if (!isNaN(d.getTime())) {
      when = `${String(d.getDate()).padStart(2, "0")} ${MONTHS[d.getMonth()]}`;
    }
  }
  return (
    <View style={styles.badge} testID={testID}>
      <Ionicons name="checkmark-circle" size={12} color={colors.success} />
      <Text style={styles.text} numberOfLines={1}>
        Supplier Paid{who ? `  ${who}` : ""}
        {when ? `  ${when}` : ""}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    alignSelf: "flex-start",
    backgroundColor: colors.successBg,
    borderWidth: 1,
    borderColor: "#A7F3D0",
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: spacing.xs,
  },
  text: {
    fontSize: 10.5,
    fontWeight: "700",
    color: colors.success,
    letterSpacing: 0.2,
  },
});
