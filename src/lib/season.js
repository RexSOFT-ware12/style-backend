const StoreSettings = require("../models/StoreSettings");

const DEFAULTS = { mode: "auto", holidayName: "", message: "", code: "", snow: true, endsAt: null };

async function getSeasonSettings() {
  const doc = await StoreSettings.findOne({ key: "store" }).lean();
  return { ...DEFAULTS, ...(doc?.season || {}) };
}

/** What the storefront should show right now. */
function resolveSeason(s, now = new Date()) {
  let mode = s.mode;
  if (mode !== "off" && s.endsAt && new Date(s.endsAt).getTime() < now.getTime()) mode = "off";
  if (mode === "auto") {
    const m = now.getUTCMonth() + 1;
    const d = now.getUTCDate();
    mode = m === 11 && d >= 20 ? "blackfriday" : m === 12 && d <= 26 ? "christmas" : "off";
  }
  if (mode === "off") return { season: null };
  return {
    season: mode,
    title: mode === "holiday" ? s.holidayName || "Public holiday" : "",
    message: s.message || "",
    code: s.code || "",
    snow: mode === "christmas" || mode === "holiday" ? s.snow !== false : false,
  };
}

module.exports = { getSeasonSettings, resolveSeason, DEFAULTS };
