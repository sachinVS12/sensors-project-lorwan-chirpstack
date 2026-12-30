const express = require("express");
const c = require("../controllers/activityLog.controller");

const router = express.Router();
router.post("/page-view", c.pageView);

module.exports = router;
