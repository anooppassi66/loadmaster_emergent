import { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, radius } from "./theme";

/** Native preview: the document HTML is laid out at a fixed desktop width
 *  (viewport width=820 / 760 / 720, initial-scale=1). Rewrite the viewport
 *  so the page OPENS fit to the phone width (whole page visible) while
 *  two-finger pinch zoom stays enabled (up to 5×). Display-only — the PDF /
 *  print HTML is untouched. */
export function fitHtmlToScreen(html: string, screenW: number): string {
  const m = html.match(/<meta name="viewport" content="width=(\d+)[^"]*"\s*\/?>/);
  if (!m) return html;
  const docW = Number(m[1]) || 820;
  const scale = Math.min(1, Math.max(0.2, +(screenW / docW).toFixed(3)));
  return html.replace(
    m[0],
    `<meta name="viewport" content="width=${docW}, initial-scale=${scale}, minimum-scale=${scale}, maximum-scale=5, user-scalable=yes"/>`,
  );
}

/** Props for native <WebView> previews: Android pinch zoom without the
 *  old on-screen +/- zoom controls. */
export const zoomableWebViewProps = {
  scalesPageToFit: true,
  setBuiltInZoomControls: true,
  setDisplayZoomControls: false,
  showsHorizontalScrollIndicator: false,
} as const;

/** Script injected into the web iframe: two-finger pinch (and Ctrl + wheel)
 *  zoom between fit and 5×, anchored at the fingers. */
function zoomScript() {
  return `<script>(function(){
var R=document.documentElement,fit=1,z=1;
R.style.width=window.innerWidth+'px';
function cl(v){return Math.max(fit,Math.min(fit*5,v));}
function apply(nz,cx,cy){var old=z;z=cl(nz);var r=z/old;var sx=window.scrollX,sy=window.scrollY;
R.style.zoom=z;if(cx!=null){window.scrollTo((sx+cx)*r-cx,(sy+cy)*r-cy);}}
window.__zoomBy=function(f){apply(z*f,window.innerWidth/2,window.innerHeight/2);};
window.__zoomFit=function(){apply(fit);window.scrollTo(0,0);};
function d(t){var x=t[0].clientX-t[1].clientX,y=t[0].clientY-t[1].clientY;return Math.sqrt(x*x+y*y);}
var d0=0,z0=1;
document.addEventListener('touchstart',function(e){if(e.touches.length===2){d0=d(e.touches);z0=z;}},{passive:true});
document.addEventListener('touchmove',function(e){if(e.touches.length===2&&d0){e.preventDefault();
var cx=(e.touches[0].clientX+e.touches[1].clientX)/2,cy=(e.touches[0].clientY+e.touches[1].clientY)/2;
apply(z0*d(e.touches)/d0,cx,cy);}},{passive:false});
document.addEventListener('touchend',function(e){if(e.touches.length<2)d0=0;},{passive:true});
document.addEventListener('wheel',function(e){if(e.ctrlKey){e.preventDefault();apply(z*(e.deltaY<0?1.1:0.9),e.clientX,e.clientY);}},{passive:false});
})();</script>`;
}

function withZoom(html: string) {
  const s = zoomScript();
  return html.includes("</body>") ? html.replace("</body>", `${s}</body>`) : html + s;
}

/** Web-only document preview: opens fit to page, pinch / Ctrl+wheel /
 *  buttons zoom in and out. Same HTML as the PDF — design untouched. */
export function DocPreviewFrame({
  html,
  docWidth = 720,
  title = "Document Preview",
  hideZoom = false,
}: {
  html: string;
  docWidth?: number;
  title?: string;
  hideZoom?: boolean;
}) {
  const frame = useRef<any>(null);
  const [scale, setScale] = useState(1);
  const ro = useRef<any>(null);
  const measure = (node: any) => {
    ro.current?.disconnect?.();
    if (!node) return;
    const apply = () => setScale(Math.min(1, (node.clientWidth || 390) / docWidth));
    apply();
    const RO: any = (globalThis as any).ResizeObserver;
    if (RO) {
      ro.current = new RO(apply);
      ro.current.observe(node);
    }
  };
  const call = (fn: string, arg?: number) => {
    const w = frame.current?.contentWindow;
    if (w && typeof w[fn] === "function") w[fn](arg);
  };
  return (
    <View style={s.wrap}>
      {/* The iframe keeps the document's own layout width (so the A4 design
          never reflows) and is scaled down to fit; zoom happens inside it. */}
      {/* @ts-ignore -- web div */}
      <div ref={measure} style={{ flex: 1, width: "100%", height: "100%", overflow: "hidden", background: "#ffffff" }}>
        {/* @ts-ignore -- iframe on web */}
        <iframe
          ref={frame}
          srcDoc={withZoom(html)}
          title={title}
          style={{
            width: docWidth,
            height: `${100 / scale}%`,
            border: "none",
            background: "#ffffff",
            transform: `scale(${scale})`,
            transformOrigin: "top left",
          }}
        />
      </div>
      {hideZoom ? null : <View style={s.zoomBar}>
        <Pressable testID="doc-zoom-out" onPress={() => call("__zoomBy", 1 / 1.25)} style={s.zoomBtn} accessibilityLabel="Zoom out">
          <Ionicons name="remove" size={20} color={colors.onSurface} />
        </Pressable>
        <Pressable testID="doc-zoom-fit" onPress={() => call("__zoomFit")} style={s.zoomBtn} accessibilityLabel="Fit page">
          <Text style={s.fitText}>Fit</Text>
        </Pressable>
        <Pressable testID="doc-zoom-in" onPress={() => call("__zoomBy", 1.25)} style={s.zoomBtn} accessibilityLabel="Zoom in">
          <Ionicons name="add" size={20} color={colors.onSurface} />
        </Pressable>
      </View>}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: "#FFFFFF" },
  zoomBar: {
    position: "absolute",
    left: 12,
    bottom: 12,
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: "hidden",
  },
  zoomBtn: { width: 44, height: 40, alignItems: "center", justifyContent: "center" },
  fitText: { fontSize: 12, fontWeight: "800", color: colors.onSurface },
});
