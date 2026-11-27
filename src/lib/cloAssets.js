// CLO3D-specific product fields: what kind of file it is, a CLO-SET 3D
// preview link, graded sizes, colourways and linked add-ons (tech pack, DXF).
// Form posts arrive as multipart strings, so every parser accepts strings.

const ASSET_TYPES = ["garment", "fabric", "trim", "pose", "render", "block", "addon"];
const ADDON_KINDS = ["", "techpack", "dxf"];
const MAX_SIZES = 15;
const MAX_COLORWAYS = 24;
const MAX_ADDONS = 6;

function bad(message) {
  const e = new Error(message);
  e.status = 400;
  return e;
}

function parseAssetType(v) {
  if (v === undefined) return undefined;
  const t = String(v).trim().toLowerCase();
  if (!t) return "garment";
  if (!ASSET_TYPES.includes(t)) throw bad(`Product type must be one of: ${ASSET_TYPES.join(", ")}.`);
  return t;
}

function parseAddOnKind(v) {
  if (v === undefined) return undefined;
  const k = String(v).trim().toLowerCase();
  if (!ADDON_KINDS.includes(k)) throw bad("Add-on kind must be techpack or dxf.");
  return k;
}

/** CLO-SET share/viewer links only (https, *.clo-set.com). Empty string clears it. */
function parseClosetUrl(v) {
  if (v === undefined) return undefined;
  const s = String(v).trim();
  if (!s) return "";
  let u;
  try { u = new URL(s); } catch { throw bad("The CLO-SET link isn't a valid web address."); }
  if (u.protocol !== "https:" || !/(^|\.)clo-set\.com$/i.test(u.hostname)) {
    throw bad("The CLO-SET link must be a https://…clo-set.com address.");
  }
  return u.toString().slice(0, 500);
}

function toList(v) {
  if (Array.isArray(v)) return v;
  const s = String(v).trim();
  if (!s) return [];
  if (s.startsWith("[")) {
    try { return JSON.parse(s); } catch { throw bad("Invalid list."); }
  }
  return s.split(/[,\n]/);
}

/** "XS, S, M" or ["XS","S"] → unique, trimmed, max 15. */
function parseSizes(v) {
  if (v === undefined) return undefined;
  const out = [];
  for (const raw of toList(v)) {
    const s = String(raw).trim().toUpperCase().slice(0, 12);
    if (s && !out.includes(s)) out.push(s);
  }
  if (out.length > MAX_SIZES) throw bad(`Up to ${MAX_SIZES} sizes.`);
  return out;
}

/** JSON [{name, hex}] → validated colourways. */
function parseColorways(v) {
  if (v === undefined) return undefined;
  const list = toList(v);
  if (list.length > MAX_COLORWAYS) throw bad(`Up to ${MAX_COLORWAYS} colourways.`);
  const out = [];
  for (const raw of list) {
    const name = String(raw?.name ?? raw ?? "").trim().slice(0, 40);
    let hex = String(raw?.hex ?? "").trim();
    if (hex && !hex.startsWith("#")) hex = `#${hex}`;
    if (hex && !/^#[0-9a-f]{6}$/i.test(hex)) throw bad(`Colour "${name || hex}" needs a hex code like #1f2937.`);
    if (!name && !hex) continue;
    out.push({ name: name || hex.toUpperCase(), hex: hex.toLowerCase() });
  }
  return out;
}

/** Comma list / JSON array of product ids. Existence is checked by the route. */
function parseAddOnIds(v) {
  if (v === undefined) return undefined;
  const ids = [...new Set(toList(v).map((x) => String(x).trim()).filter(Boolean))];
  if (ids.some((id) => !/^[a-f\d]{24}$/i.test(id))) throw bad("Invalid add-on product id.");
  if (ids.length > MAX_ADDONS) throw bad(`Up to ${MAX_ADDONS} add-ons per product.`);
  return ids;
}

/**
 * Reads every CLO field present in `body`. Fields that are absent stay
 * undefined so an update leaves them unchanged.
 */
function parseCloFields(body = {}) {
  return {
    assetType: parseAssetType(body.assetType),
    addOnKind: parseAddOnKind(body.addOnKind),
    closetUrl: parseClosetUrl(body.closetUrl),
    gradedSizes: parseSizes(body.gradedSizes),
    colorways: parseColorways(body.colorways),
    addOnIds: parseAddOnIds(body.addOnIds),
  };
}

module.exports = { ASSET_TYPES, ADDON_KINDS, parseCloFields, parseClosetUrl, parseSizes, parseColorways, parseAddOnIds };
