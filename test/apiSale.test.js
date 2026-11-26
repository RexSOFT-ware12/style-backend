const test = require("node:test");
const assert = require("node:assert");
const { activeSaleFor, discountedMinor, displayPrices } = require("../src/lib/apiSale");

const on = { active: true, percent: 30, tiers: ["growth"], label: "Black Friday sale", endsAt: null };

test("sale applies only to chosen, self-serve tiers while active", () => {
  assert.ok(activeSaleFor(on, "growth"));
  assert.equal(activeSaleFor(on, "starter"), null);
  assert.equal(activeSaleFor(on, "enterprise"), null);
  assert.equal(activeSaleFor({ ...on, active: false }, "growth"), null);
});

test("sale stops at its end time and rejects bad percents", () => {
  const now = new Date("2026-12-01T00:00:00Z");
  assert.equal(activeSaleFor({ ...on, endsAt: new Date("2026-11-30T23:59:59Z") }, "growth", now), null);
  assert.ok(activeSaleFor({ ...on, endsAt: new Date("2026-12-02T00:00:00Z") }, "growth", now));
  assert.equal(activeSaleFor({ ...on, percent: 0 }, "growth"), null);
  assert.equal(activeSaleFor({ ...on, percent: 95 }, "growth"), null);
});

test("30% off $2,900 is $2,030 and the charge matches", () => {
  assert.deepEqual(displayPrices(2900, 30), { originalUsd: 2900, discountUsd: 870, saleUsd: 2030 });
  assert.equal(discountedMinor(290000, 30), 203000);
  assert.equal(discountedMinor(1, 90), 1);
});
