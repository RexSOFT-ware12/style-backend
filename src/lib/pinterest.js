// Pinterest settings for the storefront: profile, boards shown on the
// Inspiration page, the Pinterest Tag id, the domain-verification code and
// the welcome offer shown to visitors who arrive from a pin.
const StoreSettings = require("../models/StoreSettings");

const DEFAULTS = {
  profileUrl: "",
  boards: [],
  tagId: "",
  domainVerify: "",
  welcomeCode: "",
  welcomeMessage: "",
};

const MAX_BOARDS = 12;

async function getPinterestSettings() {
  const doc = await StoreSettings.findOne({ key: "store" }).lean();
  const p = doc?.pinterest || {};
  return { ...DEFAULTS, ...p, boards: Array.isArray(p.boards) ? p.boards : [] };
}

/** Only pinterest.* addresses over https are accepted, so the storefront never embeds anything else. */
function pinterestUrl(v) {
  const s = String(v || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "https:") return null;
    if (!/(^|\.)pinterest\.[a-z.]+$/i.test(u.hostname) && u.hostname !== "pin.it") return null;
    return u.toString().slice(0, 300);
  } catch {
    return null;
  }
}

/** Validates an admin update. Returns { value } or { error }. */
function cleanPinterest(b = {}) {
  const profileUrl = pinterestUrl(b.profileUrl);
  if (profileUrl === null) return { error: "The profile link must be a https://pinterest.com/… address." };

  const boards = [];
  for (const raw of Array.isArray(b.boards) ? b.boards.slice(0, MAX_BOARDS) : []) {
    const url = pinterestUrl(raw?.url);
    const title = String(raw?.title || "").trim().slice(0, 60);
    if (!url && !title) continue;
    if (!url) return { error: `Board "${title || "untitled"}" needs a https://pinterest.com/… link.` };
    boards.push({ title: title || "Board", url, style: String(raw?.style || "").trim().slice(0, 40) });
  }

  // Pinterest Tag ids are 13-digit numbers; allow any run of digits to be safe.
  const tagId = String(b.tagId || "").replace(/\D/g, "").slice(0, 20);
  // The content of <meta name="p:domain_verify" content="…">; people often paste the whole tag.
  const dv = String(b.domainVerify || "").trim();
  const domainVerify = (dv.match(/content=["']?([a-z0-9]+)/i)?.[1] || dv).replace(/[^a-z0-9]/gi, "").slice(0, 64);

  return {
    value: {
      profileUrl,
      boards,
      tagId,
      domainVerify,
      welcomeCode: String(b.welcomeCode || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 40),
      welcomeMessage: String(b.welcomeMessage || "").trim().slice(0, 160),
    },
  };
}

module.exports = { getPinterestSettings, cleanPinterest, DEFAULTS, MAX_BOARDS };
