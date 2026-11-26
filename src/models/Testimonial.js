const { Schema, model } = require("mongoose");

// Real customer quotes. Nothing is shown publicly until an admin approves it.
const schema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    role: { type: String, default: "", trim: true, maxlength: 80 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    rating: { type: Number, required: true, min: 1, max: 5 },
    quote: { type: String, required: true, trim: true, maxlength: 600 },
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    // True when the sender has a paid order (shown as "Verified buyer").
    verifiedBuyer: { type: Boolean, default: false },
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending", index: true },
  },
  { timestamps: true }
);
schema.set("toJSON", { transform: (_d, r) => { r.id = r._id.toString(); delete r._id; delete r.__v; delete r.email; return r; } });
module.exports = model("Testimonial", schema);
