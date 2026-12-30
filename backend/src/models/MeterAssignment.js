const { query } = require("../config/db");
const { toDoc, toDocs, defineTable } = require("../db/helpers");

// Meter views of the Meters page (table meter_assignments): a meter widget (meterKey) that shows one device of a company,
// with the unit and the scale (minValue .. maxValue) it is drawn with.
const table = defineTable("meter_assignments", {
  columns: ["companyId", "nodeId", "meterKey", "unit", "minValue", "maxValue"],
  timestamps: true,
});

module.exports = {
  ...table,
  // the assignments of one company (companyId) or of every company, oldest first
  list: async (companyId = null) =>
    toDocs(await query("SELECT * FROM meter_assignments WHERE ($1::uuid IS NULL OR company_id = $1::uuid) ORDER BY created_at, id", [companyId])),
  findById: table.findById,
  // assigns a meter to a device of a company; the device's earlier meter view in this company is replaced
  upsert: async ({ companyId, nodeId, meterKey, unit, minValue, maxValue }) =>
    toDoc((await query(
      `INSERT INTO meter_assignments (company_id, node_id, meter_key, unit, min_value, max_value)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6)
       ON CONFLICT (company_id, node_id)
       DO UPDATE SET meter_key = EXCLUDED.meter_key, unit = EXCLUDED.unit, min_value = EXCLUDED.min_value,
                     max_value = EXCLUDED.max_value, updated_at = now()
       RETURNING *`,
      [companyId, nodeId, meterKey, unit, minValue, maxValue],
    )).rows[0]),
  remove: (id) => table.removeById(id),
};
