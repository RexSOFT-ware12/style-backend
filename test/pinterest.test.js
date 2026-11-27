const test = require("node:test");
const assert = require("node:assert/strict");
const { cleanPinterest } = require("../src/lib/pinterest");

test("accepts Pinterest links and tidies the codes", () => {
  const { value, error } = cleanPinterest({
    profileUrl: "https://www.pinterest.com/fabricnow/",
    boards: [{ title: "Streetwear", url: "https://pinterest.com/fabricnow/streetwear/", style: "Streetwear" }, { title: "", url: "" }],
    tagId: "2612 3456 78901",
    domainVerify: '<meta name="p:domain_verify" content="abc123DEF"/>',
    welcomeCode: "pin 10",
  });
  assert.equal(error, undefined);
  assert.equal(value.boards.length, 1);
  assert.equal(value.tagId, "2612345678901");
  assert.equal(value.domainVerify, "abc123DEF");
  assert.equal(value.welcomeCode, "PIN10");
});

test("rejects links that are not Pinterest or not https", () => {
  assert.ok(cleanPinterest({ profileUrl: "https://evil.example/fabricnow" }).error);
  assert.ok(cleanPinterest({ profileUrl: "http://pinterest.com/fabricnow" }).error);
  assert.ok(cleanPinterest({ boards: [{ title: "X", url: "javascript:alert(1)" }] }).error);
});

test("allows clearing everything", () => {
  const { value } = cleanPinterest({});
  assert.deepEqual(value.boards, []);
  assert.equal(value.profileUrl, "");
});
