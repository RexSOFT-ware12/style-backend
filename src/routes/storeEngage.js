// Public + signed-in engagement endpoints: fabric requests, testimonials,
// email list / wishlist alerts, referrals.
const express = require("express");
const jwt = require("jsonwebtoken");
const FabricRequest = require("../models/FabricRequest");
const Testimonial = require("../models/Testimonial");
const Subscriber = require("../models/Subscriber");
const User = require("../models/User");
const Order = require("../models/Order");
const Coupon = require("../models/Coupon");
const { requireAuth } = require("../middleware/auth");
const { createRateLimiter } = require("../middleware/rateLimit");
const { issueCoupon } = require("../lib/coupons");
const { sendMail, FRONTEND_URL, esc, newToken, wrap, button } = require("../lib/storeMail");

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || "fabricnow-dev-secret-change-me";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clean = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const isId = (v) => /^[a-f\d]{24}$/i.test(String(v));

function optionalUser(req) {
  const h = req.headers.authorization || "";
  if (!h.startsWith("Bearer ")) return null;
  try { return jwt.verify(h.slice(7), JWT_SECRET); } catch { return null; }
}

const limit = (max, message) => createRateLimiter({ windowMs: 60_000, max, message });

// ---- Fabric requests ------------------------------------------------------
router.post("/fabric-requests", limit(5, "Too many requests — please wait a minute."), async (req, res, next) => {
  try {
    const user = optionalUser(req);
    const name = clean(req.body?.name, 120);
    const email = clean(req.body?.email, 254).toLowerCase();
    const description = clean(req.body?.description, 3000);
    const referenceUrl = clean(req.body?.referenceUrl, 500);
    if (!name) return res.status(400).json({ error: "Please tell us your name." });
    if (!EMAIL.test(email)) return res.status(400).json({ error: "A valid email is required." });
    if (description.length < 10) return res.status(400).json({ error: "Please describe the fabric you need (at least 10 characters)." });
    if (referenceUrl && !/^https?:\/\//i.test(referenceUrl)) return res.status(400).json({ error: "Reference link must start with http:// or https://" });

    const doc = await FabricRequest.create({
      name, email, description, referenceUrl,
      fabricType: clean(req.body?.fabricType, 120),
      userId: user?.sub || null,
    });
    const to = process.env.CONTACT_EMAIL || process.env.SUPPORT_EMAIL || "support@fabricnow.pro";
    sendMail({
      to, replyTo: email, subject: `[FabricNow] Fabric request: ${doc.fabricType || "new request"}`,
      text: `From: ${name} <${email}>\nType: ${doc.fabricType || "-"}\nReference: ${referenceUrl || "-"}\n\n${description}`,
    }).catch(() => {});
    res.status(201).json({ ok: true });
  } catch (err) { next(err); }
});

// ---- Testimonials ---------------------------------------------------------
router.get("/season", async (_req, res, next) => {
  try {
    const { getSeasonSettings, resolveSeason } = require("../lib/season");
    res.set("Cache-Control", "public, max-age=60");
    res.json(resolveSeason(await getSeasonSettings()));
  } catch (e) { next(e); }
});

// Pinterest profile, boards and welcome offer for the storefront. The welcome
// code is only sent while its coupon is live, so the banner never offers a dead code.
router.get("/pinterest", async (_req, res, next) => {
  try {
    const { getPinterestSettings } = require("../lib/pinterest");
    const p = await getPinterestSettings();
    let welcomeCode = "";
    if (p.welcomeCode) {
      const Coupon = require("../models/Coupon");
      const now = new Date();
      const c = await Coupon.findOne({ code: p.welcomeCode, active: true }).lean();
      const live = c && (!c.startsAt || c.startsAt <= now) && (!c.expiresAt || c.expiresAt > now) && (c.maxUses == null || c.usedCount < c.maxUses);
      if (live) welcomeCode = c.code;
    }
    res.set("Cache-Control", "public, max-age=60");
    res.json({
      profileUrl: p.profileUrl,
      boards: p.boards,
      tagId: p.tagId,
      domainVerify: p.domainVerify,
      welcomeCode,
      welcomeMessage: p.welcomeMessage,
    });
  } catch (e) { next(e); }
});

router.get("/testimonials", async (req, res, next) => {
  try {
    const perPage = Math.min(Math.max(Number(req.query.limit) || 12, 1), 50);
    const page = Math.max(Number(req.query.page) || 1, 1);
    const q = { status: "approved" };
    const [rows, total] = await Promise.all([
      Testimonial.find(q).sort({ createdAt: -1 }).skip((page - 1) * perPage).limit(perPage),
      Testimonial.countDocuments(q),
    ]);
    res.json({ data: rows.map((t) => ({ ...t.toJSON(), createdAt: t.createdAt })), total, hasMore: page * perPage < total });
  } catch (err) { next(err); }
});

// Overall rating of the store: only approved reviews count.
router.get("/testimonials/summary", async (_req, res, next) => {
  try {
    const grouped = await Testimonial.aggregate([
      { $match: { status: "approved" } },
      { $group: { _id: "$rating", n: { $sum: 1 } } },
    ]);
    const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let count = 0, sum = 0;
    for (const g of grouped) { distribution[g._id] = g.n; count += g.n; sum += g._id * g.n; }
    res.set("Cache-Control", "public, max-age=60");
    res.json({ count, average: count ? Math.round((sum / count) * 10) / 10 : null, distribution });
  } catch (err) { next(err); }
});

router.post("/testimonials", limit(3, "Too many submissions — please try again later."), async (req, res, next) => {
  try {
    const user = optionalUser(req);
    const name = clean(req.body?.name, 80);
    const email = clean(req.body?.email, 254).toLowerCase();
    const quote = clean(req.body?.quote, 600);
    const rating = Number(req.body?.rating);
    if (!name) return res.status(400).json({ error: "Please tell us your name." });
    if (!EMAIL.test(email)) return res.status(400).json({ error: "A valid email is required." });
    if (quote.length < 10) return res.status(400).json({ error: "Please write at least a sentence." });
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ error: "Choose a rating from 1 to 5." });
    if (await Testimonial.exists({ email, createdAt: { $gt: new Date(Date.now() - 7 * 86400000) } })) {
      return res.status(429).json({ error: "Thanks — we already received your feedback this week." });
    }
    const buyer = user?.sub ? await Order.exists({ userId: user.sub, status: "paid" }) : null;
    await Testimonial.create({
      name, email, quote, rating, role: clean(req.body?.role, 80),
      userId: user?.sub || null, verifiedBuyer: Boolean(buyer),
    });
    res.status(201).json({ ok: true, message: "Thank you! Your feedback will appear after our team reviews it." });
  } catch (err) { next(err); }
});

// ---- Email list, welcome code, price-drop alerts --------------------------
router.post("/subscribers", limit(8, "Too many requests — please wait a minute."), async (req, res, next) => {
  try {
    const email = clean(req.body?.email, 254).toLowerCase();
    if (!EMAIL.test(email)) return res.status(400).json({ error: "A valid email is required." });
    const allowed = ["new_drops", "sales"];
    const topics = Array.isArray(req.body?.topics)
      ? req.body.topics.filter((t) => allowed.includes(t))
      : allowed;
    const watch = Array.isArray(req.body?.watchProductIds)
      ? [...new Set(req.body.watchProductIds.map(String).filter(isId))].slice(0, 100)
      : [];

    let sub = await Subscriber.findOne({ email });
    const isNew = !sub;
    if (!sub) {
      sub = new Subscriber({ email, topics: topics.length ? topics : allowed, unsubscribeToken: newToken(), source: clean(req.body?.source, 40) || "site" });
    } else {
      sub.unsubscribedAt = null;
      if (topics.length) sub.topics = [...new Set([...sub.topics, ...topics])];
    }
    if (watch.length) sub.watchProductIds = [...new Set([...sub.watchProductIds.map(String), ...watch])].slice(0, 200);
    await sub.save();

    // First-time list signup: send a one-time 10% welcome code (never re-sent).
    let welcomeSent = false;
    if (isNew && req.body?.welcomeOffer !== false) {
      const coupon = await issueCoupon({
        prefix: "WELCOME", percent: 10, days: 30, email, source: "welcome",
        description: "Welcome offer for joining the FabricNow list",
      });
      if (coupon) {
        welcomeSent = await sendMail({
          to: email,
          subject: "Welcome to FabricNow — here's 10% off your first order",
          html: wrap("Welcome to FabricNow", `<p>Thanks for joining! Use this code for 10% off — valid 30 days, one use, for this email address when you sign in with it:</p><p style="font-size:22px;font-weight:700;letter-spacing:1px">${esc(coupon.code)}</p>${button(`${FRONTEND_URL}/shop`, "Browse fabrics")}`, sub.unsubscribeToken),
        });
        sub.welcomeCouponSent = welcomeSent;
        await sub.save();
      }
    }
    res.status(201).json({ ok: true, welcomeSent });
  } catch (err) { next(err); }
});

router.get("/subscribers/unsubscribe", async (req, res, next) => {
  try {
    const token = clean(String(req.query.token || ""), 100);
    const sub = token ? await Subscriber.findOne({ unsubscribeToken: token }) : null;
    if (sub && !sub.unsubscribedAt) {
      sub.unsubscribedAt = new Date();
      await sub.save();
    }
    res.type("html").send(`<!doctype html><meta name="viewport" content="width=device-width"><body style="font-family:system-ui;max-width:480px;margin:15vh auto;text-align:center"><h2>${sub ? "You're unsubscribed" : "Link not recognised"}</h2><p>${sub ? "You won't get any more marketing emails from FabricNow." : "This unsubscribe link is invalid or has expired."}</p><p><a href="${esc(FRONTEND_URL)}">Back to FabricNow</a></p></body>`);
  } catch (err) { next(err); }
});

// ---- Referrals -------------------------------------------------------------
async function ensureReferralCode(user) {
  if (user.referralCode) return user.referralCode;
  for (let i = 0; i < 5; i++) {
    const code = `FN${newToken().slice(0, 6).toUpperCase()}`;
    try {
      const updated = await User.findOneAndUpdate(
        { _id: user._id, referralCode: { $exists: false } },
        { $set: { referralCode: code } },
        { new: true }
      );
      return (updated || (await User.findById(user._id))).referralCode;
    } catch (e) {
      if (e.code !== 11000) throw e;
    }
  }
  throw new Error("Could not create a referral code");
}

router.get("/referrals/me", requireAuth, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.sub);
    if (!user) return res.status(404).json({ error: "User not found" });
    const code = await ensureReferralCode(user);
    const referred = await User.find({ referredBy: user._id }).select("_id").lean();
    const ids = referred.map((r) => r._id);
    const purchased = ids.length ? (await Order.distinct("userId", { userId: { $in: ids }, status: "paid" })).length : 0;
    const rewards = await Coupon.find({ userId: user._id, source: "referral" }).sort({ createdAt: -1 }).limit(20);
    res.json({
      code,
      link: `${FRONTEND_URL}/signup?ref=${code}`,
      friendsJoined: referred.length,
      friendsPurchased: purchased,
      rewards: rewards.map((c) => ({ code: c.code, used: c.usedCount > 0, expiresAt: c.expiresAt })),
    });
  } catch (err) { next(err); }
});

// Used by /api/auth/signup: link a new account to its referrer and give it a welcome code.
async function applyReferral(newUser, refCode) {
  const code = clean(String(refCode || ""), 20).toUpperCase();
  if (!code) return;
  const referrer = await User.findOne({ referralCode: code }).select("_id email");
  if (!referrer || String(referrer._id) === String(newUser._id) || referrer.email === newUser.email) return;
  await User.updateOne({ _id: newUser._id, referredBy: null }, { $set: { referredBy: referrer._id } });
  const coupon = await issueCoupon({
    prefix: "FRIEND", percent: 10, days: 30, userId: newUser._id, source: "referral",
    description: "Welcome code from a friend's referral",
  });
  if (coupon) {
    await sendMail({
      to: newUser.email,
      subject: "A friend sent you 10% off FabricNow",
      html: wrap("Welcome to FabricNow!", `<p>You joined through a friend's link, so here's 10% off your first order:</p><p style="font-size:22px;font-weight:700;letter-spacing:1px">${esc(coupon.code)}</p><p>Valid 30 days, one use.</p>${button(`${FRONTEND_URL}/shop`, "Start shopping")}`),
    });
  }
}

router.applyReferral = applyReferral;
module.exports = router;
