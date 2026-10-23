import React from "react";
import { Modal as RNModal, type ModalProps } from "react-native";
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
export function Modal({ children, ...props }: ModalProps) {
  const layer = useOverlayLayer();
  return (
    <RNModal {...props}>
      <OverlayLayerProvider
        value={{ depth: layer.depth + 1, inside: layer.inside }}
      >
        {children}
        {props.visible !== false ? <OverlayOutlet /> : null}
      </OverlayLayerProvider>
    </RNModal>
  );
}
