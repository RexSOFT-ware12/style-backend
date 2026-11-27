/**
 * One-off cleanup: permanently deletes the invented placeholder reviews that
 * older versions of the backend auto-created on every product (they have no
 * linked user account). Real reviews written by customers are never touched.
 *
 * They are already hidden from the storefront; this just removes the rows.
 *
 *   node scripts/remove-generated-reviews.js           # dry run: shows counts only
 *   node scripts/remove-generated-reviews.js --apply   # actually deletes
 */
require("dotenv").config();
const { connectDB, mongoose } = require("../src/db");
const Product = require("../src/models/Product");

async function run() {
  const apply = process.argv.includes("--apply");
  await connectDB();
  const products = await Product.find({ reviews: { $elemMatch: { userId: null } } }).select("name reviews");
  let total = 0;
  for (const p of products) {
    const fake = p.reviews.filter((r) => !r.userId).length;
    total += fake;
    console.log(`${apply ? "removing" : "would remove"} ${fake} from "${p.name}"`);
    if (apply) {
      p.reviews = p.reviews.filter((r) => r.userId);
      await p.save();
    }
  }
  console.log(`${apply ? "Removed" : "Would remove"} ${total} placeholder review(s) from ${products.length} product(s).`);
  if (!apply && total) console.log("Run again with --apply to delete them.");
  await mongoose.disconnect();
}

run().catch((err) => { console.error(err); process.exit(1); });
