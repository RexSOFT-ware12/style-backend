const crypto = require("crypto");
const { sendMail } = require("./mailer");

const FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");
const API_URL = (process.env.PUBLIC_API_URL || "http://localhost:4000").replace(/\/$/, "");

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const newToken = () => crypto.randomBytes(24).toString("hex");
const unsubscribeUrl = (token) => `${API_URL}/api/subscribers/unsubscribe?token=${token}`;

function wrap(title, bodyHtml, token) {
  return `<div style="font-family:system-ui,Arial,sans-serif;max-width:560px;margin:auto;color:#1f2937">
  <h2 style="margin:0 0 12px">${esc(title)}</h2>${bodyHtml}
  ${token ? `<p style="margin-top:32px;font-size:12px;color:#6b7280">You're receiving this because you signed up at FabricNow. <a href="${unsubscribeUrl(token)}">Unsubscribe</a></p>` : ""}
  </div>`;
}

function button(href, label) {
  return `<p><a href="${esc(href)}" style="display:inline-block;background:#f59e0b;color:#111;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">${esc(label)}</a></p>`;
}

// Sends one email per recipient, a few at a time, never throwing.
async function sendBatch(recipients, build, concurrency = 5) {
  let sent = 0;
  for (let i = 0; i < recipients.length; i += concurrency) {
    const chunk = recipients.slice(i, i + concurrency);
    const results = await Promise.all(chunk.map(async (r) => {
      const { subject, html } = build(r);
      return sendMail({ to: r.email, subject, html });
    }));
    sent += results.filter(Boolean).length;
  }
  return sent;
}

module.exports = { FRONTEND_URL, API_URL, esc, newToken, unsubscribeUrl, wrap, button, sendBatch, sendMail };
