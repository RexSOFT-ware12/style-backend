const express = require("express");
const path = require("path");
const Order = require("../models/Order");
const Product = require("../models/Product");
const User = require("../models/User");
const { requireAuth } = require("../middleware/auth");
const { DIGITAL_DIR } = require("../middleware/upload");
const { privateDownloadUrl } = require("../lib/cloudinary");
const { convertUsdToPaystackMinor, getCurrency, initializeTransaction, verifyTransaction } = require("../lib/paystack");
const { notifyPaymentInvoice } = require("../lib/notify");
const { priceCart } = require("../lib/pricing");
const Coupon = require("../models/Coupon");
const { issueCoupon } = require("../lib/coupons");
const { sendMail, FRONTEND_URL: SITE_URL, esc, wrap, button } = require("../lib/storeMail");

const router = express.Router();

const FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");

function serializeOrder(order) {
  const obj = order.toJSON ? order.toJSON() : order;
  return {
    id: obj.id,
    status: obj.status,
    total: obj.total,
    items: obj.items.map((i) => ({
      productId: String(i.productId),
      name: i.name,
      price: i.price,
      quantity: i.quantity,
    })),
    createdAt: obj.createdAt,
    paidAt: obj.paidAt || null,
  };
}

// ---------------------------------------------------------------------------
// POST /api/orders/checkout  (auth required)
// Body: { items: [{ productId, quantity }] }
// Creates a pending order priced from server-side product data (never trust
// client-submitted prices), then a Paystack checkout transaction. These are
// digital goods — no shipping/address collection.
// ---------------------------------------------------------------------------
router.post("/checkout", requireAuth, async (req, res, next) => {
  try {
    if (!process.env.PAYSTACK_SECRET_KEY) {
      return res.status(503).json({
        error: "Payments aren't configured yet. Set PAYSTACK_SECRET_KEY on the server.",
        code: "PAYSTACK_SECRET_MISSING",
      });
    }

    const { items, couponCode } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "items must be a non-empty array" });
    }

    // Storefront sticker carts use their stable SKU slug, ordinary catalog
    // products use Mongo IDs — priceCart resolves either form server-side so
    // prices, volume discounts and coupons are always computed here.
    let quote;
    try {
      quote = await priceCart(items, {
        couponCode,
        userId: req.user.sub,
        userEmail: req.user.email,
        requireDigital: true,
      });
    } catch (e) {
      if (e.status) return res.status(e.status).json({ error: e.message });
      throw e;
    }
    if (String(couponCode || "").trim() && quote.couponError) {
      return res.status(400).json({ error: quote.couponError, code: "COUPON_INVALID" });
    }

    const orderItems = quote.lines;
    const total = quote.total;
    const paystackAmountMinor = convertUsdToPaystackMinor(total);
    const currency = getCurrency();

    const order = await Order.create({
      userId: req.user.sub,
      items: orderItems,
      total,
      subtotal: quote.subtotal,
      volumeDiscount: quote.volumeDiscount,
      couponCode: quote.couponCode,
      couponDiscount: quote.couponDiscount,
      paystackAmountMinor,
      currency,
      status: "pending",
    });

    const transaction = await initializeTransaction({
      email: req.user.email,
      amount: paystackAmountMinor,
      callbackUrl: `${FRONTEND_URL}/checkout/success?order=${order.id}`,
      metadata: { orderId: order.id, userId: req.user.sub, product: "digital_order" },
    });

    order.paystackReference = transaction.reference;
    await order.save();

    res.json({ authorization_url: transaction.authorization_url, orderId: order.id, reference: transaction.reference });
  } catch (err) {
    if (err.code?.startsWith("PAYSTACK_")) {
      console.error("Paystack order checkout failed:", err.message);
      const status = err.statusCode === 504
        ? 504
        : ["PAYSTACK_SECRET_MISSING", "PAYSTACK_CURRENCY_UNSUPPORTED", "PAYSTACK_PRICE_MISSING", "PAYSTACK_PRICE_INVALID", "PAYSTACK_FX_RATE_MISSING"].includes(err.code)
          ? 503
          : 502;
      return res.status(status).json({ error: err.message, code: err.code });
    }
    next(err);
  }
});

// Runs once, when an order first becomes paid: redeem its coupon and, for a
// referred customer's first purchase, reward the person who referred them.
async function afterOrderPaid(order) {
  if (order.couponCode && !order.couponRedeemedAt) {
    await Coupon.updateOne({ code: order.couponCode }, { $inc: { usedCount: 1 } });
    order.couponRedeemedAt = new Date();
    await order.save();
  }
  const buyer = await User.findById(order.userId).select("name email referredBy");
  if (!buyer?.referredBy) return;
  const earlierPaid = await Order.countDocuments({ userId: order.userId, status: "paid", _id: { $ne: order._id } });
  if (earlierPaid > 0) return;
  const referrer = await User.findById(buyer.referredBy).select("name email");
  if (!referrer?.email) return;
  const coupon = await issueCoupon({
    prefix: "THANKS", percent: 10, days: 60, userId: referrer._id, source: "referral",
    description: "Referral reward — a friend made their first purchase",
  });
  if (!coupon) return;
  await sendMail({
    to: referrer.email,
    subject: "A friend you referred just bought — here's 10% off",
    html: wrap("Thanks for spreading the word!", `<p>Hi ${esc(referrer.name)}, someone you referred made their first purchase on FabricNow. Here's your reward code:</p><p style="font-size:22px;font-weight:700;letter-spacing:1px">${esc(coupon.code)}</p><p>10% off your next order. Valid for 60 days, one use.</p>${button(`${SITE_URL}/cart`, "Use it now")}`),
  });
}

router.processPaystackEvent = async function processPaystackEvent(event) {
  if (event.event === "charge.success" && event.data?.reference) {
    let metadata = event.data.metadata || {};
    if (typeof metadata === "string") {
      try {
        metadata = JSON.parse(metadata);
      } catch (error) {
        console.error("Paystack order webhook metadata is invalid JSON:", error.message);
        metadata = {};
      }
    }
    const orderId = /^[a-f\d]{24}$/i.test(String(metadata.orderId || "")) ? metadata.orderId : null;
    const order = await Order.findOne({
      $or: [
        { paystackReference: event.data.reference },
        ...(orderId ? [{ _id: orderId }] : []),
      ],
    });
    if (!order) return;
    const verified = await verifyTransaction(event.data.reference);
    if (
      verified.status === "success" &&
      String(verified.currency).toUpperCase() === getCurrency() &&
      Number(verified.amount) === order.paystackAmountMinor &&
      String(order.currency).toUpperCase() === getCurrency()
    ) {
      order.paystackReference = event.data.reference;
      if (order.status !== "paid") {
        order.status = "paid";
        order.paidAt = new Date();
        await order.save();
        await afterOrderPaid(order).catch((e) => console.error("Post-payment hooks failed:", e.message));
      }

      if (!order.invoiceEmailSentAt) {
        const user = await User.findById(order.userId).select("name email");
        if (!user?.email) {
          console.error("Could not send order invoice because the customer account has no email.", {
            orderId: order.id,
          });
          return;
        }
        const sent = await notifyPaymentInvoice(user, {
          invoiceNumber: order.id,
          reference: event.data.reference,
          paidAmountMinor: verified.amount,
          currency: verified.currency,
          paidAt: verified.paid_at || order.paidAt,
          items: order.items.map((item) => ({
            name: item.name,
            price: item.price,
            quantity: item.quantity,
          })),
          catalogTotalUsd: order.total,
        });
        if (sent) {
          order.invoiceEmailSentAt = new Date();
          await order.save();
        }
      }
    } else if (verified.status === "success") {
      console.error("Paystack order payment did not match the stored order.", {
        orderId: order.id,
        reference: event.data.reference,
        amount: verified.amount,
        currency: verified.currency,
      });
    }
  }
};

// ---------------------------------------------------------------------------
// GET /api/orders/me  (auth required) — "My Purchases" page data
// ---------------------------------------------------------------------------
router.get("/me", requireAuth, async (req, res, next) => {
  try {
    const orders = await Order.find({ userId: req.user.sub }).sort({ createdAt: -1 });
    res.json({ data: orders.map(serializeOrder) });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// GET /api/orders/:orderId/download/:productId  (auth required)
// The actual digital delivery: only works if the order belongs to the
// requesting user, is marked paid, and contains that product.
// ---------------------------------------------------------------------------
router.get("/:orderId/download/:productId", requireAuth, async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.orderId).catch(() => null);

    if (!order || String(order.userId) !== String(req.user.sub)) {
      return res.status(404).json({ error: "Order not found" });
    }
    if (order.status !== "paid") {
      return res.status(402).json({ error: "This order hasn't been paid yet" });
    }

    const item = order.items.find((i) => String(i.productId) === String(req.params.productId));
    if (!item) {
      return res.status(404).json({ error: "That product isn't part of this order" });
    }

    const product = await Product.findById(req.params.productId).catch(() => null);
    if (!product?.digitalFile) {
      return res.status(404).json({ error: "No digital file is attached to this product" });
    }

    const downloadName = product.digitalFile.originalName || `${product.name}.zip`;

    if (product.digitalFile.storage === "cloudinary") {
      return res.redirect(privateDownloadUrl(product.digitalFile.fileName));
    }

    if (product.digitalFile.storage === "gcs") {
      return res.status(410).json({
        error: "This download must be re-uploaded to Cloudinary before it can be delivered.",
      });
    }

    // Keep serving older files still present on this instance's local disk.
    const filePath = path.join(DIGITAL_DIR, product.digitalFile.fileName);
    res.download(filePath, downloadName, (err) => {
      if (err && !res.headersSent) {
        console.error("Download error:", err);
        res.status(500).json({ error: "Could not deliver the file" });
      }
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;