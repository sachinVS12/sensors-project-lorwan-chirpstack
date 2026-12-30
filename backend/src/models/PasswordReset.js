const { query } = require("../config/db");
const { toDoc, defineTable } = require("../db/helpers");

// One pending password reset (table password_resets; only the newest request is kept). The link token and the code are stored as hashes only.
//   expiresAt: the link stops working after this time (the service refuses an expired link; deleteAll() clears old rows)
//   codeHash: hash of the current 6-digit code; attempts: wrong codes entered
const table = defineTable("password_resets", { columns: ["tokenHash", "expiresAt", "codeHash", "codeExpiresAt", "codeSentAt", "codesSent", "attempts", "role", "accountId", "email"] });

module.exports = {
  deleteAll: async () => (await query("DELETE FROM password_resets")).rowCount,
  // only the pending reset of one account ("admin" with an empty id, or a manager / user)
  deleteFor: async (role, accountId = "") => (await query(
    "DELETE FROM password_resets WHERE (role = $1 OR (role = '' AND $1 = 'admin')) AND account_id = $2", [role, accountId])).rowCount,
  create: (fields) => table.insert(fields),
  findByTokenHash: async (tokenHash) => toDoc((await query("SELECT * FROM password_resets WHERE token_hash = $1", [tokenHash])).rows[0]),
  update: (id, fields) => table.update(id, fields),
  // adds one try in a single statement; returns the new number, or null when no try is left (or the reset is gone)
  countAttempt: async (id, max) => (await query(
    "UPDATE password_resets SET attempts = attempts + 1 WHERE id = $1::uuid AND attempts < $2 RETURNING attempts", [id, max])).rows[0]?.attempts ?? null,
};
