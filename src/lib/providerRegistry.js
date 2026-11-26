// The ONLY settings an admin may change from the dashboard. It's a strict
// allow-list on purpose: the dashboard must never be able to overwrite things
// like JWT_SECRET, MONGODB_URI or payment-provider keys.
//
//  secret          — encrypted at rest, never shown again (only the last 4 chars)
//  needsRestart    — the code reads this value once at startup, so a change only
//                    takes effect after the next deploy/restart
//  sharedWithGarmentService — also handed to garment-service through
//                    GET /api/internal/provider-keys
const PROVIDER_GROUPS = [
  {
    id: "smtp",
    label: "Support email (SMTP)",
    description: "Sends the emails you write from Admin → Send Email, from your own mailbox (for example support@fabricnow.pro on Hostinger). The password is stored encrypted and never shown again.",
    fields: [
      { name: "SMTP_HOST", label: "SMTP server", secret: false, placeholder: "smtp.hostinger.com" },
      { name: "SMTP_PORT", label: "Port (465 = SSL, 587 = STARTTLS)", secret: false, placeholder: "465" },
      { name: "SMTP_USER", label: "Email address (login)", secret: false, placeholder: "support@fabricnow.pro" },
      { name: "SMTP_PASS", label: "Email password", secret: true },
      { name: "SMTP_FROM_NAME", label: "Sender name", secret: false, placeholder: "FabricNow Support" },
    ],
  },
  {
    id: "openai",
    label: "OpenAI",
    description: "Used by Fibo, Pose Tool, pattern design, the workspace assistant and garment part segmentation.",
    fields: [
      { name: "OPENAI_API_KEY", label: "API key", secret: true, sharedWithGarmentService: true },
      { name: "OPENAI_ASSISTANT_MODEL", label: "Workspace assistant model", secret: false, placeholder: "gpt-4o-mini" },
      { name: "OPENAI_FIBO_MODEL", label: "Fibo chat model", secret: false, placeholder: "gpt-4o-mini" },
      { name: "OPENAI_POSE_MODEL", label: "Pose Tool vision model", secret: false, placeholder: "gpt-4o-mini" },
      { name: "OPENAI_IMAGE_MODEL", label: "Pose Tool image model", secret: false, placeholder: "gpt-image-2.5-sunburst" },
    ],
  },
  {
    id: "anthropic",
    label: "Claude (Anthropic)",
    description: "Claude vision / workspace AI.",
    fields: [
      { name: "ANTHROPIC_API_KEY", label: "API key", secret: true },
      { name: "ANTHROPIC_VISION_MODEL", label: "Vision model", secret: false, placeholder: "claude-sonnet-4-5" },
      { name: "AI_VISION_PROVIDER", label: "Vision provider", secret: false, placeholder: "auto" },
    ],
  },
  {
    id: "huggingface",
    label: "Hugging Face / segmentation",
    description: "Hosted garment-part segmentation.",
    fields: [
      { name: "HF_TOKEN", label: "Hugging Face token", secret: true, sharedWithGarmentService: true },
      { name: "GARMENT_SEGMENTATION_URL", label: "Segmentation service URL", secret: false, sharedWithGarmentService: true },
      { name: "GARMENT_SEGMENTATION_TOKEN", label: "Segmentation service token", secret: true, sharedWithGarmentService: true },
    ],
  },
  {
    id: "photos",
    label: "Photo search",
    description: "Inspiration Library + gallery photos.",
    fields: [
      { name: "UNSPLASH_ACCESS_KEY", label: "Unsplash access key", secret: true },
      { name: "PEXELS_API_KEY", label: "Pexels API key", secret: true },
    ],
  },
  {
    id: "pinterest",
    label: "Pinterest",
    description: "Company-scoped Pinterest connection.",
    fields: [
      { name: "PINTEREST_CLIENT_ID", label: "Client ID", secret: false },
      { name: "PINTEREST_CLIENT_SECRET", label: "Client secret", secret: true },
    ],
  },
];

const FIELD_BY_NAME = new Map();
for (const g of PROVIDER_GROUPS) for (const f of g.fields) FIELD_BY_NAME.set(f.name, { ...f, group: g.id });

module.exports = { PROVIDER_GROUPS, FIELD_BY_NAME, isManageable: (name) => FIELD_BY_NAME.has(name) };
