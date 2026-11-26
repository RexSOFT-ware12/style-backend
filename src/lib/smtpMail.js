// Sends admin-written email through the store's own mailbox over SMTP
// (e.g. support@fabricnow.pro on Hostinger). Credentials come from
// process.env.SMTP_* — set from Admin → AI & API Keys (encrypted at rest).
const nodemailer = require("nodemailer");

function getConfig() {
  const user = (process.env.SMTP_USER || "").trim();
  const pass = process.env.SMTP_PASS || "";
  const port = Number(process.env.SMTP_PORT) || 465;
  return {
    host: (process.env.SMTP_HOST || "smtp.hostinger.com").trim(),
    port,
    secure: port === 465,
    user,
    pass,
    fromName: (process.env.SMTP_FROM_NAME || "FabricNow Support").trim(),
    configured: Boolean(user && pass),
  };
}

// One transporter per distinct config; rebuilt automatically when the admin
// changes a setting (secrets refresh into process.env every minute).
let cached = { key: "", transport: null };
function transporter() {
  const c = getConfig();
  const key = [c.host, c.port, c.user, c.pass].join("|");
  if (cached.key !== key) {
    if (cached.transport) cached.transport.close();
    cached = {
      key,
      transport: nodemailer.createTransport({
        host: c.host,
        port: c.port,
        secure: c.secure,
        auth: { user: c.user, pass: c.pass },
        pool: true,
        maxConnections: 2,
        connectionTimeout: 15_000,
        greetingTimeout: 15_000,
        socketTimeout: 30_000,
      }),
    };
  }
  return cached.transport;
}

/** Turns a nodemailer error into something an admin can act on. */
function explain(err) {
  const c = getConfig();
  const code = err?.code || "";
  const resp = String(err?.response || err?.message || "");
  if (code === "EAUTH" || /535|authentication/i.test(resp)) {
    return `The mail server rejected the login for ${c.user}. Check the email address and password (reset the mailbox password in Hostinger if unsure).`;
  }
  if (["ECONNECTION", "ESOCKET", "ETIMEDOUT", "ECONNREFUSED", "ENOTFOUND", "EDNS"].includes(code)) {
    return `Couldn't connect to ${c.host}:${c.port}. Check the server name and port (Hostinger uses smtp.hostinger.com with 465 or 587).`;
  }
  if (/5\.7\.1|relay|not allowed|sender/i.test(resp)) {
    return `The mail server refused to send as ${c.user}: ${resp.slice(0, 200)}`;
  }
  return `Mail server error: ${resp.slice(0, 240) || code || "unknown"}`;
}

async function verifySmtp() {
  const c = getConfig();
  if (!c.configured) throw Object.assign(new Error("Email isn't set up yet. Add the email address and password under AI & API Keys → Support email."), { friendly: true });
  try {
    await transporter().verify();
  } catch (err) {
    throw Object.assign(new Error(explain(err)), { friendly: true });
  }
}

/** Sends one message. Throws an Error with a human-readable message on failure. */
async function sendSmtp({ to, subject, html, text, replyTo, headers }) {
  const c = getConfig();
  if (!c.configured) throw Object.assign(new Error("Email isn't set up yet."), { friendly: true });
  try {
    return await transporter().sendMail({
      from: { name: c.fromName, address: c.user },
      to,
      replyTo: replyTo || c.user,
      subject,
      html,
      text,
      headers,
    });
  } catch (err) {
    throw Object.assign(new Error(explain(err)), { friendly: true, code: err.code });
  }
}

module.exports = { getConfig, verifySmtp, sendSmtp };
