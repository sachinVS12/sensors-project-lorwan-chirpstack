const env = require("../config/env");
const { auth } = require("./auth.instance");
const { createMailer } = require("./mailer.service");
const { createPasswordReset } = require("./passwordReset.service");

module.exports = createPasswordReset({
  auth,
  accounts: { manager: require("../models/Manager"), user: require("../models/User") },
  PasswordReset: require("../models/PasswordReset"),
  Credential: require("../models/Credential"),
  mailer: createMailer(env),
  config: env,
});
