// Alerts and notifications, processed in the background with BullMQ (retries, delayed jobs, one worker per job).
// Without Redis an alert is only shown on the open screens; there are no e-mails and no acknowledgement timers.
const bus = require("./bus");
const options = require("../../config/redisOptions");
const { ready, quick, PREFIX } = require("../../utils/redisCache");

const NAME = "alerts";
let queue = null;
let worker = null;
let connections = [];
let mailer = null;

const show = (alert) => bus.publish("ws", { message: JSON.stringify({ type: "alert", alert }), adminOnly: true });

async function add(name, data, opts) {
  if (!queue || !ready()) return false;
  try {
    await quick(queue.add(name, data, opts));
    return true;
  } catch (err) {
    console.error(`❌ Could not queue ${name}:`, err.message);
    return false;
  }
}

// alert = { kind, severity: "warning" | "info", message }
async function raise(alert) {
  const full = { ...alert, at: new Date().toISOString() };
  if (!(await add("notify", full))) show(full);
}

// the same alert at most once per `seconds` (for conditions that every uplink repeats, like a low battery)
async function raiseOnce(key, seconds, alert) {
  const client = ready();
  if (!client) return false;
  if (await quick(client.set(`${PREFIX}alerted:${key}`, "1", { NX: true, EX: seconds }))) {
    await raise(alert);
    return true;
  }
  return false;
}

function scheduleAckCheck(downlinkId) {
  if (!options.ackTimeoutMinutes) return Promise.resolve(false);
  return add("ack-check", { downlinkId }, { delay: options.ackTimeoutMinutes * 60000, jobId: `ack-${downlinkId}` });
}

async function process_(job) {
  if (job.name === "notify") {
    show(job.data);
    // e-mail is its own job: when SMTP fails it is retried without showing the alert again
    if (mailer && job.data.severity === "warning" && job.data.email !== false) await add("email", job.data);
  } else if (job.name === "email") {
    await mailer.send({ to: options.alertEmail, subject: `LoRaWAN alert: ${job.data.message}`, text: `${job.data.message}\n${job.data.at}` });
  } else if (job.name === "ack-check") {
    const d = await require("../../models/Downlink").findById(job.data.downlinkId);
    // the status is left as it is: a Class A device may still acknowledge with a later uplink
    if (d?.status === "transmitted") {
      await raise({ kind: "downlink-timeout", severity: "warning", message: `No acknowledgement yet from ${d.deviceName} after ${options.ackTimeoutMinutes} min` });
    }
  }
}

async function startAlerts(url, mail) {
  if (queue) return;
  const { Queue, Worker } = require("bullmq");
  const Redis = require("ioredis");
  mailer = options.alertEmail && mail?.configured ? mail : null;
  if (options.alertEmail && !mailer) console.warn("⚠️  ALERT_EMAIL is set but SMTP is not, so alerts are not e-mailed");
  const connect = () => {
    const c = new Redis(url, { maxRetriesPerRequest: null });   // BullMQ requires this
    c.on("error", () => {});
    connections.push(c);
    return c;
  };
  const prefix = `${PREFIX}bull`;
  queue = new Queue(NAME, {
    connection: connect(), prefix,
    defaultJobOptions: { attempts: 5, backoff: { type: "exponential", delay: 5000 }, removeOnComplete: true, removeOnFail: 500 },
  });
  worker = new Worker(NAME, process_, { connection: connect(), prefix });
  for (const q of [queue, worker]) q.on("error", () => {});
  worker.on("failed", (job, err) => console.error(`❌ Alert job ${job?.name} failed:`, err.message));
}

async function stopAlerts() {
  await Promise.allSettled([worker?.close(true), queue?.close()]);
  connections.forEach((c) => c.disconnect());
  connections = [];
  queue = worker = null;
}

module.exports = { raise, raiseOnce, scheduleAckCheck, startAlerts, stopAlerts };
