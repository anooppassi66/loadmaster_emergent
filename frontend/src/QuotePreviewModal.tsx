import { Platform, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { WebView } from "react-native-webview";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { DocPreviewFrame, fitHtmlToScreen, zoomableWebViewProps } from "./DocPreviewFrame";
import { PreviewFooterActions } from "./PreviewFooterActions";
import { useSafeAreaInsets } from "./safeArea";
import { colors, spacing } from "./theme";

/** In-app PDF preview of the quote on the form (no save needed), with a
 *  Share on WhatsApp footer — same look as the Quotations list preview. */
export function QuotePreviewModal({
  html,
  title,
  onClose,
  onShare,
}: {
  html: string | null;
  title: string;
  onClose: () => void;
  onShare: () => void | Promise<void>;
}) {
  const insets = useSafeAreaInsets();
  const winW = useWindowDimensions().width;
  return (
    <Modal
      statusBarTranslucent
      navigationBarTranslucent
      animationType="slide"
      visible={!!html}
      onRequestClose={onClose}
      presentationStyle="fullScreen"
    >
      <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary, paddingTop: insets.top }}>
        <View style={s.head}>
          <Pressable
            testID="quote-preview-close"
            onPress={onClose}
            hitSlop={12}
            style={s.close}
            accessibilityRole="button"
            accessibilityLabel="Close preview"
          >
            <Ionicons name="close" size={22} color={colors.onSurface} />
          </Pressable>
          <Text style={s.title} numberOfLines={1}>{title}</Text>
          <View style={{ width: 44 }} />
        </View>
        {html ? (
          Platform.OS === "web" ? (
            (<DocPreviewFrame html={html} />) as any
          ) : (
            <WebView
              originWhitelist={["*"]}
              source={{ html: fitHtmlToScreen(html, winW) }}
              {...zoomableWebViewProps}
              style={{ flex: 1, backgroundColor: "#FFFFFF" }}
            />
          )
        ) : null}
        <PreviewFooterActions bottomInset={insets.bottom} onShare={onShare} label="Share on WhatsApp" />
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 56,
    zIndex: 2,
    elevation: 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    backgroundColor: colors.surface,
  },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceTertiary,
  },
  title: { fontSize: 15, fontWeight: "900", color: colors.onSurface, letterSpacing: -0.2 },
});
