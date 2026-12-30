// Uplinks that PostgreSQL could not take (restart, network, disk full) wait in a Redis Stream and are saved later.
// Normal uplinks go straight to PostgreSQL and never pass through here.
const os = require("os");
const { ready, quick, PREFIX } = require("../../utils/redisCache");

const STREAM = `${PREFIX}stream:uplink-retry`;
const DEAD = `${PREFIX}stream:uplink-dead`;
const GROUP = "writers";
const CONSUMER = `${os.hostname()}-${process.pid}`;
const trim = (threshold) => ({ TRIM: { strategy: "MAXLEN", strategyModifier: "~", threshold } });

// PostgreSQL error classes 22 (bad value) and 23 (constraint), and a bad time: trying again can never work
const isBadRow = (err) => /^(22|23)/.test(err.code || "") || /^Invalid uplink time/.test(err.message || "");

// true = the row is kept for later
async function keep(row, err) {
  const client = ready();
  if (!client || isBadRow(err)) return false;
  try {
    await quick(client.xAdd(STREAM, "*", { row: JSON.stringify(row) }, trim(100000)));
    return true;
  } catch (e) {
    console.error("❌ Could not buffer the uplink:", e.message);
    return false;
  }
}

async function drain(save, { claimIdleMs = 60000 } = {}) {
  const client = ready();
  if (!client) return 0;
  await client.xGroupCreate(STREAM, GROUP, "0", { MKSTREAM: true }).catch((e) => { if (!/BUSYGROUP/.test(e.message)) throw e; });
  await client.xAutoClaim(STREAM, GROUP, CONSUMER, claimIdleMs, "0-0");   // left behind by a stopped instance
  let saved = 0;
  for (const id of ["0", ">"]) {   // first what was tried before, then new entries
    for (;;) {
      const res = await client.xReadGroup(GROUP, CONSUMER, { key: STREAM, id }, { COUNT: 100 });
      const messages = res?.[0]?.messages || [];
      if (!messages.length) break;
      for (const { id: entry, message } of messages) {
        if (message?.row) {
          try {
            await save(JSON.parse(message.row));
            saved++;
          } catch (err) {
            if (!isBadRow(err)) return saved;   // database still unavailable: the entry stays for the next round
            await client.xAdd(DEAD, "*", { row: message.row, error: err.message }, trim(1000));
          }
        }
        await client.multi().xAck(STREAM, GROUP, entry).xDel(STREAM, entry).exec();
      }
    }
  }
  return saved;
}

module.exports = { keep, drain };
