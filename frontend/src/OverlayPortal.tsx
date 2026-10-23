import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { StyleSheet, View } from "react-native";

/**
 * App-wide overlay layering (Jun 2026).
 *
 * Toasts and appAlert popups used to render at the app root, so whenever a
 * bottom sheet / popup (an RN <Modal>) was open they showed BEHIND it
 * (web: trapped in #root's stacking context, iOS: root can't present over
 * an already presented modal). Now:
 *  - every <Modal> in the app (via ./AppModal) mounts an <OverlayOutlet/>
 *  - global hosts register their content with <PortalNode name=…/>
 *  - each node renders ONLY inside the top-most open outlet, so it is
 *    always drawn on top of whichever popup is currently active.
 */

type Outlet = { id: number; depth: number; exclude: string[] };

let seq = 0;
let version = 0;
let outlets: Outlet[] = [];
const nodes = new Map<string, React.ReactNode>();
const listeners = new Set<() => void>();

function emit() {
  version++;
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
const getVersion = () => version;

/** Top-most outlet that may host `name` — deepest modal first, then latest. */
function topOutletFor(name: string): number | undefined {
  let best: Outlet | undefined;
  for (const o of outlets) {
    if (o.exclude.includes(name)) continue;
    if (!best || o.depth >= best.depth) best = o;
  }
  return best?.id;
}

/** Nesting depth of the current modal + names of portal nodes we are inside. */
const LayerCtx = createContext<{ depth: number; inside: string[] }>({
  depth: 0,
  inside: [],
});
export const useOverlayLayer = () => useContext(LayerCtx);
export const OverlayLayerProvider = LayerCtx.Provider;

export function OverlayOutlet() {
  const { depth, inside } = useContext(LayerCtx);
  const idRef = useRef(0);
  if (!idRef.current) idRef.current = ++seq;
  const id = idRef.current;
  useEffect(() => {
    outlets.push({ id, depth, exclude: inside });
    emit();
    return () => {
      outlets = outlets.filter((o) => o.id !== id);
      emit();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useSyncExternalStore(subscribe, getVersion, getVersion);

  const mine: [string, React.ReactNode][] = [];
  nodes.forEach((node, name) => {
    if (node != null && topOutletFor(name) === id) mine.push([name, node]);
  });
  if (!mine.length) return null;
  return (
    <View pointerEvents="box-none" style={styles.layer}>
      {mine.map(([name, node]) => (
        <LayerCtx.Provider
          key={name}
          value={{ depth, inside: [...inside, name] }}
        >
          {node}
        </LayerCtx.Provider>
      ))}
    </View>
  );
}

/** Renders `children` inside the top-most open outlet instead of here. */
export function PortalNode({
  name,
  children,
}: {
  name: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    nodes.set(name, children);
    emit();
  });
  useEffect(
    () => () => {
      nodes.delete(name);
      emit();
    },
    [name],
  );
  return null;
}

const styles = StyleSheet.create({
  layer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 99999,
    elevation: 99999,
  },
});
