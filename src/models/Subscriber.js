const { Schema, model } = require("mongoose");

const schema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    // new_drops: new fabrics · sales: price drops/sales · welcome: list signup
    topics: { type: [String], default: ["new_drops", "sales"] },
    // Products this person wants price-drop alerts for (from their wishlist).
    watchProductIds: { type: [Schema.Types.ObjectId], default: [] },
    unsubscribeToken: { type: String, required: true },
    unsubscribedAt: { type: Date, default: null },
    welcomeCouponSent: { type: Boolean, default: false },
    source: { type: String, default: "site", maxlength: 40 },
  },
  { timestamps: true }
);
module.exports = model("Subscriber", schema);
