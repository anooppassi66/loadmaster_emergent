import React from "react";
import { Platform, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { WebView } from "react-native-webview";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { DocPreviewFrame, fitHtmlToScreen, zoomableWebViewProps } from "./DocPreviewFrame";
import { useSafeAreaInsets } from "./safeArea";
import { colors, spacing } from "./theme";
import { Button } from "./ui";

/** Full-screen statement preview with Download PDF + WhatsApp — the same
 *  HTML that gets downloaded/shared, so what you see is what is sent. */
export function StatementPreview({
  visible,
  html,
  title,
  busy,
  onClose,
  onDownload,
  onWhatsApp,
}: {
  visible: boolean;
  html: string;
  title: string;
  busy: "pdf" | "wa" | null;
  onClose: () => void;
  onDownload: () => void;
  onWhatsApp: () => void;
}) {
  const insets = useSafeAreaInsets();
  const winW = useWindowDimensions().width;
  return (
    <Modal statusBarTranslucent navigationBarTranslucent animationType="slide" visible={visible} onRequestClose={onClose} presentationStyle="fullScreen">
      <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary, paddingTop: insets.top }} testID="statement-preview">
        <View style={styles.head}>
          <Pressable testID="statement-preview-back" onPress={onClose} hitSlop={8} style={styles.back} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={colors.onSurface} />
          </Pressable>
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
          <View style={{ width: 40 }} />
        </View>
        {Platform.OS === "web" ? (
          (<DocPreviewFrame html={html} title="Statement Preview" />) as any
        ) : (
          <WebView originWhitelist={["*"]} source={{ html: fitHtmlToScreen(html, winW) }} {...zoomableWebViewProps} style={{ flex: 1, backgroundColor: "#FFFFFF" }} />
        )}
        <View style={[styles.foot, { paddingBottom: insets.bottom + spacing.sm }]}>
          <View style={{ flex: 1 }}>
            <Button testID="statement-preview-whatsapp" variant="secondary" label={busy === "wa" ? "Preparing…" : "WhatsApp"} onPress={onWhatsApp} disabled={!!busy} fullWidth />
          </View>
          <View style={{ flex: 1 }}>
            <Button testID="statement-preview-download" label={busy === "pdf" ? "Preparing…" : "Download PDF"} onPress={onDownload} disabled={!!busy} fullWidth />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.md, paddingVertical: spacing.sm, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  back: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, textAlign: "center", fontSize: 14, fontWeight: "700", color: colors.onSurface, paddingHorizontal: spacing.sm },
  foot: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
});
