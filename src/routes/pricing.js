const express = require("express");
const jwt = require("jsonwebtoken");
const { priceCart } = require("../lib/pricing");

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || "fabricnow-dev-secret-change-me";

function optionalUser(req) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return null;
  try {
    return jwt.verify(header.slice(7), JWT_SECRET);
  } catch {
    return null;
  }
}

// POST /api/pricing/quote  { items:[{productId,quantity}], couponCode? }
// Public — shows the cart total with volume discount and coupon applied.
router.post("/quote", async (req, res, next) => {
  try {
    const user = optionalUser(req);
    const q = await priceCart(req.body?.items, {
      couponCode: req.body?.couponCode,
      userId: user?.sub,
      userEmail: user?.email,
    });
    res.json({
      subtotal: q.subtotal,
      itemCount: q.itemCount,
      volumePercent: q.volumePercent,
      volumeDiscount: q.volumeDiscount,
      couponCode: q.couponCode,
      couponDiscount: q.couponDiscount,
      couponError: q.couponError,
      total: q.total,
      tiers: q.tiers,
      nextTier: q.nextTier,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

// GET /api/pricing/tiers — volume discount tiers (for the "add 2 more to save" bar)
router.get("/tiers", async (_req, res, next) => {
  try {
    res.json({ tiers: await require("../lib/pricing").getVolumeTiers() });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
