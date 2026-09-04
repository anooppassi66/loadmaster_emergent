import { useRouter } from "expo-router";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { addCustomer } from "../src/store";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, spacing } from "../src/theme";
import { Button, Field } from "../src/ui";

export default function AddCustomerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const onSave = async () => {
    if (!name.trim()) {
      setError("Customer name is required");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await addCustomer({ name, phone });
      router.back();
    } catch (e: any) {
      setError(e?.message || "Failed to save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader title="New Customer" subtitle="Add a new client" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: 120 }}
          keyboardShouldPersistTaps="handled"
        >
          <Field
            testID="add-customer-name"
            label="Customer Name"
            placeholder="e.g. Skyline Builders"
            value={name}
            onChangeText={setName}
            autoFocus
          />
          <Field
            testID="add-customer-phone"
            label="Phone Number"
            placeholder="e.g. 9704301743"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            mono
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}>
          <Button
            testID="add-customer-save"
            label={saving ? "Saving..." : "Save Customer"}
            onPress={onSave}
            disabled={saving}
            fullWidth
          />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: {
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
  },
  error: { color: colors.error, marginTop: spacing.sm },
});
