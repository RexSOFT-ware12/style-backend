// Admin-only store management: coupons, volume discounts, testimonials,
// fabric requests, email list. Mounted at /api/admin/store (requireAuth + requireAdmin).
const express = require("express");
const Coupon = require("../models/Coupon");
const StoreSettings = require("../models/StoreSettings");
const Testimonial = require("../models/Testimonial");
const FabricRequest = require("../models/FabricRequest");
const Subscriber = require("../models/Subscriber");
const Product = require("../models/Product");
const { sendBatch, FRONTEND_URL, esc, wrap, button, unsubscribeUrl } = require("../lib/storeMail");

const router = express.Router();
const isId = (v) => /^[a-f\d]{24}$/i.test(String(v));

// ---- Coupons ---------------------------------------------------------------
router.get("/coupons", async (_req, res, next) => {
  try {
    const rows = await Coupon.find({ source: "admin" }).sort({ createdAt: -1 }).limit(200);
    res.json({ data: rows.map((c) => c.toJSON()) });
  } catch (e) { next(e); }
});

function couponFields(b, partial = false) {
  const out = {};
  if (b.code !== undefined) out.code = String(b.code).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 40);
  if (b.description !== undefined) out.description = String(b.description).slice(0, 200);
  if (b.type !== undefined) out.type = b.type;
  if (b.value !== undefined) out.value = Number(b.value);
  if (b.minSubtotal !== undefined) out.minSubtotal = Math.max(0, Number(b.minSubtotal) || 0);
  if (b.maxUses !== undefined) out.maxUses = b.maxUses === null || b.maxUses === "" ? null : Math.max(1, Number(b.maxUses));
  if (b.perUserLimit !== undefined) out.perUserLimit = Math.max(0, Number(b.perUserLimit) || 0);
  if (b.startsAt !== undefined) out.startsAt = b.startsAt ? new Date(b.startsAt) : null;
  if (b.expiresAt !== undefined) out.expiresAt = b.expiresAt ? new Date(b.expiresAt) : null;
  if (b.active !== undefined) out.active = Boolean(b.active);
  if (b.firstOrderOnly !== undefined) out.firstOrderOnly = Boolean(b.firstOrderOnly);
  return out;
}

function couponError(f) {
  if (f.type && !["percent", "fixed"].includes(f.type)) return "type must be percent or fixed";
  if (f.value !== undefined && !(f.value > 0)) return "value must be greater than 0";
  if (f.type === "percent" && f.value > 90) return "A percent coupon can be at most 90%";
  return null;
}

router.post("/coupons", async (req, res, next) => {
  try {
    const f = couponFields(req.body);
    if (!f.code) return res.status(400).json({ error: "code is required" });
    if (!f.type || f.value === undefined) return res.status(400).json({ error: "type and value are required" });
    const err = couponError(f);
    if (err) return res.status(400).json({ error: err });
    const c = await Coupon.create({ ...f, source: "admin" });
    res.status(201).json({ data: c.toJSON() });
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ error: "That code already exists" });
    next(e);
  }
});

router.put("/coupons/:id", async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: "Not found" });
    const f = couponFields(req.body);
    delete f.code; // codes are fixed once created
    const c0 = await Coupon.findById(req.params.id);
    if (!c0) return res.status(404).json({ error: "Not found" });
    const err = couponError({ ...f, type: f.type || c0.type, value: f.value ?? c0.value });
    if (err) return res.status(400).json({ error: err });
    c0.set(f);
    await c0.save();
    res.json({ data: c0.toJSON() });
  } catch (e) { next(e); }
});

router.delete("/coupons/:id", async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: "Not found" });
    // Deactivate instead of deleting so past orders keep their reference.
    await Coupon.updateOne({ _id: req.params.id }, { $set: { active: false } });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// ---- Volume discount tiers ---------------------------------------------------
// ---- Product reviews (verified buyers) -----------------------------------------
router.get("/reviews", async (req, res, next) => {
  try {
    const want = ["pending", "approved", "rejected"].includes(req.query.status) ? req.query.status : "pending";
    const products = await Product.find({ "reviews.userId": { $ne: null } }).select("name reviews").lean();
    const rows = [];
    for (const p of products) {
      for (const r of p.reviews || []) {
        if (!r.userId) continue; // legacy placeholder rows are never listed or shown
        const status = r.status || "approved";
        if (status !== want) continue;
        rows.push({
          id: String(r._id),
          productId: String(p._id),
          productName: p.name,
          reviewerName: r.reviewerName,
          rating: r.rating,
          comment: r.comment,
          status,
          createdAt: r.createdAt,
        });
      }
    }
    rows.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json({ data: rows.slice(0, 200) });
  } catch (e) { next(e); }
});

router.put("/reviews/:productId/:reviewId", async (req, res, next) => {
  try {
    const status = req.body?.status;
    if (!["pending", "approved", "rejected"].includes(status)) return res.status(400).json({ error: "Invalid status" });
    const comment = req.body?.comment === undefined ? null : String(req.body.comment).trim().slice(0, 1000);
    const product = await Product.findById(req.params.productId);
    const review = product?.reviews.id(req.params.reviewId);
    if (!review || !review.userId) return res.status(404).json({ error: "Review not found" });
    review.status = status;
    if (comment) review.comment = comment;
    await product.save();
    res.json({ ok: true });
  } catch (e) { next(e); }
});

router.delete("/reviews/:productId/:reviewId", async (req, res, next) => {
  try {
    const r = await Product.updateOne({ _id: req.params.productId }, { $pull: { reviews: { _id: req.params.reviewId, userId: { $ne: null } } } });
    if (!r.modifiedCount) return res.status(404).json({ error: "Review not found" });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

router.get("/api-sale", async (_req, res, next) => {
  try { res.json({ settings: await require("../lib/apiSale").getApiSaleSettings() }); } catch (e) { next(e); }
});

router.put("/api-sale", async (req, res, next) => {
  try {
    const { getApiSaleSettings, SELF_SERVE } = require("../lib/apiSale");
    const b = req.body || {};
    const percent = Number(b.percent);
    if (!(percent >= 1 && percent <= 90)) return res.status(400).json({ error: "Percent must be between 1 and 90" });
    const tiers = (Array.isArray(b.tiers) ? b.tiers : []).filter((t) => SELF_SERVE.includes(t));
    if (b.active && !tiers.length) return res.status(400).json({ error: "Choose at least one plan" });
    const endsAt = b.endsAt ? new Date(b.endsAt) : null;
    if (endsAt && Number.isNaN(endsAt.getTime())) return res.status(400).json({ error: "Invalid end date" });
    const apiSale = {
      active: Boolean(b.active),
      percent,
      tiers,
      label: String(b.label || "Black Friday sale").trim().slice(0, 40) || "Black Friday sale",
      endsAt,
    };
    await StoreSettings.updateOne({ key: "store" }, { $set: { apiSale } }, { upsert: true });
    res.json({ settings: await getApiSaleSettings() });
  } catch (e) { next(e); }
});

router.get("/season", async (_req, res, next) => {
  try {
    const { getSeasonSettings, resolveSeason } = require("../lib/season");
    const settings = await getSeasonSettings();
    res.json({ settings, live: resolveSeason(settings) });
  } catch (e) { next(e); }
});

router.put("/season", async (req, res, next) => {
  try {
    const { getSeasonSettings, resolveSeason } = require("../lib/season");
    const b = req.body || {};
    if (!["auto", "off", "blackfriday", "christmas", "holiday"].includes(b.mode)) {
      return res.status(400).json({ error: "mode must be auto, off, blackfriday, christmas or holiday" });
    }
    const endsAt = b.endsAt ? new Date(b.endsAt) : null;
    if (endsAt && Number.isNaN(endsAt.getTime())) return res.status(400).json({ error: "Invalid end date" });
    const season = {
      mode: b.mode,
      holidayName: String(b.holidayName || "").trim().slice(0, 60),
      message: String(b.message || "").trim().slice(0, 160),
      code: String(b.code || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 40),
      snow: b.snow !== false,
      endsAt,
    };
    await StoreSettings.updateOne({ key: "store" }, { $set: { season } }, { upsert: true });
    const settings = await getSeasonSettings();
    res.json({ settings, live: resolveSeason(settings) });
  } catch (e) { next(e); }
});

// ---- Pinterest ---------------------------------------------------------------
router.get("/pinterest", async (_req, res, next) => {
  try {
    const { getPinterestSettings, MAX_BOARDS } = require("../lib/pinterest");
    res.json({ settings: await getPinterestSettings(), maxBoards: MAX_BOARDS });
  } catch (e) { next(e); }
});

router.put("/pinterest", async (req, res, next) => {
  try {
    const { getPinterestSettings, cleanPinterest, MAX_BOARDS } = require("../lib/pinterest");
    const { value, error } = cleanPinterest(req.body || {});
    if (error) return res.status(400).json({ error });
    if (value.welcomeCode && !(await Coupon.exists({ code: value.welcomeCode }))) {
      return res.status(400).json({ error: `There is no coupon called ${value.welcomeCode}. Create it under Coupons first.` });
    }
    await StoreSettings.updateOne({ key: "store" }, { $set: { pinterest: value } }, { upsert: true });
    res.json({ settings: await getPinterestSettings(), maxBoards: MAX_BOARDS });
  } catch (e) { next(e); }
});

router.get("/volume-tiers", async (_req, res, next) => {
  try { res.json({ tiers: await require("../lib/pricing").getVolumeTiers() }); } catch (e) { next(e); }
});

router.put("/volume-tiers", async (req, res, next) => {
  try {
    const raw = Array.isArray(req.body?.tiers) ? req.body.tiers : null;
    if (!raw || raw.length > 6) return res.status(400).json({ error: "tiers must be an array of up to 6 items" });
    const tiers = raw.map((t) => ({ minItems: Math.floor(Number(t.minItems)), percent: Number(t.percent) }));
    if (tiers.some((t) => !(t.minItems >= 2) || !(t.percent >= 1 && t.percent <= 60))) {
      return res.status(400).json({ error: "Each tier needs minItems ≥ 2 and a percent between 1 and 60" });
    }
    tiers.sort((a, b) => a.minItems - b.minItems);
    for (let i = 1; i < tiers.length; i++) {
      if (tiers[i].minItems === tiers[i - 1].minItems || tiers[i].percent < tiers[i - 1].percent) {
        return res.status(400).json({ error: "Larger bundles must have a higher discount" });
      }
    }
    await StoreSettings.updateOne({ key: "store" }, { $set: { volumeTiers: tiers } }, { upsert: true });
    res.json({ tiers });
  } catch (e) { next(e); }
});

// ---- Testimonials moderation -------------------------------------------------
router.get("/testimonials", async (req, res, next) => {
  try {
    const status = ["pending", "approved", "rejected"].includes(req.query.status) ? req.query.status : "pending";
    const rows = await Testimonial.find({ status }).sort({ createdAt: -1 }).limit(100);
    // Admins see the email so they can follow up.
    res.json({ data: rows.map((t) => ({ ...t.toJSON(), email: t.email })) });
  } catch (e) { next(e); }
});

router.put("/testimonials/:id", async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: "Not found" });
    const set = {};
    if (["pending", "approved", "rejected"].includes(req.body?.status)) set.status = req.body.status;
    if (typeof req.body?.quote === "string" && req.body.quote.trim()) set.quote = req.body.quote.trim().slice(0, 600);
    const t = await Testimonial.findByIdAndUpdate(req.params.id, { $set: set }, { new: true });
    if (!t) return res.status(404).json({ error: "Not found" });
    res.json({ data: t.toJSON() });
  } catch (e) { next(e); }
});

router.delete("/testimonials/:id", async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: "Not found" });
    await Testimonial.deleteOne({ _id: req.params.id });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// ---- Fabric requests ---------------------------------------------------------
router.get("/fabric-requests", async (req, res, next) => {
  try {
    const q = ["new", "planned", "done", "declined"].includes(req.query.status) ? { status: req.query.status } : {};
    res.json({ data: (await FabricRequest.find(q).sort({ createdAt: -1 }).limit(200)).map((r) => r.toJSON()) });
  } catch (e) { next(e); }
});

router.put("/fabric-requests/:id", async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: "Not found" });
    const set = {};
    if (["new", "planned", "done", "declined"].includes(req.body?.status)) set.status = req.body.status;
    if (typeof req.body?.adminNote === "string") set.adminNote = req.body.adminNote.slice(0, 1000);
    const r = await FabricRequest.findByIdAndUpdate(req.params.id, { $set: set }, { new: true });
    if (!r) return res.status(404).json({ error: "Not found" });
    res.json({ data: r.toJSON() });
  } catch (e) { next(e); }
});

// ---- Email list --------------------------------------------------------------
router.get("/subscribers", async (_req, res, next) => {
  try {
    const [total, active, newDrops, sales] = await Promise.all([
      Subscriber.countDocuments(),
      Subscriber.countDocuments({ unsubscribedAt: null }),
      Subscriber.countDocuments({ unsubscribedAt: null, topics: "new_drops" }),
      Subscriber.countDocuments({ unsubscribedAt: null, topics: "sales" }),
    ]);
    res.json({ total, active, newDrops, sales });
  } catch (e) { next(e); }
});

// Announce a product to everyone subscribed to a topic. Explicit admin action only.
router.post("/subscribers/notify", async (req, res, next) => {
  try {
    const topic = req.body?.topic;
    if (!["new_drops", "sales"].includes(topic)) return res.status(400).json({ error: "topic must be new_drops or sales" });
    if (!isId(req.body?.productId)) return res.status(400).json({ error: "productId is required" });
    const product = await Product.findById(req.body.productId);
    if (!product) return res.status(404).json({ error: "Product not found" });

    const recipients = await Subscriber.find({ unsubscribedAt: null, topics: topic }).select("email unsubscribeToken").limit(5000).lean();
    const onSale = product.compareAtPrice && product.compareAtPrice > product.price;
    const subject = String(req.body?.subject || (topic === "sales" ? `On sale: ${product.name}` : `New on FabricNow: ${product.name}`)).replace(/[\r\n]/g, " ").slice(0, 150);
    const url = `${FRONTEND_URL}/product/${product._id}`;
    const sent = await sendBatch(recipients, (r) => ({
      subject,
      html: wrap(subject, `${product.image && /^https?:/.test(product.image) ? `<p><img src="${esc(product.image)}" alt="" style="max-width:100%;border-radius:12px"></p>` : ""}<p>${esc(product.name)} — <strong>$${product.price.toFixed(2)}</strong>${onSale ? ` <s style="color:#6b7280">$${product.compareAtPrice.toFixed(2)}</s>` : ""}</p>${button(url, "View it")}`, r.unsubscribeToken),
    }));
    res.json({ recipients: recipients.length, sent });
  } catch (e) { next(e); }
});

// ---- Send email from the support mailbox --------------------------------------
const EmailCampaign = require("../models/EmailCampaign");
const { getConfig: smtpConfig, verifySmtp, sendSmtp } = require("../lib/smtpMail");

const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
const MAX_CUSTOM = 100;
const MAX_AUDIENCE = 2000;

// Makes links clickable in admin-written text. Input is HTML-escaped FIRST,
// then only these patterns are turned into anchors, so nothing else can inject
// markup. Supported: [label](https://url), [label](mailto:a@b.c), bare
// https:// and www. addresses, and bare email addresses.
const LINK_RE = /\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)|(https?:\/\/[^\s<]+)|(\bwww\.[^\s<]+)|(\b[\w.+-]+@[\w-]+\.[\w.-]*\w)/g;
const LINK_STYLE = "color:#d97706;text-decoration:underline";

function linkify(escaped) {
  return escaped.replace(LINK_RE, (m, label, mdUrl, bareUrl, www, mail) => {
    if (mdUrl) return `<a href="${mdUrl}" style="${LINK_STYLE}">${label}</a>`;
    if (mail) return `<a href="mailto:${mail}" style="${LINK_STYLE}">${mail}</a>`;
    // Peel trailing punctuation / escaped quotes off a bare address.
    let url = bareUrl || www;
    let tail = "";
    for (;;) {
      const t = url.match(/(&quot;|&#39;|&gt;|&lt;|[.,;:!?)\]'"])$/);
      if (!t) break;
      tail = t[1] + tail;
      url = url.slice(0, -t[1].length);
    }
    if (!url) return m;
    const href = www ? `https://${url}` : url;
    return `<a href="${href}" style="${LINK_STYLE}">${url}</a>${tail}`;
  });
}

// Plain-text version: "[label](url)" becomes "label (url)".
const plainLinks = (t) => String(t).replace(/\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/g, "$1 ($2)");

function paragraphs(text) {
  return String(text)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px;line-height:1.55">${linkify(esc(p)).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

const httpsUrl = (v) => {
  const u = String(v || "").trim();
  return /^https:\/\/[^\s"'<>]+$/i.test(u) && u.length <= 500 ? u : "";
};

async function getBranding() {
  const doc = await StoreSettings.findOne({ key: "store" }).lean();
  return { bannerUrl: "", bannerLink: "", bannerAlt: "", signature: "", signatureImageUrl: "", ...(doc?.emailBranding || {}) };
}

// Banner on top, message, signature, then (for subscriber lists) an unsubscribe line.
function renderEmail(subject, body, unsubToken, branding = {}, { banner = false, signature = false } = {}) {
  const showBanner = banner && branding.bannerUrl;
  const sigText = signature ? String(branding.signature || "").trim() : "";
  const sigImg = signature ? branding.signatureImageUrl : "";

  const bannerHtml = showBanner
    ? (() => {
        const img = `<img src="${esc(branding.bannerUrl)}" alt="${esc(branding.bannerAlt || "")}" width="560" style="display:block;width:100%;max-width:560px;height:auto;border:0;border-radius:10px">`;
        return `<div style="margin:0 0 20px">${branding.bannerLink ? `<a href="${esc(branding.bannerLink)}">${img}</a>` : img}</div>`;
      })()
    : "";
  const sigHtml = sigText || sigImg
    ? `<div style="margin-top:24px;padding-top:14px;border-top:1px solid #e5e7eb;font-size:14px;color:#374151">${
        sigImg ? `<img src="${esc(sigImg)}" alt="" style="display:block;max-width:180px;height:auto;margin:0 0 8px;border:0">` : ""
      }${sigText ? linkify(esc(sigText)).replace(/\n/g, "<br>") : ""}</div>`
    : "";
  const unsubHtml = unsubToken
    ? `<p style="margin-top:28px;font-size:12px;color:#6b7280">You're receiving this because you signed up at FabricNow. <a href="${unsubscribeUrl(unsubToken)}">Unsubscribe</a></p>`
    : "";

  const html = `<div style="font-family:system-ui,Arial,sans-serif;max-width:560px;margin:auto;color:#1f2937">${bannerHtml}${paragraphs(body)}${sigHtml}${unsubHtml}</div>`;
  const text = [plainLinks(body), sigText && `-- \n${plainLinks(sigText)}`, unsubToken && `Unsubscribe: ${unsubscribeUrl(unsubToken)}`].filter(Boolean).join("\n\n");
  return { html, text };
}

router.get("/email/status", async (_req, res, next) => {
  try {
    const c = smtpConfig();
    const history = await EmailCampaign.find().sort({ createdAt: -1 }).limit(15);
    res.json({
      configured: c.configured,
      from: c.configured ? c.user : null,
      host: c.host,
      port: c.port,
      history: history.map((h) => h.toJSON()),
    });
  } catch (e) { next(e); }
});

// Branding (banner + signature) ----------------------------------------------
router.get("/email/branding", async (_req, res, next) => {
  try { res.json({ branding: await getBranding() }); } catch (e) { next(e); }
});

router.put("/email/branding", async (req, res, next) => {
  try {
    const b = req.body || {};
    const emailBranding = {
      bannerUrl: httpsUrl(b.bannerUrl),
      bannerLink: httpsUrl(b.bannerLink),
      bannerAlt: String(b.bannerAlt || "").trim().slice(0, 120),
      signature: String(b.signature || "").trim().slice(0, 1000),
      signatureImageUrl: httpsUrl(b.signatureImageUrl),
    };
    if (b.bannerLink && !emailBranding.bannerLink) return res.status(400).json({ error: "The banner link must start with https://" });
    await StoreSettings.updateOne({ key: "store" }, { $set: { emailBranding } }, { upsert: true });
    res.json({ branding: await getBranding() });
  } catch (e) { next(e); }
});

// Hosts a banner / signature image so email clients can load it.
const os = require("os");
const fs = require("fs");
const multer = require("multer");
const { uploadImage } = require("../lib/cloudinary");
const emailImageUpload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: 3 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(png|jpe?g|gif|webp)$/i.test(file.mimetype)),
});
router.post("/email/upload-image", emailImageUpload.single("image"), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: "Choose a PNG, JPG, GIF or WebP image under 3 MB." });
    try {
      const asset = await uploadImage(req.file.path);
      res.json({ url: asset.secureUrl });
    } finally {
      fs.promises.unlink(req.file.path).catch(() => {});
    }
  } catch (e) {
    if (e.status === 503) return res.status(503).json({ error: e.message });
    next(e);
  }
});

// Checks the saved login against the mail server and sends a real test message
// (using the subject/message/banner/signature currently on screen, if any).
router.post("/email/test", async (req, res, next) => {
  try {
    const b = req.body || {};
    const to = String(b.to || "").trim().toLowerCase();
    if (!EMAIL_RE.test(to)) return res.status(400).json({ error: "Enter a valid email address to send the test to." });
    await verifySmtp();
    const subject = String(b.subject || "").replace(/[\r\n]/g, " ").trim().slice(0, 200) || "FabricNow test email";
    const body = String(b.body || "").trim().slice(0, 20000) || "This is a test from your FabricNow admin. If you can read this, email sending works.";
    const { html, text } = renderEmail(subject, body, null, await getBranding(), { banner: b.includeBanner !== false, signature: b.includeSignature !== false });
    await sendSmtp({ to, subject, html, text });
    res.json({ ok: true });
  } catch (e) {
    if (e.friendly) return res.status(400).json({ error: e.message });
    next(e);
  }
});

router.post("/email/send", async (req, res, next) => {
  try {
    const b = req.body || {};
    const subject = String(b.subject || "").replace(/[\r\n]/g, " ").trim().slice(0, 200);
    const body = String(b.body || "").trim().slice(0, 20000);
    if (!subject) return res.status(400).json({ error: "Add a subject." });
    if (!body) return res.status(400).json({ error: "Write a message." });
    if (!smtpConfig().configured) return res.status(400).json({ error: "Email isn't set up yet. Add the email address and password under AI & API Keys → Support email." });

    const audience = b.audience;
    let recipients;
    if (audience === "custom") {
      const list = [...new Set(String(Array.isArray(b.to) ? b.to.join(",") : b.to || "").split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
      const bad = list.filter((e) => !EMAIL_RE.test(e));
      if (!list.length) return res.status(400).json({ error: "Add at least one recipient." });
      if (bad.length) return res.status(400).json({ error: `Not a valid email: ${bad.slice(0, 3).join(", ")}` });
      if (list.length > MAX_CUSTOM) return res.status(400).json({ error: `Up to ${MAX_CUSTOM} addresses at a time.` });
      recipients = list.map((email) => ({ email }));
    } else if (["subscribers", "new_drops", "sales"].includes(audience)) {
      const q = { unsubscribedAt: null, ...(audience === "subscribers" ? {} : { topics: audience }) };
      recipients = await Subscriber.find(q).select("email unsubscribeToken").limit(MAX_AUDIENCE).lean();
      if (!recipients.length) return res.status(400).json({ error: "Nobody is subscribed to that list yet." });
    } else {
      return res.status(400).json({ error: "Choose who to send to." });
    }

    // Fail fast on a bad login rather than starting a send that cannot work.
    await verifySmtp();

    const branding = await getBranding();
    const opts = { banner: b.includeBanner !== false, signature: b.includeSignature !== false };
    const campaign = await EmailCampaign.create({ subject, audience, total: recipients.length, sentBy: req.user.sub });
    res.status(202).json({ queued: recipients.length, id: campaign.id });

    // Send in the background, gently, so one request never hangs on a big list.
    (async () => {
      let sent = 0, failed = 0, lastError = "", authFails = 0;
      for (const r of recipients) {
        try {
          const { html, text } = renderEmail(subject, body, r.unsubscribeToken, branding, opts);
          await sendSmtp({
            to: r.email,
            subject,
            html,
            text,
            ...(r.unsubscribeToken ? { headers: { "List-Unsubscribe": `<${unsubscribeUrl(r.unsubscribeToken)}>` } } : {}),
          });
          sent++; authFails = 0;
        } catch (err) {
          failed++; lastError = err.message.slice(0, 300);
          if (err.code === "EAUTH" && ++authFails >= 3) break; // wrong password: stop instead of hammering the server
        }
        await new Promise((ok) => setTimeout(ok, 250));
      }
      await EmailCampaign.updateOne({ _id: campaign._id }, { $set: { sent, failed, lastError, status: sent === 0 && failed ? "failed" : "done" } });
    })().catch((err) => console.error("[email] campaign crashed:", err.message));
  } catch (e) {
    if (e.friendly) return res.status(400).json({ error: e.message });
    next(e);
  }
});

module.exports = router;
