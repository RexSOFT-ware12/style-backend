const crypto = require("crypto");
const Coupon = require("../models/Coupon");

function randomCode(prefix) {
  return `${prefix}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

/** Create a single-use percent coupon (retries on the rare code clash). */
async function issueCoupon({ prefix, percent, days = 30, userId = null, email = null, source, description }) {
  for (let i = 0; i < 5; i++) {
    try {
      return await Coupon.create({
        code: randomCode(prefix),
        type: "percent",
        value: percent,
        maxUses: 1,
        perUserLimit: 1,
        expiresAt: new Date(Date.now() + days * 86400000),
        userId,
        email,
        source,
        description,
      });
    } catch (e) {
      if (e.code !== 11000) throw e;
    }
  }
  return null;
}

module.exports = { issueCoupon };
