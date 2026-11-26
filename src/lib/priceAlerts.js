const Subscriber = require("../models/Subscriber");
const { sendBatch, FRONTEND_URL, esc, wrap, button } = require("./storeMail");

/** Email people who are watching this product (from their wishlist) when its price drops. */
async function notifyPriceDrop(product, oldPrice) {
  const watchers = await Subscriber.find({
    unsubscribedAt: null,
    topics: "sales",
    watchProductIds: product._id,
  }).select("email unsubscribeToken").limit(2000).lean();
  if (!watchers.length) return 0;
  const url = `${FRONTEND_URL}/product/${product._id}`;
  return sendBatch(watchers, (r) => ({
    subject: `Price drop: ${product.name} is now $${product.price.toFixed(2)}`,
    html: wrap(
      "An item on your wishlist just dropped in price",
      `<p>${esc(product.name)} went from <s style="color:#6b7280">$${oldPrice.toFixed(2)}</s> to <strong>$${product.price.toFixed(2)}</strong>.</p>${button(url, "View it")}`,
      r.unsubscribeToken
    ),
  }));
}

module.exports = { notifyPriceDrop };
