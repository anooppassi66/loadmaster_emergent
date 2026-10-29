# Helper: map rendered Ionicons glyphs (web) back to icon names for a container selector
import json
GLYPHS = json.load(open('/app/frontend/node_modules/@react-native-vector-icons/ionicons/glyphmaps/Ionicons.json'))
REV = {v: k for k, v in GLYPHS.items()}

JS = """(sel) => {
  const root = sel ? document.querySelector(sel) : document.body;
  if (!root) return null;
  const out = [];
  root.querySelectorAll('*').forEach(e => {
    if (e.children.length) return;
    const ff = getComputedStyle(e).fontFamily || '';
    if (!/ionicons/i.test(ff)) return;
    const t = e.textContent || '';
    if (t.length) out.push(t.codePointAt(0));
  });
  return out;
}"""


async def icon_names(page, sel=None):
    cps = await page.evaluate(JS, sel)
    if cps is None:
        return None
    return [REV.get(c, hex(c)) for c in cps]
