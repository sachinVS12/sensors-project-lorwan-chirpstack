// The PostgreSQL tables. Every statement is idempotent (IF NOT EXISTS), so ensureSchema() runs at every start.
// Column names are snake_case; the models (src/models) turn them into the camelCase fields the API has always used
// (device_name -> deviceName, id -> _id).
//
// sensor_data is turned into a TimescaleDB hypertable right after this (db/timescale.js), which is why its primary key is (id, "timestamp").
// Ids: gateways, devices (nodes), downlinks and the other small tables use a UUID; uplinks (sensor_data) use a
// sequential bigint, so a backup lists them in the order they arrived.
const STATEMENTS = [
  // the tenant of each ChirpStack application, as last read from ChirpStack (services/tenantScope.js)
  `CREATE TABLE IF NOT EXISTS tenant_applications (
     application_id text PRIMARY KEY,
     tenant_id      text NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS gateways (
     id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     gateway_name   text NOT NULL UNIQUE,
     gateway_eui    text NOT NULL UNIQUE,
     destination_ip text NOT NULL,
     port           text NOT NULL,
     mode           text NOT NULL CHECK (mode IN ('local', 'cloud')),
     region_id      text NOT NULL DEFAULT '',
     latitude       double precision CHECK (latitude BETWEEN -90 AND 90),
     longitude      double precision CHECK (longitude BETWEEN -180 AND 180),
     altitude       double precision,
     created_at     timestamptz NOT NULL DEFAULT now()
   )`,
  // the ChirpStack tenant this gateway was last seen in ("" = never), used by services/gatewaySync.js
  `ALTER TABLE gateways ADD COLUMN IF NOT EXISTS cs_tenant text NOT NULL DEFAULT ''`,

  `CREATE TABLE IF NOT EXISTS nodes (
     id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     device_name       text NOT NULL UNIQUE,
     dev_eui           text NOT NULL UNIQUE,
     join_eui          text NOT NULL DEFAULT '',
     application_id    text NOT NULL,
     mqtt_topic        text NOT NULL,
     mode              text NOT NULL DEFAULT 'OTAA' CHECK (mode IN ('OTAA', 'ABP')),
     gateway_id        uuid REFERENCES gateways (id) ON DELETE SET NULL,
     device_profile_id text NOT NULL DEFAULT '',
     created_at        timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS nodes_gateway_id_idx ON nodes (gateway_id)`,
  `CREATE INDEX IF NOT EXISTS nodes_mqtt_topic_idx ON nodes (mqtt_topic)`,
  `CREATE INDEX IF NOT EXISTS nodes_application_id_idx ON nodes (lower(application_id))`,
  // the enable / disable switch of a device (ChirpStack "is_disabled"): a disabled device is kept, but ChirpStack ignores its uplinks
  `ALTER TABLE nodes ADD COLUMN IF NOT EXISTS is_disabled boolean NOT NULL DEFAULT false`,

  `CREATE TABLE IF NOT EXISTS sensor_data (
     id               bigint GENERATED ALWAYS AS IDENTITY,
     device_name      text NOT NULL,
     dev_eui          text NOT NULL,
     "timestamp"      timestamptz NOT NULL,
     rssi             double precision,
     snr              double precision,
     f_port           integer,
     data             text,
     decoded_payload  jsonb,
     gateway_id       text,
     frequency        double precision,
     data_rate        text,
     spreading_factor integer,
     f_cnt            bigint,
     created_at       timestamptz NOT NULL DEFAULT now(),
     updated_at       timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (id, "timestamp")
   )`,
  `CREATE INDEX IF NOT EXISTS sensor_data_dev_eui_ts_idx ON sensor_data (dev_eui, "timestamp" DESC)`,
  `CREATE INDEX IF NOT EXISTS sensor_data_gateway_ts_idx ON sensor_data (gateway_id, "timestamp" DESC)`,
  `CREATE INDEX IF NOT EXISTS sensor_data_ts_idx ON sensor_data ("timestamp")`,

  `CREATE TABLE IF NOT EXISTS downlinks (
     id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     dev_eui         text NOT NULL,
     device_name     text NOT NULL DEFAULT '',
     application_id  text NOT NULL DEFAULT '',
     f_port          integer NOT NULL CHECK (f_port BETWEEN 1 AND 223),
     confirmed       boolean NOT NULL DEFAULT false,
     data            text NOT NULL,
     data_hex        text NOT NULL DEFAULT '',
     message_id      text NOT NULL DEFAULT '',
     chunk_index     integer NOT NULL DEFAULT 1,
     chunk_total     integer NOT NULL DEFAULT 1,
     status          text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'transmitted', 'acknowledged', 'failed')),
     error           text NOT NULL DEFAULT '',
     f_cnt_down      bigint,
     transmitted_at  timestamptz,
     acknowledged_at timestamptz,
     created_at      timestamptz NOT NULL DEFAULT now(),
     updated_at      timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS downlinks_dev_eui_idx ON downlinks (dev_eui)`,
  `CREATE INDEX IF NOT EXISTS downlinks_message_id_idx ON downlinks (message_id)`,
  `CREATE INDEX IF NOT EXISTS downlinks_created_idx ON downlinks (created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS feed_data (
     id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     dev_eui     text NOT NULL,
     device_name text NOT NULL,
     frame_port  integer NOT NULL CHECK (frame_port BETWEEN 1 AND 223),
     purpose     text NOT NULL CHECK (char_length(purpose) <= 200),
     source_file text NOT NULL DEFAULT '',
     created_at  timestamptz NOT NULL DEFAULT now(),
     updated_at  timestamptz NOT NULL DEFAULT now(),
     UNIQUE (dev_eui, frame_port)
   )`,

  // one drawing per ChirpStack tenant (key = tenant ID); boxes and arrows are checked by services/topology.js before they are stored
  `CREATE TABLE IF NOT EXISTS topologies (
     id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     "key"      text NOT NULL UNIQUE,
     nodes      jsonb NOT NULL DEFAULT '[]'::jsonb,
     edges      jsonb NOT NULL DEFAULT '[]'::jsonb,
     created_at timestamptz NOT NULL DEFAULT now(),
     updated_at timestamptz NOT NULL DEFAULT now()
   )`,

  `CREATE TABLE IF NOT EXISTS device_thresholds (
     dev_eui     text PRIMARY KEY,
     min_battery double precision,
     min_rssi    double precision,
     min_snr     double precision
   )`,

  `CREATE TABLE IF NOT EXISTS parameter_thresholds (
     dev_eui      text NOT NULL,
     parameter    text NOT NULL,
     warning      double precision,
     critical     double precision,
     email_alerts boolean NOT NULL DEFAULT true,
     PRIMARY KEY (dev_eui, parameter)
   )`,
  // the old battery / RSSI / SNR minimums become warning limits (only while the new table is still empty)
  `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM parameter_thresholds) THEN
       INSERT INTO parameter_thresholds (dev_eui, parameter, warning)
       SELECT t.dev_eui, v.parameter, v.warning FROM device_thresholds t
       CROSS JOIN LATERAL (VALUES ('battery', t.min_battery), ('rssi', t.min_rssi), ('snr', t.min_snr)) AS v(parameter, warning)
       WHERE v.warning IS NOT NULL;
     END IF;
   END $$`,

  // the limits follow a device to its new DevEUI and are removed with the device
  `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'nodes_thresholds') THEN
       CREATE OR REPLACE FUNCTION nodes_thresholds() RETURNS trigger LANGUAGE plpgsql AS $f$
       BEGIN
         IF TG_OP = 'DELETE' THEN
           DELETE FROM parameter_thresholds WHERE dev_eui = OLD.dev_eui;
         ELSIF NEW.dev_eui <> OLD.dev_eui THEN
           DELETE FROM parameter_thresholds WHERE dev_eui = NEW.dev_eui;
           UPDATE parameter_thresholds SET dev_eui = NEW.dev_eui WHERE dev_eui = OLD.dev_eui;
         END IF;
         RETURN NULL;
       END $f$;
       CREATE TRIGGER nodes_thresholds AFTER UPDATE OR DELETE ON nodes FOR EACH ROW EXECUTE FUNCTION nodes_thresholds();
     END IF;
   END $$`,

  `CREATE TABLE IF NOT EXISTS latest_readings (
     dev_eui  text PRIMARY KEY,
     readings jsonb NOT NULL
   )`,

  `CREATE TABLE IF NOT EXISTS user_preferences (
     id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     username      text NOT NULL UNIQUE,
     theme         text NOT NULL DEFAULT '',
     full_name     text NOT NULL DEFAULT '',
     email         text NOT NULL DEFAULT '',
     address_label text NOT NULL DEFAULT '',
     address       text NOT NULL DEFAULT '',
     photo         text NOT NULL DEFAULT '',
     created_at    timestamptz NOT NULL DEFAULT now(),
     updated_at    timestamptz NOT NULL DEFAULT now()
   )`,

  // the password chosen through "Forgot password" (only the hash)
  `CREATE TABLE IF NOT EXISTS credentials (
     id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     "key"         text NOT NULL UNIQUE DEFAULT 'admin',
     password_hash text NOT NULL,
     changed_at    timestamptz NOT NULL DEFAULT now()
   )`,

  // one pending password reset (only the newest request is kept); token and code are stored as hashes
  `CREATE TABLE IF NOT EXISTS password_resets (
     id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     token_hash      text NOT NULL UNIQUE,
     expires_at      timestamptz NOT NULL,
     code_hash       text NOT NULL DEFAULT '',
     code_expires_at timestamptz,
     code_sent_at    timestamptz,
     codes_sent      integer NOT NULL DEFAULT 0,
     attempts        integer NOT NULL DEFAULT 0
   )`,
  `ALTER TABLE password_resets ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT ''`,
  `ALTER TABLE password_resets ADD COLUMN IF NOT EXISTS account_id text NOT NULL DEFAULT ''`,
  `ALTER TABLE password_resets ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT ''`,

  // API keys of ChirpStack tenants (Settings > Tenant Keys). The token is stored ONLY encrypted (AES-256-GCM, services/credentialCrypto.js);
  // the row id is bound to the ciphertext. One saved key per tenant.
  `CREATE TABLE IF NOT EXISTS tenant_credentials (
     id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     tenant_name        text NOT NULL CHECK (char_length(tenant_name) BETWEEN 1 AND 100),
     tenant_id          text NOT NULL UNIQUE CHECK (tenant_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
     api_key_id         text NOT NULL DEFAULT '',
     api_token_enc      text NOT NULL,
     created_by         text NOT NULL DEFAULT '',
     last_validated_at  timestamptz,
     last_validation_ok boolean,
     created_at         timestamptz NOT NULL DEFAULT now(),
     updated_at         timestamptz NOT NULL DEFAULT now()
   )`,

  // Companies page: a company name and the network (ChirpStack tenant, chosen from Settings > Tenant Keys) allocated to it.
  // network_name is the name the tenant had when the company was saved; the list shows the current name when it is known.
  `CREATE TABLE IF NOT EXISTS companies (
     id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     company_name text NOT NULL CHECK (char_length(company_name) BETWEEN 1 AND 100),
     network_id   text NOT NULL CHECK (network_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
     network_name text NOT NULL DEFAULT '',
     created_at   timestamptz NOT NULL DEFAULT now(),
     updated_at   timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS companies_name_lower_idx ON companies (lower(company_name))`,
  `CREATE INDEX IF NOT EXISTS companies_network_id_idx ON companies (network_id)`,
  // one network (tenant ID) belongs to one company. Created only when no two companies share a network yet, so an older database that
  // already has such rows still starts (the API refuses a new duplicate either way); the rows have to be fixed on the Companies page.
  `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM companies GROUP BY network_id HAVING count(*) > 1) THEN
       CREATE UNIQUE INDEX IF NOT EXISTS companies_network_id_unique_idx ON companies (network_id);
     END IF;
   END $$`,

  // Digital Meters page (admin): a meter with a name, a meter ID / serial number, a type, a place and a status.
  // Both the name and the meter ID are unique (ignoring upper / lower case).
  `CREATE TABLE IF NOT EXISTS digital_meters (
     id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     meter_name  text NOT NULL CHECK (char_length(meter_name) BETWEEN 1 AND 100),
     meter_id    text NOT NULL CHECK (char_length(meter_id) BETWEEN 1 AND 50),
     meter_type  text NOT NULL DEFAULT 'Electricity' CHECK (meter_type IN ('Electricity', 'Water', 'Gas', 'Other')),
     location    text NOT NULL DEFAULT '' CHECK (char_length(location) <= 200),
     status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
     notes       text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 500),
     created_at  timestamptz NOT NULL DEFAULT now(),
     updated_at  timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS digital_meters_name_lower_idx ON digital_meters (lower(meter_name))`,
  `CREATE UNIQUE INDEX IF NOT EXISTS digital_meters_meter_id_lower_idx ON digital_meters (lower(meter_id))`,

  // Meters page (admin): which meter view (gauge / LED widget, keyed by its catalog key such as DIGITAL_HORIZONTAL_BAR) shows which
  // device parameter for a company. One device has one meter view per company (assigning another one replaces it).
  `CREATE TABLE IF NOT EXISTS meter_assignments (
     id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     company_id  uuid NOT NULL REFERENCES companies (id) ON DELETE CASCADE,
     node_id     uuid NOT NULL REFERENCES nodes (id) ON DELETE CASCADE,
     meter_key   text NOT NULL CHECK (meter_key ~ '^[A-Z0-9_]{2,60}$'),
     unit        text NOT NULL DEFAULT '' CHECK (char_length(unit) <= 20),
     min_value   double precision NOT NULL DEFAULT 0,
     max_value   double precision NOT NULL DEFAULT 100,
     created_at  timestamptz NOT NULL DEFAULT now(),
     updated_at  timestamptz NOT NULL DEFAULT now(),
     CHECK (max_value > min_value)
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS meter_assignments_company_node_idx ON meter_assignments (company_id, node_id)`,
  `CREATE INDEX IF NOT EXISTS meter_assignments_node_idx ON meter_assignments (node_id)`,

  // Activity Logs page (admin): who did what, from which IP. One row per login / logout / failed login / change (create, update,
  // delete) / page opened. Names, e-mail and company are copied into the row, so the history stays readable after a person is deleted.
  // Never holds a password or a request body. Rows older than ACTIVITY_LOG_DAYS are removed (services/activityLog.js).
  `CREATE TABLE IF NOT EXISTS activity_logs (
     id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     actor_role   text NOT NULL CHECK (actor_role IN ('admin', 'manager', 'user', 'guest')),
     actor_id     text NOT NULL DEFAULT '',
     actor_name   text NOT NULL DEFAULT '',
     actor_email  text NOT NULL DEFAULT '',
     company_name text NOT NULL DEFAULT '',
     ip           text NOT NULL DEFAULT '',
     action       text NOT NULL CHECK (char_length(action) BETWEEN 1 AND 60),
     method       text NOT NULL DEFAULT '',
     path         text NOT NULL DEFAULT '',
     status       integer,
     details      text NOT NULL DEFAULT '',
     created_at   timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS activity_logs_created_idx ON activity_logs (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS activity_logs_actor_idx ON activity_logs (actor_role, lower(actor_email), created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS activity_logs_ip_idx ON activity_logs (ip)`,
  // which device signed in / acted: desktop (laptop or desktop computer) | mobile | tablet, and a short label such as "Windows · Chrome"
  `ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS device_type text NOT NULL DEFAULT ''`,
  `ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS device_name text NOT NULL DEFAULT ''`,
  // counting the sign-ins of one person (Login History, "Login #n of N")
  `CREATE INDEX IF NOT EXISTS activity_logs_login_idx ON activity_logs (actor_role, lower(actor_email), created_at DESC) WHERE action = 'USER_LOGIN'`,

  // Managers page: a person (name, e-mail, scrypt password hash) who looks after one company. assign_access = what they may open on the
  // Assign page (all / none); feature_scopes = { feature: [actions] } chosen with the gear icon. Not part of the Database Backup (password hashes).
  `CREATE TABLE IF NOT EXISTS managers (
     id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     full_name      text NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 100),
     email          text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 200),
     password_hash  text NOT NULL,
     company_id     uuid REFERENCES companies (id) ON DELETE SET NULL,
     assign_access  text NOT NULL DEFAULT 'all' CHECK (assign_access IN ('all', 'none')),
     feature_scopes jsonb NOT NULL DEFAULT '{}'::jsonb,
     created_at     timestamptz NOT NULL DEFAULT now(),
     updated_at     timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS managers_email_lower_idx ON managers (lower(email))`,
  `CREATE INDEX IF NOT EXISTS managers_company_id_idx ON managers (company_id)`,

  // Users page: a person (name, e-mail, scrypt password hash) of one company, with an address (label + address). The managers a user
  // reports to are in user_managers (many to many; a link goes away with the user or the manager). Not part of the Database Backup.
  `CREATE TABLE IF NOT EXISTS users (
     id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     full_name     text NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 100),
     email         text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 200),
     password_hash text NOT NULL,
     company_id    uuid REFERENCES companies (id) ON DELETE SET NULL,
     address_label text NOT NULL CHECK (char_length(address_label) BETWEEN 1 AND 100),
     address       text NOT NULL CHECK (char_length(address) BETWEEN 1 AND 300),
     created_at    timestamptz NOT NULL DEFAULT now(),
     updated_at    timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (lower(email))`,
  `CREATE INDEX IF NOT EXISTS users_company_id_idx ON users (company_id)`,
  `CREATE TABLE IF NOT EXISTS user_managers (
     user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
     manager_id uuid NOT NULL REFERENCES managers (id) ON DELETE CASCADE,
     PRIMARY KEY (user_id, manager_id)
   )`,
  `CREATE INDEX IF NOT EXISTS user_managers_manager_id_idx ON user_managers (manager_id)`,

  // the ChirpStack connection saved in Settings > ChirpStack (one row, key "chirpstack"); not part of the Database Backup
  `CREATE TABLE IF NOT EXISTS chirpstack_settings (
     id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     "key"            text NOT NULL UNIQUE,
     api_url          text NOT NULL DEFAULT '',
     api_token_sealed text NOT NULL DEFAULT '',
     tenant_id        text NOT NULL DEFAULT '',
     created_at       timestamptz NOT NULL DEFAULT now(),
     updated_at       timestamptz NOT NULL DEFAULT now()
   )`,

  // Network > Alert history: outages (gateway / device / battery), threshold warnings and a marker per sent report
  `CREATE TABLE IF NOT EXISTS alert_events (
     id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     kind       text NOT NULL,
     target     text NOT NULL,
     message    text NOT NULL,
     started_at timestamptz NOT NULL DEFAULT now(),
     ended_at   timestamptz,
     sent       boolean NOT NULL DEFAULT false,
     ack_by     text,
     ack_at     timestamptz
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS alert_events_open_idx ON alert_events (kind, target) WHERE ended_at IS NULL AND kind IN ('gateway', 'device', 'battery')`,
];

// run = withTransaction from config/db.js. One transaction on one connection: the transaction-level lock makes a second server
// that starts at the same moment wait (two CREATE TABLE IF NOT EXISTS at once can fail), and a half-created schema is rolled back.
async function ensureSchema(run) {
  await run(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(727001)");
    for (const sql of STATEMENTS) await client.query(sql);
  });
}

module.exports = { STATEMENTS, ensureSchema };
