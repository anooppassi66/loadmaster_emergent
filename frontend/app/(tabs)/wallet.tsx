import { Redirect } from "expo-router";
import { View, ActivityIndicator, StyleSheet } from "react-native";
import { useAuth } from "../../src/auth";
import { colors } from "../../src/theme";

/**
 * Supervisor-only bottom-tab shortcut that immediately routes the
 * current supervisor into their own advance/expense ledger page at
 * /supervisor-balance/{me.id}. Kept as a tiny redirect so the tab bar
 * stays reactive to auth state and we don't duplicate the ledger UI.
 */
export default function WalletTabScreen() {
  const { user } = useAuth();

  if (!user) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.brandPrimary} />
      </View>
    );
  }
  // Only supervisors reach this tab (BottomTabBar gates it), but as a
  // guard we fall back to Trips for any other role that somehow lands
  // here so we never render a broken /supervisor-balance/{admin-id}.
  if (user.role !== "supervisor") {
    return <Redirect href="/(tabs)/trips" />;
  }
  return <Redirect href={`/supervisor-balance/${user.id}`} />;
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background,
  },
});
