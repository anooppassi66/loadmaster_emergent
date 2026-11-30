import React, { useState } from "react";
import { useRouter } from "expo-router";
import { Linking } from "react-native";
import { ActionSheet } from "./ActionSheet";
import { ConfirmPopup } from "./ActionPopup";
import { deleteCustomer, updateCustomer } from "./store";
import type { CustomerBalance } from "./store";
import { useToast } from "./Toast";

/** Three-dot menu for a customer card — shared by the Customers tab and
 *  the Home page so both offer the same actions. */
export function CustomerRowMenu({
  row,
  onClose,
  onChanged,
  isSupervisor,
  testIDPrefix = "customer",
}: {
  row?: CustomerBalance;
  onClose: () => void;
  onChanged: () => void | Promise<void>;
  isSupervisor: boolean;
  testIDPrefix?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [confirmDel, setConfirmDel] = useState<CustomerBalance | undefined>();
  const p = testIDPrefix;

  return (
    <>
      <ActionSheet
        testID={`${p}-row-sheet`}
        visible={!!row}
        onClose={onClose}
        title={row?.customer.name}
        subtitle={row?.customer.phone || undefined}
        actions={[
          {
            key: "open",
            label: "Open Ledger",
            icon: "▤",
            tone: "brand",
            testID: `${p}-open-ledger`,
            onPress: () => row && router.push(`/customer/${row.customer.id}`),
          },
          {
            key: "profile",
            label: "View Profile",
            ionicon: "person-circle-outline",
            tone: "brand",
            testID: `${p}-view-profile`,
            onPress: () => row && router.push(`/customer-profile?id=${row.customer.id}` as any),
          },
          ...(row?.customer.phone
            ? [
                {
                  key: "call",
                  label: "Call Customer",
                  ionicon: "call-outline",
                  tone: "success" as const,
                  testID: `${p}-call`,
                  onPress: () => Linking.openURL(`tel:${row.customer.phone}`).catch(() => {}),
                },
              ]
            : []),
          {
            key: "followup",
            label: row?.customer.followUp ? "Clear Follow-up Flag" : "Mark for Follow-up",
            icon: row?.customer.followUp ? "☆" : "★",
            tone: row?.customer.followUp ? "default" : "brand",
            testID: `${p}-toggle-followup`,
            onPress: async () => {
              if (!row) return;
              const c = row.customer;
              if (c.followUp) {
                // Already flagged → clear silently
                await updateCustomer(c.id, { followUp: false, followUpAt: null, followUpNote: "" });
                await onChanged();
              } else {
                // Not flagged → open ledger with the follow-up modal auto-opened
                router.push(`/customer/${c.id}?openFollowUp=1`);
              }
            },
          },
          ...(!isSupervisor
            ? [
                {
                  key: "edit",
                  label: "Edit Customer",
                  icon: "✎",
                  tone: "brand" as const,
                  testID: `${p}-edit`,
                  onPress: () => row && router.push(`/add-customer?editId=${row.customer.id}`),
                },
                {
                  key: "delete",
                  label: "Remove Customer",
                  icon: "🗑",
                  tone: "danger" as const,
                  testID: `${p}-remove`,
                  onPress: () => setConfirmDel(row),
                },
              ]
            : []),
        ]}
      />

      <ConfirmPopup
        testID={`${p}-confirm-delete`}
        visible={!!confirmDel}
        onClose={() => setConfirmDel(undefined)}
        title={`Remove ${confirmDel?.customer.name?.trim() || "customer"}?`}
        subtitle="This removes the customer along with every trip and payment. This cannot be undone."
        actions={[
          {
            key: "confirm",
            label: "Remove",
            icon: "🗑",
            tone: "danger",
            testID: `${p}-confirm-delete-btn`,
            onPress: async () => {
              if (!confirmDel) return;
              await deleteCustomer(confirmDel.customer.id);
              toast.success("Customer deleted.");
              await onChanged();
            },
          },
        ]}
      />
    </>
  );
}
