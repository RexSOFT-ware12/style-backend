const test = require("node:test");
const assert = require("node:assert/strict");
const { parseCloFields } = require("../src/lib/cloAssets");

test("parses multipart strings into CLO fields", () => {
  const f = parseCloFields({
    assetType: "Fabric",
    closetUrl: "https://style.clo-set.com/style/3a97d54ed85145208cf86c47eb867380",
    gradedSizes: "xs, S , m, M",
    colorways: JSON.stringify([{ name: "Indigo", hex: "1E3A8A" }, { name: "", hex: "" }]),
    addOnIds: "aaaaaaaaaaaaaaaaaaaaaaaa,bbbbbbbbbbbbbbbbbbbbbbbb",
  });
  assert.equal(f.assetType, "fabric");
  assert.deepEqual(f.gradedSizes, ["XS", "S", "M"]);
  assert.deepEqual(f.colorways, [{ name: "Indigo", hex: "#1e3a8a" }]);
  assert.equal(f.addOnIds.length, 2);
  assert.match(f.closetUrl, /^https:\/\/style\.clo-set\.com\//);
});

test("absent fields stay undefined so updates leave them alone", () => {
  const f = parseCloFields({ name: "x" });
  assert.equal(f.assetType, undefined);
  assert.equal(f.closetUrl, undefined);
  assert.equal(f.gradedSizes, undefined);
});

test("rejects bad input", () => {
  assert.throws(() => parseCloFields({ assetType: "shoe" }), /Product type/);
  assert.throws(() => parseCloFields({ closetUrl: "https://evil.example/x" }), /clo-set/);
  assert.throws(() => parseCloFields({ closetUrl: "http://style.clo-set.com/x" }), /clo-set/);
  assert.throws(() => parseCloFields({ colorways: '[{"name":"Red","hex":"red"}]' }), /hex/);
  assert.throws(() => parseCloFields({ addOnIds: "nope" }), /add-on/);
});

test("empty values clear the field", () => {
  const f = parseCloFields({ closetUrl: "", gradedSizes: "", colorways: "[]", addOnIds: "", assetType: "" });
  assert.equal(f.closetUrl, "");
  assert.deepEqual(f.gradedSizes, []);
  assert.deepEqual(f.colorways, []);
  assert.deepEqual(f.addOnIds, []);
  assert.equal(f.assetType, "garment");
});
