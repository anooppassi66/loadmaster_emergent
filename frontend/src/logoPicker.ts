import { Platform } from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import { withNativePickerSuspension } from "./AppLock";

/**
 * Pick a square business-logo image (gallery or camera) and return a
 * compressed 256×256 JPEG data-URL small enough to store in Mongo and
 * render on login/home/PDF surfaces. Shared by Business Settings and the
 * Profile "Edit Business Profile" section. Returns undefined when the
 * user cancels or denies the permission prompt.
 */
export async function pickAndCompressLogo(
  fromCamera = false,
): Promise<string | undefined> {
  const WEB_MAX_KB = 400;
  if (Platform.OS === "web") {
    // Suspend App Lock for the whole picker session — the mobile
    // browser hides the tab while its camera/file UI is open (same fix
    // as BillPhotoField). The promise resolves only after the file is
    // processed or the picker is dismissed.
    return withNativePickerSuspension(
      () =>
        new Promise((resolve) => {
          const input = document.createElement("input");
          input.type = "file";
          input.accept = "image/*";
          // Mobile browsers open the camera when `capture` is set.
          if (fromCamera) input.setAttribute("capture", "environment");
          // `handled` guards the focus fallback from resolving while a
          // file is mid-processing — the chosen photo must never be
          // dropped because the fallback fired first.
          let handled = false;
          input.addEventListener("cancel", () => {
            if (!handled) resolve(undefined);
          });
          const onFocusFallback = () => {
            setTimeout(() => {
              if (!handled) resolve(undefined);
            }, 1500);
            window.removeEventListener("focus", onFocusFallback);
          };
          window.addEventListener("focus", onFocusFallback);
          input.onchange = async (e: any) => {
            handled = true;
            const file: File | undefined = e.target.files?.[0];
            if (!file) return resolve(undefined);
        // Compress on the web too via a canvas
        const url = URL.createObjectURL(file);
        const img = new (window as any).Image();
        img.onload = () => {
          // Keep the logo's own shape (no square letterbox → no white
          // bands) at up to 800px on the long side so PDFs stay sharp.
          const MAX = 800;
          const ratio = Math.min(1, MAX / Math.max(img.width, img.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(img.width * ratio);
          canvas.height = Math.round(img.height * ratio);
          const ctx = canvas.getContext("2d")!;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          let quality = 0.9;
          let dataUri = canvas.toDataURL("image/jpeg", quality);
          // Progressively lower quality until under threshold
          while (dataUri.length / 1024 > WEB_MAX_KB && quality > 0.35) {
            quality -= 0.1;
            dataUri = canvas.toDataURL("image/jpeg", quality);
          }
          URL.revokeObjectURL(url);
          resolve(dataUri);
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          resolve(undefined);
        };
            img.src = url;
          };
          input.click();
        }),
    );
  }
  return await withNativePickerSuspension(async () => {
    const perm = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return undefined;
    const res = fromCamera
      ? await ImagePicker.launchCameraAsync({ quality: 0.7 })
      : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          quality: 0.7,
        });
    if (res.canceled) return undefined;
    const asset = res.assets?.[0];
    if (!asset?.uri) return undefined;
    // Keep the logo's shape (was forced to a 256×256 square → stretched /
    // white bands) and resolution up to 800px wide so the PDF stays sharp.
    const w = asset.width || 800;
    const out = await ImageManipulator.manipulateAsync(
      asset.uri,
      w > 800 ? [{ resize: { width: 800 } }] : [],
      {
        compress: 0.85,
        format: ImageManipulator.SaveFormat.JPEG,
        base64: true,
      },
    );
    return out.base64 ? `data:image/jpeg;base64,${out.base64}` : undefined;
  });
}
