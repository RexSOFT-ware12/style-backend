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
  },
  { timestamps: true }
);

module.exports = model("StoreSettings", settingsSchema);
