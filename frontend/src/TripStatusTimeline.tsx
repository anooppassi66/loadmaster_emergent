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

import { Fragment } from "react";
import {
  StyleSheet,
  View,
} from "react-native";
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

export function TripStatusTimeline({
  status,
  testID,
  variant = "default",
}: {
  status?: Trip["status"];
  testID?: string;
  /** "driver" renders Assigned → Loading → Delivered → Approved and keeps
   *  the full green bar on approved (published) trips. Default is the
   *  admin/supervisor 3-step Loading → Completed → Draft view. */
  variant?: "default" | "driver";
}) {
  const st = status || "new";

  if (variant === "driver") {
    if (st === "cancelled") return null;
    // new=assigned done; loading=loading done; completed/draft=delivered
    // done (waiting on admin); published=everything done.
    const doneCount =
      st === "new"
        ? 1
        : st === "loading"
          ? 2
          : st === "published"
            ? 4
            : 3; // completed | draft
    return (
      <View style={styles.wrap} testID={testID}>
        {DRIVER_STEPS.map((s, i) => {
          const done = i < doneCount;
          const active = i === doneCount;
          return (
            <Fragment key={s.key}>
              {i > 0 ? (
                <View
                  style={[
                    styles.connector,
                    i <= doneCount && styles.connectorDone,
                  ]}
                />
              ) : null}
              <View
                style={styles.step}
                testID={testID ? `${testID}-${s.key}` : undefined}
              >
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

const styles = StyleSheet.create({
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
  dotActive: {
    backgroundColor: colors.surface,
    borderColor: colors.brandPrimary,
  },
  dotActiveInner: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.brandPrimary,
  },
  stepLabel: {
    fontSize: 10,
    fontWeight: "600",
    color: colors.muted,
    letterSpacing: 0.2,
  },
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
