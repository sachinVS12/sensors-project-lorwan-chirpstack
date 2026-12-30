const express = require("express");
const c = require("../controllers/network.controller");

const router = express.Router();
router.get("/", c.getNetwork);
router.get("/active", c.getActiveTenant);
router.get("/status", c.getStatus);
router.get("/alerts", c.getAlerts);
router.post("/alerts/:id/ack", c.ackAlert);
router.post("/test", c.testNetwork);
router.get("/saved-tenants", c.getSavedTenants);

module.exports = router;
