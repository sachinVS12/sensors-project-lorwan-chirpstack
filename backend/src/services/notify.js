// Sends alerts and reports by e-mail (ALERT_EMAIL + SMTP_*).
const env = require("../config/env");
const mailer = require("./mailer.service").createMailer(env);
const val = (k) => (process.env[k] || "").trim();

const emailTo = () => (mailer.configured ? val("ALERT_EMAIL") : "");

async function email(subject, text, attachments) {
  if (!emailTo()) return false;
  await mailer.send({ to: emailTo(), subject, text, attachments });
  return true;
}

// true when the e-mail went out
async function notify(text) {
  try {
    return await email(`LoRaWAN alert: ${text}`, text);
  } catch (err) {
    console.error("❌ Alert not sent:", err.message);
    return false;
  }
}

module.exports = { notify, email, emailTo };
