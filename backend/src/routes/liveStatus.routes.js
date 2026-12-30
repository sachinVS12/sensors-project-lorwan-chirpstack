const express = require("express");
const c = require("../controllers/liveStatus.controller");

const router = express.Router();

router.get("/", c.getStatus);
router.get("/downlinks/:devEui", c.getDownlinkStatus);

module.exports = router;
