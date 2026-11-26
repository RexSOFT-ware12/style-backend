const StoreSettings = require("../models/StoreSettings");

const SELF_SERVE = ["starter", "growth"];
const DEFAULTS = { active: false, percent: 30, tiers: ["growth"], label: "Black Friday sale", endsAt: null };

async function getApiSaleSettings() {
  const doc = await StoreSettings.findOne({ key: "store" }).lean();
  return { ...DEFAULTS, ...(doc?.apiSale || {}) };
}

/** The sale that applies to this tier right now, or null. */
function activeSaleFor(settings, tier, now = new Date()) {
  if (!settings?.active || !SELF_SERVE.includes(tier)) return null;
  if (!(settings.tiers || []).includes(tier)) return null;
  const percent = Number(settings.percent);
  if (!(percent >= 1 && percent <= 90)) return null;
  if (settings.endsAt && new Date(settings.endsAt).getTime() <= now.getTime()) return null;
  return { percent, label: settings.label || DEFAULTS.label, endsAt: settings.endsAt || null };
}

/** First-month charge in minor units (Paystack requires > 0). */
function discountedMinor(fullMinor, percent) {
  return Math.max(1, Math.round((Number(fullMinor) * (100 - percent)) / 100));
}

/** Display numbers for the storefront (USD list price). */
function displayPrices(monthlyPriceUsd, percent) {
  const discountUsd = Math.round(monthlyPriceUsd * percent) / 100;
  return { originalUsd: monthlyPriceUsd, discountUsd, saleUsd: Math.round((monthlyPriceUsd - discountUsd) * 100) / 100 };
}

module.exports = { SELF_SERVE, DEFAULTS, getApiSaleSettings, activeSaleFor, discountedMinor, displayPrices };
