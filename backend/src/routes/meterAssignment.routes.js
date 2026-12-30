const express = require("express");
const c = require("../controllers/meterAssignment.controller");
const { validateEntityId } = require("../utils/ids");

const router = express.Router();
router.param("id", validateEntityId);

router.get("/", c.getAssignments);
router.put("/", c.assignMeter);
router.delete("/:id", c.removeAssignment);

module.exports = router;
