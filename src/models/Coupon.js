const { Schema, model } = require("mongoose");

const couponSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 40 },
    description: { type: String, default: "", trim: true, maxlength: 200 },
    type: { type: String, enum: ["percent", "fixed"], required: true },
    // percent: 1–90, fixed: USD amount off the cart
    value: { type: Number, required: true, min: 0.01 },
    minSubtotal: { type: Number, default: 0, min: 0 },
    // null = unlimited. Counted when an order is actually paid.
    maxUses: { type: Number, default: null, min: 1 },
    usedCount: { type: Number, default: 0, min: 0 },
    // How many paid orders one account may use this on (0 = unlimited).
    perUserLimit: { type: Number, default: 1, min: 0 },
    startsAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    active: { type: Boolean, default: true },
    firstOrderOnly: { type: Boolean, default: false },
    // Restrict to one account / one email (referral + welcome codes).
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    email: { type: String, default: null, lowercase: true, trim: true },
    source: { type: String, enum: ["admin", "referral", "welcome"], default: "admin" },
  },
  { timestamps: true }
);

couponSchema.set("toJSON", {
  transform: (_d, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

module.exports = model("Coupon", couponSchema);
