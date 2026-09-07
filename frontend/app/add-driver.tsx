import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  addDriver,
  deleteDriver,
  getDriver,
  listDrivers,
  updateDriver,
} from "../src/store";
import type { Driver } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { Button, Field } from "../src/ui";
import { useToast } from "../src/Toast";

export default function AddDriverScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const params = useLocalSearchParams<{ editId?: string }>();
  const editing = !!params.editId;
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [salary, setSalary] = useState("");
  const [items, setItems] = useState<Driver[]>([]);
  const [errors, setErrors] = useState<{
    name?: string;
    phone?: string;
    salary?: string;
  }>({});

  const load = useCallback(async () => {
    setItems(await listDrivers());
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Preload driver data in edit mode
  useEffect(() => {
    (async () => {
      if (!params.editId) return;
      const d = await getDriver(params.editId);
      if (d) {
        setName(d.name || "");
        setPhone(d.phone || "");
        setSalary(
          typeof d.monthlySalary === "number" && d.monthlySalary > 0
            ? String(d.monthlySalary)
            : "",
        );
      }
    })();
  }, [params.editId]);

  const onSave = async () => {
    const e: { name?: string; phone?: string; salary?: string } = {};
    if (!name.trim()) e.name = "Driver name is required";
    if (phone && !/^\d{10}$/.test(phone))
      e.phone = "Phone must be exactly 10 digits";
    if (salary && isNaN(Number(salary)))
      e.salary = "Salary must be a number";
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    const salaryNum = salary ? Number(salary) : undefined;
    if (editing && params.editId) {
      await updateDriver(params.editId, {
        name,
        phone,
        monthlySalary: salaryNum,
      });
      toast.success("Driver updated");
      router.back();
      return;
    }
    await addDriver({ name, phone, monthlySalary: salaryNum });
    toast.success("Driver added successfully");
    setName("");
    setPhone("");
    setSalary("");
    load();
  };

  const onDelete = async (id: string) => {
    await deleteDriver(id);
    load();
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={editing ? "Edit Driver" : "Drivers"}
        subtitle={editing ? "Update driver details" : "Manage your drivers"}
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: 120 }}
          keyboardShouldPersistTaps="handled"
        >
          <Field
            testID="add-driver-name"
            label="Driver Name"
            placeholder="Enter driver name"
            value={name}
            onChangeText={(t) => {
              setName(t);
              if (errors.name) setErrors((p) => ({ ...p, name: undefined }));
            }}
            autoFocus
            error={errors.name}
          />
          <Field
            testID="add-driver-phone"
            label="Phone (optional)"
            placeholder="10-digit mobile number"
            value={phone}
            onChangeText={(t) => {
              setPhone(t.replace(/\D/g, "").slice(0, 10));
              if (errors.phone) setErrors((p) => ({ ...p, phone: undefined }));
            }}
            keyboardType="phone-pad"
            maxLength={10}
            mono
            error={errors.phone}
          />
          <Field
            testID="add-driver-salary"
            label="Monthly Salary (₹, optional)"
            placeholder="e.g. 15000"
            value={salary}
            onChangeText={(t) => {
              setSalary(t.replace(/[^\d]/g, ""));
              if (errors.salary)
                setErrors((p) => ({ ...p, salary: undefined }));
            }}
            keyboardType="numeric"
            mono
            error={errors.salary}
          />
          <Button
            testID="add-driver-save"
            label={editing ? "Save Changes" : "+ Add Driver"}
            onPress={onSave}
            variant="secondary"
            fullWidth
          />

          {!editing && (
            <>
              <Text style={styles.section}>SAVED DRIVERS ({items.length})</Text>
              {items.length === 0 ? (
                <Text style={styles.emptyText}>No drivers yet</Text>
              ) : (
                items.map((d) => (
                  <View
                    key={d.id}
                    style={styles.row}
                    testID={`driver-row-${d.id}`}
                  >
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>
                        {d.name.charAt(0).toUpperCase()}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowName}>{d.name}</Text>
                      <View style={styles.metaRow}>
                        {d.phone ? (
                          <Text style={styles.rowPhone}>📞 {d.phone}</Text>
                        ) : null}
                        {typeof d.monthlySalary === "number" &&
                        d.monthlySalary > 0 ? (
                          <Text style={styles.rowSalary}>
                            ₹{d.monthlySalary.toLocaleString("en-IN")}/mo
                          </Text>
                        ) : null}
                      </View>
                    </View>
                    <Pressable
                      testID={`driver-delete-${d.id}`}
                      onPress={() => onDelete(d.id)}
                      style={styles.delBtn}
                    >
                      <Text style={styles.delBtnText}>Remove</Text>
                    </Pressable>
                  </View>
                ))
              )}
            </>
          )}
        </ScrollView>
        <View
          style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}
        >
          <Button
            testID="add-driver-done"
            label="Done"
            onPress={() => router.back()}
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
  section: {
    color: colors.muted,
    fontWeight: "800",
    fontSize: 11,
    letterSpacing: 0.8,
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
  },
  emptyText: {
    color: colors.muted,
    textAlign: "center",
    padding: spacing.lg,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    marginBottom: spacing.sm,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.brandSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: colors.onBrandSecondary, fontWeight: "800" },
  rowName: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 2,
    flexWrap: "wrap",
  },
  rowPhone: { fontSize: 12, color: colors.muted },
  rowSalary: {
    fontSize: 12,
    fontFamily: monoFont,
    color: colors.brandPrimary,
    fontWeight: "800",
  },
  delBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.errorBg,
  },
  delBtnText: { color: colors.error, fontWeight: "700", fontSize: 12 },
});
