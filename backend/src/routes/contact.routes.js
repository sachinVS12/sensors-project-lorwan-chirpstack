const express = require("express");
const env = require("../config/env");
const { createMailer } = require("../services/mailer.service");

const router = express.Router();
const AUTO_REPLY = "Thank you for contacting us. We apologize for the inconvenience. Our team will contact you soon.";
const mailer = createMailer(env);

// at most 5 messages in 10 minutes from one address, so the form cannot be used to flood mailboxes
const recent = new Map();
const tooMany = (key) => {
  const now = Date.now();
  for (const [k, list] of recent) if (now - list[list.length - 1] >= 10 * 60 * 1000) recent.delete(k);   // forget old senders
  const times = (recent.get(key) || []).filter((t) => now - t < 10 * 60 * 1000);
  const blocked = times.length >= 5;
  if (!blocked) times.push(now);
  recent.set(key, times);
  return blocked;
};

// POST /api/contact  (every role): e-mails the Contact Us form to CONTACT_EMAIL
router.post("/", async (req, res) => {
  const field = (k, max) => String((req.body || {})[k] || "").trim().slice(0, max);
  const [name, email, phone, service, company] = ["name", "email", "phone", "service", "company"].map((k) => field(k, 120));
  const message = field("message", 6000);
  if (!name || !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email) || !message) {
    return res.status(400).json({ error: "Enter your name, a valid email and the problem." });
  }
  const to = (process.env.CONTACT_EMAIL || env.SMTP_USER || "").trim();   // without CONTACT_EMAIL: the SMTP mailbox itself
  if (!to || !mailer.configured) return res.status(503).json({ error: "Contact email is not set up on the server yet." });
  // per account and address: behind a proxy without TRUST_PROXY everyone has the same address
  const who = req.user ? `${req.user.role}:${req.user.id || ""}` : "";
  if (tooMany(`${who}|${req.ip}`)) return res.status(429).json({ error: "Too many messages. Please try again in a few minutes." });
  try {
    await mailer.send({
      to,
      replyTo: email,   // "Reply" in the inbox answers the person who wrote, not the SMTP_FROM address
      subject: `Contact Us: ${service} (${name})`.replace(/[\r\n]+/g, " "),
      text: `Name: ${name}\nEmail: ${email}\nPhone: ${phone}\nCompany: ${company}\nService: ${service}\n\n${message}`,
    });
  } catch {
    return res.status(502).json({ error: "The message could not be sent. Try again later." });
  }
  // the thank-you mail to the sender; the message is already received, so a failure here is only logged
  let replied = true;
  try {
    await mailer.send({ to: email, subject: "Thank you for contacting us", text: AUTO_REPLY });
  } catch (err) {
    replied = false;
    console.error("Contact auto-reply failed:", err.message);
  }
  res.json({ ok: true, replied, reply: AUTO_REPLY });
});

module.exports = router;
