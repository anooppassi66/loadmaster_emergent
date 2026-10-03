/**
 * TripDistanceRow — compact "🛣️ Route · 24 km" row for trip cards.
 * Uses the great-circle distance between the saved Loading pin and
 * the End-Trip pin (falls back to the site pin if the trip was
 * created on the older Add Trip flow where only `siteLat/Lng` was
 * written). Renders nothing when either coordinate pair is missing,
 * so cards without pins stay as-is.
 */

import { StyleSheet, Text, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { haversineKm } from "./geo";
import { colors, spacing } from "./theme";
import type { Trip } from "./types";

/** Great-circle km between loading pin and end/site pin, or `null`.
 *  Prefers the stored `distanceKm` (written when the trip ended) so
 *  every surface shows the same number. */
export function tripRouteKm(trip: Trip): number | null {
  if (trip.distanceKm != null && trip.distanceKm > 0) return trip.distanceKm;
  const from =
    trip.loadingLat != null && trip.loadingLng != null
      ? { lat: trip.loadingLat, lng: trip.loadingLng }
      : null;
  const toEnd =
    trip.deliveryLat != null && trip.deliveryLng != null
      ? { lat: trip.deliveryLat, lng: trip.deliveryLng }
      : trip.siteLat != null && trip.siteLng != null
        ? { lat: trip.siteLat, lng: trip.siteLng }
        : null;
  if (!from || !toEnd) return null;
  return haversineKm(from, toEnd);
}

export function TripDistanceRow({
  trip,
  testID,
}: {
  trip: Trip;
  testID?: string;
}) {
  const km = tripRouteKm(trip);
  if (km == null) return null;
  return (
    <View style={styles.row} testID={testID}>
      <Ionicons name="speedometer-outline" size={14} color={colors.muted} />
      <Text style={styles.text}>
        Route: {km.toFixed(1)} km <Text style={styles.approx}>(approx)</Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: spacing.xs,
  },
  text: {
    fontSize: 12.5,
    color: colors.onSurfaceSecondary,
    fontWeight: "600",
  },
  approx: {
    color: colors.muted,
    fontWeight: "500",
  },
});
