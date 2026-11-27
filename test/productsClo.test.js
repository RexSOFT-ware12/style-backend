// Run: node --test test/productsClo.test.js  (no database: the Product model's queries are stubbed)
const test = require("node:test");
const assert = require("node:assert/strict");
const Product = require("../src/models/Product");

const ID = (n) => String(n).padStart(24, "a");
let lastQuery = null;
let addOnRows = [];

Product.find = (q) => {
  lastQuery = q;
  const chain = {
    sort: () => chain, skip: () => chain, limit: async () => [],
    select: () => ({ lean: async () => addOnRows.filter((r) => (q._id?.$in || []).map(String).includes(String(r._id))) }),
  };
  return chain;
};
Product.countDocuments = async () => 0;
Product.findById = async (id) => {
  if (id !== ID(1)) return null;
  return new Product({ _id: ID(1), name: "Hoodie", price: 10, addOnIds: [ID(2), ID(3)], colorways: [{ name: "Red", hex: "#ff0000" }] });
};

const router = require("../src/routes/products");
const mkRes = () => { const r = { code: 200, json(b) { r.body = b; return r; }, status(c) { r.code = c; return r; }, set() {} }; return r; };
const route = (method, p) => router.stack.find((l) => l.route && l.route.path === p && l.route.methods[method]).route.stack.at(-1).handle;
async function call(method, p, req) {
  const res = mkRes();
  let err;
  await route(method, p)(req, res, (e) => { err = e; });
  if (err) { res.code = err.status || 500; res.body = { error: err.message }; }
  return res;
}

test("shop list hides add-ons by default", async () => {
  await call("get", "/", { query: {} });
  assert.deepEqual(lastQuery.assetType, { $ne: "addon" });
});

test("type filter: garment also matches older products without a type", async () => {
  await call("get", "/", { query: { type: "garment" } });
  assert.deepEqual(lastQuery.assetType, { $in: ["garment", null] });
  await call("get", "/", { query: { type: "fabric" } });
  assert.equal(lastQuery.assetType, "fabric");
  await call("get", "/", { query: { type: "addon" } });
  assert.equal(lastQuery.assetType, "addon");
  await call("get", "/", { query: { type: "nonsense" } });
  assert.deepEqual(lastQuery.assetType, { $ne: "addon" });
});

test("product detail lists its add-ons in order with public fields only", async () => {
  addOnRows = [
    { _id: ID(3), name: "DXF pattern", price: 4, addOnKind: "dxf", digitalFile: { fileName: "secret" } },
    { _id: ID(2), name: "Tech pack", price: 6, addOnKind: "techpack", digitalFile: null },
  ];
  const res = await call("get", "/:id", { params: { id: ID(1) } });
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.data.addOns.map((a) => a.addOnKind), ["techpack", "dxf"]);
  assert.equal(res.body.data.addOns[1].hasDigitalFile, true);
  assert.ok(!JSON.stringify(res.body).includes("secret"));
  assert.equal(res.body.data.assetType, "garment");
  assert.deepEqual(res.body.data.colorways, [{ name: "Red", hex: "#ff0000" }]);
});
