const express = require("express");
const c = require("../controllers/activityLog.controller");

const router = express.Router();
router.get("/summary", c.getSummary);
router.get("/people", c.getPeople);
router.get("/person", c.getPerson);
router.get("/analytics", c.getAnalytics);
router.get("/", c.getLogs);

module.exports = router;
