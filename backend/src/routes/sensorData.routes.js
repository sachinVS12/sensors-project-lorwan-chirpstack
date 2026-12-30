const express = require("express");
const c = require("../controllers/sensorData.controller");

const router = express.Router();

router.get("/latest", c.getLatest);
router.get("/history", c.getHistory);
router.get("/node-status", c.getNodeStatus);   // admin only (not in config/rolePermissions.js)

module.exports = router;
