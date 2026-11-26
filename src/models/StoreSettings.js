const { Schema, model } = require("mongoose");

// Single-document store settings (key = "store").
const tierSchema = new Schema(
  { minItems: { type: Number, required: true, min: 2 }, percent: { type: Number, required: true, min: 1, max: 60 } },
  { _id: false }
);

const settingsSchema = new Schema(
  {
    key: { type: String, default: "store", unique: true },
    volumeTiers: {
      type: [tierSchema],
      default: [
        { minItems: 3, percent: 10 },
        { minItems: 5, percent: 20 },
      ],
    },
    // Discount on the FIRST month of a self-serve API plan (Paystack then
    // renews at the normal plan price). Controlled from the admin dashboard.
    apiSale: {
      active: { type: Boolean, default: false },
      percent: { type: Number, default: 30, min: 1, max: 90 },
      tiers: { type: [String], default: ["growth"] },
      label: { type: String, default: "Black Friday sale", trim: true, maxlength: 40 },
      endsAt: { type: Date, default: null },
    },
    // Banner and signature attached to emails sent from Admin → Send Email.
    emailBranding: {
      bannerUrl: { type: String, default: "", maxlength: 500 },
      bannerLink: { type: String, default: "", maxlength: 500 },
      bannerAlt: { type: String, default: "", maxlength: 120 },
      signature: { type: String, default: "", maxlength: 1000 },
      signatureImageUrl: { type: String, default: "", maxlength: 500 },
    },
    // Seasonal storefront theme. "auto" follows the calendar; the others are
    // switched on by hand from the admin dashboard.
    season: {
      mode: { type: String, enum: ["auto", "off", "blackfriday", "christmas", "holiday"], default: "auto" },
      holidayName: { type: String, default: "", trim: true, maxlength: 60 },
      message: { type: String, default: "", trim: true, maxlength: 160 },
      code: { type: String, default: "", trim: true, uppercase: true, maxlength: 40 },
      snow: { type: Boolean, default: true },
      // Optional: the theme switches itself off after this moment.
      endsAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

module.exports = model("StoreSettings", settingsSchema);
