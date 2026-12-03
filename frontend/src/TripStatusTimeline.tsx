/**
 * TripStatusTimeline — the small Loading → Completed → Draft progress
 * indicator rendered on trip cards so the in-flight status is
 * glanceable without opening anything.
 *
 * Step state is derived purely from `trip.status`:
 *   new        → nothing done; "Loading" is the active (next) step
 *   loading    → Loading done; "Completed" active (End Trip pending)
 *   completed  → Loading + Completed done; "Draft" active (Save & Move
 *                to Draft pending)
 *   draft      → all three steps done
 *   cancelled / published → renders nothing (dead-end / archived cards
 *                stay clean)
 */

import { Fragment, useEffect, useState } from "react";
import {
  StyleSheet,
  View,
} from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { AppText as Text } from "./AppText";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, spacing } from "./theme";
import type { Trip } from "./types";

const STEPS = [
  { key: "loading", label: "Loading" },
  { key: "completed", label: "Completed" },
  { key: "draft", label: "Draft" },
] as const;

/** Driver-facing wording — the full journey from the driver's point of
 *  view. "Draft" (an admin concept) is never shown to drivers. */
const DRIVER_STEPS = [
  { key: "assigned", label: "Assigned" },
  { key: "loading", label: "Loading" },
  { key: "delivered", label: "Delivered" },
  { key: "approved", label: "Approved" },
] as const;

/** Material Supply journey — no drivers / loading step. */
const SUPPLIER_STEPS = [
  { key: "ordered", label: "Ordered" },
  { key: "delivered", label: "Delivered" },
  { key: "approved", label: "Approved" },
] as const;

export function TripStatusTimeline({
  status,
  testID,
  variant = "default",
  assigned = true,
}: {
  status?: Trip["status"];
  /** Driver variant: false = no driver yet → "Assigned" not ticked. */
  assigned?: boolean;
  testID?: string;
  /** "driver" renders Assigned → Loading → Delivered → Approved and keeps
   *  the full green bar on approved (published) trips. Default is the
   *  admin/supervisor 3-step Loading → Completed → Draft view. */
  variant?: "default" | "driver" | "supplier";
}) {
  const st = status || "new";

  if (variant === "supplier") {
    if (st === "cancelled") return null;
    // Material Supply: Ordered → Delivered → Approved. new/loading =
    // ordered; completed/draft = delivered (approval pending);
    // published = approved.
    const doneCount = st === "published" ? 3 : st === "completed" || st === "draft" ? 2 : 1;
    return (
      <View style={styles.wrap} testID={testID}>
        {SUPPLIER_STEPS.map((s, i) => {
          const done = i < doneCount;
          const active = i === doneCount;
          const pending = active && s.key === "approved";
          return (
            <Fragment key={s.key}>
              {i > 0 ? <View style={[styles.connector, i < doneCount && styles.connectorDone]} /> : null}
              <View style={styles.step} testID={testID ? `${testID}-${s.key}` : undefined}>
                <View style={[styles.dot, done && styles.dotDone, active && styles.dotActive, pending && styles.dotPending]}>
                  {done ? (
                    <Ionicons name="checkmark" size={9} color="#FFFFFF" />
                  ) : active ? (
                    <View style={[styles.dotActiveInner, pending && styles.dotPendingInner]} />
                  ) : null}
                </View>
                <Text
                  numberOfLines={1}
                  style={[styles.stepLabel, done && styles.stepLabelDone, active && styles.stepLabelActive, pending && styles.stepLabelPending]}
                >
                  {s.label}
                </Text>
              </View>
            </Fragment>
          );
        })}
      </View>
    );
  }
  if (variant === "driver") {
    if (st === "cancelled") return null;
    // new=assigned done; loading=loading done; completed/draft=delivered
    // done (waiting on admin); published=everything done.
    const doneCount =
      st === "new"
        ? assigned
          ? 1
          : 0
        : st === "loading"
          ? 2
          : st === "published"
            ? 4
            : 3; // completed | draft
    return (
      <View style={[styles.wrap, styles.wrapDriver]} testID={testID}>
        {DRIVER_STEPS.map((s, i) => {
          const done = i < doneCount;
          const active = i === doneCount;
          // Delivered, waiting on the office → amber "Pending" approval
          // step (never looks like it's already approved).
          const pending = active && s.key === "approved";
          return (
            <Fragment key={s.key}>
              {i > 0 ? (
                st === "loading" && i === doneCount ? (
                  <TruckConnector testID={testID ? `${testID}-truck` : undefined} />
                ) : (
                  <View
                    style={[
                      styles.connector,
                      styles.connectorDriver,
                      i < doneCount && styles.connectorDone,
                    ]}
                  />
                )
              ) : null}
              <View
                style={styles.stepDriver}
                testID={testID ? `${testID}-${s.key}` : undefined}
              >
                <View
                  style={[
                    styles.dot,
                    done && styles.dotDone,
                    active && styles.dotActive,
                    pending && styles.dotPending,
                  ]}
                >
                  {done ? (
                    <Ionicons name="checkmark" size={9} color="#FFFFFF" />
                  ) : active ? (
                    <View style={[styles.dotActiveInner, pending && styles.dotPendingInner]} />
                  ) : null}
                </View>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.stepLabel,
                    styles.stepLabelDriver,
                    done && styles.stepLabelDone,
                    active && styles.stepLabelActive,
                    pending && styles.stepLabelPending,
                  ]}
                >
                  {pending ? "Pending" : s.label}
                </Text>
              </View>
            </Fragment>
          );
        })}
      </View>
    );
  }

  if (st === "cancelled" || st === "published") return null;
  // How many of the 3 steps are DONE: loading=1, completed=2, draft=3.
  const doneCount =
    st === "loading" ? 1 : st === "completed" ? 2 : st === "draft" ? 3 : 0;

  return (
    <View style={styles.wrap} testID={testID}>
      {STEPS.map((s, i) => {
        const done = i < doneCount;
        const active = i === doneCount; // the next step waiting to happen
        return (
          <Fragment key={s.key}>
            {i > 0 ? (
              <View
                style={[
                  styles.connector,
                  // Fill the track right up to the active step.
                  i <= doneCount && styles.connectorDone,
                ]}
              />
            ) : null}
            <View style={styles.step} testID={testID ? `${testID}-${s.key}` : undefined}>
              <View
                style={[
                  styles.dot,
                  done && styles.dotDone,
                  active && styles.dotActive,
                ]}
              >
                {done ? (
                  <Ionicons name="checkmark" size={9} color="#FFFFFF" />
                ) : active ? (
                  <View style={styles.dotActiveInner} />
                ) : null}
              </View>
              <Text
                style={[
                  styles.stepLabel,
                  done && styles.stepLabelDone,
                  active && styles.stepLabelActive,
                ]}
              >
                {s.label}
              </Text>
            </View>
          </Fragment>
        );
      })}
    </View>
  );
}

const TRUCK = 16;

/** Loading → Delivered track with a small truck easing along it — the
 *  only motion on the card. Runs on the UI thread (Reanimated), loops
 *  every 2.6s, and stops (truck parked mid-way) under Reduce Motion. */
function TruckConnector({ testID }: { testID?: string }) {
  const reduce = useReducedMotion();
  const [w, setW] = useState(0);
  const p = useSharedValue(reduce ? 0.5 : 0);
  useEffect(() => {
    if (reduce || w === 0) return;
    p.value = 0;
    p.value = withRepeat(
      withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.cubic) }),
      -1,
      false,
    );
    return () => cancelAnimation(p);
  }, [reduce, w, p]);
  const fill = useAnimatedStyle(() => ({ width: p.value * w }));
  const truck = useAnimatedStyle(() => ({
    transform: [{ translateX: p.value * Math.max(0, w - TRUCK) }],
  }));
  return (
    <View
      testID={testID}
      style={[styles.connector, styles.connectorDriver, styles.truckTrack]}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
    >
      <Animated.View style={[styles.truckFill, fill]} />
      <Animated.View style={[styles.truck, truck]}>
        <Ionicons name="bus" size={11} color={colors.brand} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapDriver: { alignItems: "flex-start", marginTop: spacing.xs },
  stepDriver: { width: 56, alignItems: "center", gap: 4 },
  stepLabelDriver: { fontSize: 11.5, textAlign: "center" },
  connectorDriver: { marginHorizontal: -14, marginTop: 6 },
  truckTrack: { overflow: "visible", justifyContent: "center" },
  truckFill: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 1,
    backgroundColor: colors.brand,
  },
  truck: {
    position: "absolute",
    left: 0,
    top: -7,
    width: TRUCK,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  wrap: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 2,
    marginBottom: spacing.sm,
  },
  step: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  dot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  dotDone: {
    backgroundColor: colors.success,
    borderColor: colors.success,
  },
  // Current step = Tipper-Yellow ring ("happening now").
  dotActive: {
    backgroundColor: colors.surface,
    borderColor: colors.accent,
  },
  dotActiveInner: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.accent,
  },
  stepLabel: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.muted,
    letterSpacing: 0.2,
  },
  dotPending: { borderColor: colors.warning },
  dotPendingInner: { backgroundColor: colors.warning },
  stepLabelPending: { color: colors.warningStrong, fontWeight: "700" },
  stepLabelDone: {
    color: colors.success,
    fontWeight: "700",
  },
  stepLabelActive: {
    color: colors.onSurface,
    fontWeight: "800",
  },
  connector: {
    flex: 1,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.border,
    marginHorizontal: 6,
  },
  connectorDone: {
    backgroundColor: colors.success,
  },
});
