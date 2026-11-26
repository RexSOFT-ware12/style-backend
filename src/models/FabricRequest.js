const { Schema, model } = require("mongoose");

const schema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    fabricType: { type: String, default: "", trim: true, maxlength: 120 },
    description: { type: String, required: true, trim: true, maxlength: 3000 },
    referenceUrl: { type: String, default: "", trim: true, maxlength: 500 },
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    status: { type: String, enum: ["new", "planned", "done", "declined"], default: "new", index: true },
    adminNote: { type: String, default: "", maxlength: 1000 },
  },
  { timestamps: true }
);
schema.set("toJSON", { transform: (_d, r) => { r.id = r._id.toString(); delete r._id; delete r.__v; return r; } });
module.exports = model("FabricRequest", schema);
