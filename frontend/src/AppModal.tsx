import React from "react";
import { Modal as RNModal, Platform, type ModalProps } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import {
  OverlayLayerProvider,
  OverlayOutlet,
  useOverlayLayer,
} from "./OverlayPortal";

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
  return (
    <RNModal {...props}>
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
        {props.visible !== false ? <OverlayOutlet /> : null}
      </OverlayLayerProvider>
    </RNModal>
  );
}
