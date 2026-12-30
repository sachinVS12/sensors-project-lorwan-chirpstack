const { query } = require("../config/db");

// Limits of the Threshold page (table parameter_thresholds, one row per device and parameter): what Database Backup needs.
const map = (r) => ({ devEui: r.dev_eui, parameter: r.parameter, warning: r.warning, critical: r.critical, emailAlerts: r.email_alerts });

module.exports = {
  estimatedCount: async () => Number((await query("SELECT count(*) AS n FROM parameter_thresholds")).rows[0].n),
  dataSize: async () => Number((await query("SELECT pg_total_relation_size('parameter_thresholds') AS n")).rows[0].n),
  newest: async () => null,   // the table keeps no times
  async *iterate() {
    const { rows } = await query("SELECT * FROM parameter_thresholds ORDER BY dev_eui, parameter");
    for (const r of rows) yield map(r);
  },
  save: (t) => query(`INSERT INTO parameter_thresholds (dev_eui, parameter, warning, critical, email_alerts) VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (dev_eui, parameter) DO UPDATE SET warning = $3, critical = $4, email_alerts = $5`,
    [t.devEui, t.parameter, t.warning ?? null, t.critical ?? null, t.emailAlerts !== false]),
};
