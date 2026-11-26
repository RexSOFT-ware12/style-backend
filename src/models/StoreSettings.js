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
