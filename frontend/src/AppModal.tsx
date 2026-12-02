import React from "react";
import { Modal as RNModal, Platform, type ModalProps } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import {
  OverlayLayerProvider,
  OverlayOutlet,
  useOverlayLayer,
} from "./OverlayPortal";
import { useIsEdgeToEdge } from "./useBottomGuard";
import { useAppLocked } from "./appLockState";

/**
 * Drop-in replacement for react-native's <Modal>. Adds an overlay outlet
 * so toasts / alert popups raised while this modal is open are drawn on
 * top of it instead of behind it. Use this everywhere instead of RN Modal.
 */
export function Modal({
  children,
  avoidKeyboard,
  ...props
}: ModalProps & {
  /** Lift the modal content above the on-screen keyboard (forms/popups with inputs). */
  avoidKeyboard?: boolean;
}) {
  const layer = useOverlayLayer();
  // PIN lock up → every modal/sheet hides (comes back after unlock, the
  // parent's `visible` prop is untouched).
  const appLocked = useAppLocked();
  // Letterboxed shell (some Expo Go devices: system bars sit OUTSIDE the
  // app view, insets report 0). A translucent modal would still draw
  // under the camera cut-out / nav bar there with nothing padding it, so
  // keep the modal inside the bars instead — 0 insets are then correct.
  const edge = useIsEdgeToEdge();
  const fixed =
    Platform.OS === "android" && !edge
      ? { ...props, statusBarTranslucent: false, navigationBarTranslucent: false }
      : props;
  return (
    <RNModal {...fixed} visible={fixed.visible !== false && !appLocked}>
      <OverlayLayerProvider
        value={{ depth: layer.depth + 1, inside: layer.inside }}
      >
        {avoidKeyboard ? (
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            style={{ flex: 1 }}
          >
            {children}
          </KeyboardAvoidingView>
        ) : (
          children
        )}
        {props.visible !== false && !appLocked ? <OverlayOutlet /> : null}
      </OverlayLayerProvider>
    </RNModal>
  );
}
