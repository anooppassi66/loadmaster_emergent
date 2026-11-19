// Maps the legacy emoji glyphs used in sheet/dropdown options to the
// app's single outline icon style (Ionicons), so every option list shows
// the same clean line icons instead of colourful emojis.
const MAP: Record<string, string> = {
  "👤": "person-outline",
  "📦": "cube-outline",
  "🚚": "bus-outline",
  "🚛": "bus-outline",
  "🧑‍✈️": "id-card-outline",
  "♻️": "refresh-outline",
  "↺": "refresh-outline",
  "⏳": "hourglass-outline",
  "🗑": "trash-outline",
  "🧾": "receipt-outline",
  "✅": "checkmark-circle-outline",
  "📅": "calendar-outline",
  "🗓": "calendar-number-outline",
  "⚖️": "scale-outline",
  "🟥": "arrow-down-circle-outline",
  "🟩": "arrow-up-circle-outline",
  "⚪️": "ellipse-outline",
  "⭐": "star-outline",
  "🆕": "sparkles-outline",
  "⚠️": "warning-outline",
  "📷": "camera-outline",
  "📸": "images-outline",
  "🖼️": "image-outline",
  "⇪": "share-outline",
  "✎": "create-outline",
  "✏️": "create-outline",
  "📜": "document-text-outline",
  "📈": "trending-up-outline",
  "📉": "trending-down-outline",
  "🅿️": "pause-circle-outline",
  "🏗️": "construct-outline",
  "🏢": "business-outline",
  "🔑": "key-outline",
  "🌅": "sunny-outline",
  "▤": "list-outline",
};

/** Ionicons outline name for a legacy emoji (or the name itself if it already is one). */
export function emojiToIonicon(icon: string): string {
  return MAP[icon] || (/^[a-z-]+$/.test(icon) ? icon : "ellipse-outline");
}
