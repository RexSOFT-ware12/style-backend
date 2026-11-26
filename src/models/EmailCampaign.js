const { Schema, model } = require("mongoose");

// Log of emails sent from Admin → Send Email.
const schema = new Schema(
  {
    subject: { type: String, required: true, maxlength: 200 },
    audience: { type: String, enum: ["custom", "subscribers", "new_drops", "sales", "test"], required: true },
    total: { type: Number, default: 0 },
    sent: { type: Number, default: 0 },
    failed: { type: Number, default: 0 },
    status: { type: String, enum: ["sending", "done", "failed"], default: "sending" },
    lastError: { type: String, default: "", maxlength: 300 },
    sentBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);
schema.set("toJSON", { transform: (_d, r) => { r.id = r._id.toString(); delete r._id; delete r.__v; return r; } });
module.exports = model("EmailCampaign", schema);
