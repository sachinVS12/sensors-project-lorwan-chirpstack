const MeterAssignment = require("../models/MeterAssignment");
const { UUID } = require("../utils/ids");

// Meters page (admin only: a manager / user is refused by config/rolePermissions.js).
//   GET    /api/meter-assignments?companyId=<uuid>   the assignments of one company (all of them without companyId)
//   PUT    /api/meter-assignments                    body { companyId, nodeId, meterKey, unit?, minValue?, maxValue? }
//                                                    assigns the meter to the device; an earlier meter of that device in the
//                                                    company is replaced
//   DELETE /api/meter-assignments/:id                removes the assignment
const METER_KEY = /^[A-Z0-9_]{2,60}$/;
const MAX_UNIT = 20;

const num = (v, fallback) => (v === undefined || v === null || v === "" ? fallback : typeof v === "number" || typeof v === "string" ? Number(v) : NaN);

// Checks the body. -> { error } or the clean fields
function parseBody(b = {}) {
  const companyId = typeof b.companyId === "string" ? b.companyId.trim() : "";
  const nodeId = typeof b.nodeId === "string" ? b.nodeId.trim() : "";
  const meterKey = typeof b.meterKey === "string" ? b.meterKey.trim() : "";
  if (!UUID.test(companyId)) return { error: "Choose a company" };
  if (!UUID.test(nodeId)) return { error: "Choose a device parameter" };
  if (!METER_KEY.test(meterKey)) return { error: "Invalid meter" };
  const unit = b.unit === undefined || b.unit === null ? "" : typeof b.unit === "string" ? b.unit.trim() : null;
  if (unit === null) return { error: "Invalid unit" };
  if (unit.length > MAX_UNIT) return { error: `Unit must be ${MAX_UNIT} characters or fewer` };
  const minValue = num(b.minValue, 0);
  const maxValue = num(b.maxValue, 100);
  if (!Number.isFinite(minValue) || !Number.isFinite(maxValue)) return { error: "Min and max must be numbers" };
  if (maxValue <= minValue) return { error: "Max must be greater than min" };
  return { companyId, nodeId, meterKey, unit, minValue, maxValue };
}

const getAssignments = async (req, res) => {
  try {
    const companyId = req.query.companyId === undefined || req.query.companyId === "" ? null : String(req.query.companyId);
    if (companyId !== null && !UUID.test(companyId)) return res.status(400).json({ error: "Invalid company id" });
    res.json(await MeterAssignment.list(companyId));
  } catch (err) {
    console.error("❌ Error fetching meter assignments:", err.message);
    res.status(500).json({ error: "Failed to fetch meter assignments" });
  }
};

const assignMeter = async (req, res) => {
  try {
    const body = parseBody(req.body);
    if (body.error) return res.status(400).json({ error: body.error });
    const saved = await MeterAssignment.upsert(body);
    console.log(`✅ Meter ${saved.meterKey} assigned to device ${saved.nodeId}`);
    res.json(saved);
  } catch (err) {
    if (err && err.code === "23503") return res.status(404).json({ error: "Company or device not found" });   // foreign key
    console.error("❌ Error assigning meter:", err.message);
    res.status(500).json({ error: "Failed to assign meter" });
  }
};

const removeAssignment = async (req, res) => {
  try {
    const removed = await MeterAssignment.remove(req.params.id);
    if (!removed) return res.status(404).json({ error: "Assignment not found" });
    console.log(`✅ Meter assignment removed: ${req.params.id}`);
    res.json({ message: "Meter removed successfully" });
  } catch (err) {
    console.error("❌ Error removing meter assignment:", err.message);
    res.status(500).json({ error: "Failed to remove meter assignment" });
  }
};

module.exports = { getAssignments, assignMeter, removeAssignment, parseBody };
