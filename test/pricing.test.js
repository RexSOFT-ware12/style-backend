const test = require("node:test");
const assert = require("node:assert/strict");

const Product = require("../src/models/Product");
const Order = require("../src/models/Order");
const Coupon = require("../src/models/Coupon");
const StoreSettings = require("../src/models/StoreSettings");
const { priceCart } = require("../src/lib/pricing");

const ID = (n) => String(n).padStart(24, "a");
const PRODUCTS = { [ID(1)]: 10, [ID(2)]: 5, [ID(3)]: 2, [ID(4)]: 1.2 };

let coupons = {};
let paidByUserCoupon = 0;
let paidTotal = 0;

test.beforeEach(() => {
  coupons = {};
  paidByUserCoupon = 0;
  paidTotal = 0;
  Product.findById = async (id) => (PRODUCTS[id] ? { _id: id, name: `P${id.slice(-1)}`, price: PRODUCTS[id], digitalFile: {} } : null);
  Product.findOne = async () => null;
  StoreSettings.findOne = () => ({ lean: async () => null }); // default tiers: 3→10%, 5→20%
  Coupon.findOne = async ({ code }) => coupons[code] || null;
  Order.countDocuments = async (q) => (q.couponCode ? paidByUserCoupon : paidTotal);
});

const cart = (...ids) => ids.map((i) => ({ productId: ID(i), quantity: 1 }));
const coupon = (o) => ({ code: "SAVE", active: true, type: "percent", value: 10, usedCount: 0, perUserLimit: 1, minSubtotal: 0, ...o });

test("no discounts for a small cart", async () => {
  const q = await priceCart(cart(1, 2));
  assert.equal(q.subtotal, 15);
  assert.equal(q.total, 15);
  assert.equal(q.nextTier.itemsNeeded, 1);
  assert.equal(q.nextTier.percent, 10);
});

test("volume tiers apply by total quantity", async () => {
  const three = await priceCart(cart(1, 2, 3));
  assert.equal(three.volumePercent, 10);
  assert.equal(three.total, 15.3); // 17 - 1.70
  const five = await priceCart([{ productId: ID(1), quantity: 5 }]);
  assert.equal(five.volumePercent, 20);
  assert.equal(five.total, 40);
});

test("percent coupon applies after the volume discount", async () => {
  coupons.SAVE = coupon({ value: 10 });
  const q = await priceCart(cart(1, 2, 3), { couponCode: "save", userId: "u1" });
  assert.equal(q.couponError, null);
  assert.equal(q.couponDiscount, 1.53); // 10% of 15.30
  assert.equal(q.total, 13.77);
});

test("fixed coupon never takes the order below $1", async () => {
  coupons.SAVE = coupon({ type: "fixed", value: 50 });
  const q = await priceCart(cart(1), { couponCode: "SAVE", userId: "u1" });
  assert.equal(q.total, 1);
  assert.equal(q.couponDiscount, 9);
});

test("tiny orders can't be discounted below $1", async () => {
  coupons.SAVE = coupon({ value: 90 });
  const q = await priceCart(cart(4), { couponCode: "SAVE", userId: "u1" });
  assert.ok(q.total >= 1);
  assert.equal(q.total, 1.2 - q.couponDiscount);
});

test("rejects expired, inactive, used-up, wrong-owner and per-user-limit coupons", async () => {
  const run = async (c, opts = { userId: "u1" }) => {
    coupons.SAVE = coupon(c);
    return (await priceCart(cart(1, 2), { couponCode: "SAVE", ...opts })).couponError;
  };
  assert.match(await run({ expiresAt: new Date(Date.now() - 1000) }), /expired/);
  assert.match(await run({ active: false }), /isn't valid/);
  assert.match(await run({ maxUses: 5, usedCount: 5 }), /fully used/);
  assert.match(await run({ userId: "someone-else" }), /different account/);
  assert.match(await run({ minSubtotal: 100 }), /at least/);
  paidByUserCoupon = 1;
  assert.match(await run({}), /already used/);
  paidByUserCoupon = 0;
  assert.match(await run({}, {}), /Sign in/);
  paidTotal = 2;
  assert.match(await run({ firstOrderOnly: true }), /first orders/);
});

test("email-locked coupon only works for that email", async () => {
  coupons.SAVE = coupon({ email: "a@x.com" });
  const bad = await priceCart(cart(1, 2), { couponCode: "SAVE", userId: "u1", userEmail: "b@x.com" });
  assert.match(bad.couponError, /different email/);
  const ok = await priceCart(cart(1, 2), { couponCode: "SAVE", userId: "u1", userEmail: "A@x.com" });
  assert.equal(ok.couponError, null);
  assert.equal(ok.couponDiscount, 1.5);
});

test("unknown product and empty cart are rejected", async () => {
  await assert.rejects(priceCart([{ productId: ID(9), quantity: 1 }]), /not found/);
  await assert.rejects(priceCart([]), /non-empty/);
});
