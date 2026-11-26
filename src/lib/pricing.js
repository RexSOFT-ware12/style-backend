// Server-side cart pricing: volume discounts + coupons. The client never
// supplies prices — everything is recomputed here from the database.
const Product = require("../models/Product");
const Order = require("../models/Order");
const Coupon = require("../models/Coupon");
const StoreSettings = require("../models/StoreSettings");

const MIN_TOTAL = 1; // never discount an order below $1.00 (payment provider minimum)
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

async function getVolumeTiers() {
  const doc = await StoreSettings.findOne({ key: "store" }).lean();
  const tiers = doc?.volumeTiers?.length ? doc.volumeTiers : new StoreSettings().volumeTiers.toObject();
  return [...tiers].sort((a, b) => a.minItems - b.minItems);
}

async function resolveProduct(productId) {
  const key = String(productId || "");
  return /^[a-f\d]{24}$/i.test(key)
    ? Product.findById(key).catch(() => null)
    : Product.findOne({ sku: key }).catch(() => null);
}

/** Why a coupon can't be used, or null when it can. */
async function couponProblem(coupon, { userId, base }) {
  const now = new Date();
  if (!coupon || !coupon.active) return "That code isn't valid.";
  if (coupon.startsAt && coupon.startsAt > now) return "That code isn't active yet.";
  if (coupon.expiresAt && coupon.expiresAt < now) return "That code has expired.";
  if (coupon.maxUses && coupon.usedCount >= coupon.maxUses) return "That code has been fully used.";
  if (coupon.userId && (!userId || String(coupon.userId) !== String(userId))) return "That code belongs to a different account.";
  if (coupon.minSubtotal && base < coupon.minSubtotal) return `Spend at least $${coupon.minSubtotal.toFixed(2)} to use this code.`;
  if (coupon.email || coupon.perUserLimit || coupon.firstOrderOnly) {
    if (!userId && (coupon.perUserLimit || coupon.firstOrderOnly)) return "Sign in to use this code.";
  }
  if (userId && coupon.perUserLimit > 0) {
    const used = await Order.countDocuments({ userId, status: "paid", couponCode: coupon.code });
    if (used >= coupon.perUserLimit) return "You've already used this code.";
  }
  if (userId && coupon.firstOrderOnly) {
    const paid = await Order.countDocuments({ userId, status: "paid" });
    if (paid > 0) return "This code is for first orders only.";
  }
  return null;
}

/**
 * items: [{ productId, quantity }]. Returns the full breakdown, or throws an
 * Error with .status/.publicMessage for bad input.
 */
async function priceCart(items, { couponCode, userId, userEmail, requireDigital = false } = {}) {
  if (!Array.isArray(items) || items.length === 0) {
    const e = new Error("items must be a non-empty array");
    e.status = 400;
    throw e;
  }
  const lines = [];
  for (const { productId, quantity } of items) {
    const product = await resolveProduct(productId);
    if (!product) {
      const e = new Error(`Product ${productId} not found`);
      e.status = 400;
      throw e;
    }
    if (requireDigital && !product.digitalFile) {
      const e = new Error(`${product.name} has no digital file to deliver`);
      e.status = 400;
      throw e;
    }
    lines.push({
      productId: product._id,
      name: product.name,
      price: product.price,
      quantity: Math.min(50, Math.max(1, Number(quantity) || 1)),
    });
  }

  const subtotal = round2(lines.reduce((s, l) => s + l.price * l.quantity, 0));
  const itemCount = lines.reduce((s, l) => s + l.quantity, 0);

  const tiers = await getVolumeTiers();
  const tier = [...tiers].reverse().find((t) => itemCount >= t.minItems) || null;
  const nextTier = tiers.find((t) => itemCount < t.minItems) || null;
  let volumeDiscount = tier ? round2((subtotal * tier.percent) / 100) : 0;
  volumeDiscount = Math.min(volumeDiscount, Math.max(0, round2(subtotal - MIN_TOTAL)));
  const afterVolume = round2(subtotal - volumeDiscount);

  let coupon = null;
  let couponDiscount = 0;
  let couponError = null;
  const code = String(couponCode || "").trim().toUpperCase();
  if (code) {
    const found = await Coupon.findOne({ code });
    couponError = await couponProblem(found, { userId, base: afterVolume });
    if (!couponError && found.email && userEmail && found.email !== String(userEmail).toLowerCase()) {
      couponError = "That code belongs to a different email.";
    }
    if (!couponError && found.email && !userEmail) couponError = "Sign in to use this code.";
    if (!couponError) {
      const raw = found.type === "percent" ? (afterVolume * found.value) / 100 : found.value;
      couponDiscount = round2(Math.min(raw, Math.max(0, afterVolume - MIN_TOTAL)));
      if (couponDiscount <= 0) couponError = "This code can't be applied to such a small order.";
      else coupon = found;
    }
  }

  const total = round2(afterVolume - couponDiscount);
  return {
    lines,
    subtotal,
    itemCount,
    volumePercent: tier ? tier.percent : 0,
    volumeDiscount,
    couponCode: coupon ? coupon.code : null,
    couponDiscount,
    couponError,
    coupon,
    total,
    tiers,
    nextTier: nextTier ? { itemsNeeded: nextTier.minItems - itemCount, percent: nextTier.percent, minItems: nextTier.minItems } : null,
  };
}

module.exports = { priceCart, getVolumeTiers, round2, MIN_TOTAL };
