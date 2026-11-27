const { Schema, model } = require("mongoose");

const digitalFileSchema = new Schema(
  {
    fileName: String, // internal storage filename or Cloudinary public ID — never sent to the storefront
    originalName: String,
    size: Number,
    // Keep legacy values readable so old records can request re-upload.
    storage: { type: String, enum: ["cloudinary", "gcs", "local"], default: "local" },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const reviewSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    reviewerName: { type: String, required: true, trim: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, default: "", trim: true },
    verifiedPurchase: { type: Boolean, default: true },
    // New reviews wait for admin approval. Older rows have no status (treated as approved).
    status: { type: String, enum: ["pending", "approved", "rejected"], default: undefined },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const productSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    sku: { type: String, trim: true },
    price: { type: Number, required: true, default: 0 },
    // Original price. When higher than `price` the storefront shows a sale badge + strike-through.
    compareAtPrice: { type: Number, default: null },
    category: { type: String, default: "Uncategorized", trim: true },
    brand: { type: String, default: "FabricNow", trim: true },
    style: { type: String, default: "", trim: true },
    fabric: { type: String, default: "", trim: true },
    color: { type: String, default: "", trim: true },
    size: { type: String, default: "", trim: true },
    description: { type: String, default: "" },
    // Link to this product's pin on Pinterest — shown as a "View on Pinterest"
    // icon/button on the storefront product page when set. Optional.
    pinterestUrl: { type: String, default: "", trim: true },
    // Primary hero shot — the fabric shown made up / worn on an AI model.
    // Kept in sync with heroImages[0] for any code that only reads this
    // single field (cart line items, product cards, etc.).
    image: { type: String, default: "/images/NoImage.jpg" },
    // Full set of "on model" hero shots (1 or more) — these auto-swipe
    // together on the storefront product page, alongside fabricImage.
    heroImages: { type: [String], default: [] },
    // Close-up of the fabric itself (swatch/texture), shown as its own main image.
    fabricImage: { type: String, default: "" },
    // Gallery of additional on-model shots — the same garment styled/posed
    // different ways, shown as sub-images the shopper can click through.
    images: { type: [String], default: [] },
    digitalFile: { type: digitalFileSchema, default: null },
    // What kind of CLO3D file this is. "addon" = a tech pack or DXF pattern
    // sold alongside a garment (kept out of the shop grid, offered on the
    // garment's page via addOnIds).
    assetType: {
      type: String,
      enum: ["garment", "fabric", "trim", "pose", "render", "block", "addon"],
      default: "garment",
      index: true,
    },
    addOnKind: { type: String, enum: ["", "techpack", "dxf"], default: "" },
    // Add-on products (tech pack, DXF) offered on this product's page.
    addOnIds: { type: [{ type: Schema.Types.ObjectId, ref: "Product" }], default: [] },
    // CLO-SET share/viewer link for an in-browser 3D preview.
    closetUrl: { type: String, default: "", trim: true },
    // Sizes the pattern is graded to, e.g. ["XS","S","M","L","XL"].
    gradedSizes: { type: [String], default: [] },
    // Ready-made colourways saved in the project.
    colorways: {
      type: [new Schema({ name: { type: String, maxlength: 40 }, hex: { type: String, default: "" } }, { _id: false })],
      default: [],
    },
    featured: { type: Boolean, default: false },
    // Customer reviews, written only by verified buyers (see POST /:id/reviews).
    reviews: { type: [reviewSchema], default: [] },
  },
  { timestamps: true }
);

productSchema.set("toJSON", {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

module.exports = model("Product", productSchema);