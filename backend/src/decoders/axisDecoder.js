// ─── Batch samples of the vibration node: X, Y and Z each on their own port (see the port guide) ───
//   port 11 = X (1366 samples)   port 12 = Y (1366)   port 13 = Z (1364)   total 4096
// Packets are the adc_codec packets (adcCodecDecoder.js). Every axis is its own burst with its own is_last packet, so every
// axis has its own session ("<devEui>:<axis>"). A start index counted from the first sample of the whole dataset
// (Y from 1366, Z from 2732) is accepted too: it is brought back to the axis.
//
// What the caller gets:
//   - a packet of an unfinished axis                     -> kind "chunk" (progress of that axis, with `axis`)
//   - the last packet of X or Y (the other axes missing) -> kind "chunk" with axisComplete = true
//   - the last packet of the Z axis after X and Y        -> kind "dataset": the 3 axes one after the other (4096 samples),
//     `accelerometer` { unit, mgPerCount, axes: { x, y, z } } exactly like accelDecoder.js, so the charts need nothing new
// A new X burst starts a new cycle: Y and Z of an older cycle are forgotten, so axes of different cycles are never joined.
const { decodeAdcPacket, flushIncompleteAdc } = require("./adcCodecDecoder");
const { axisOf, MG_PER_COUNT } = require("./accelDecoder");

const AXES = {
  11: { axis: "x", offset: 0, count: 1366 },
  12: { axis: "y", offset: 1366, count: 1366 },
  13: { axis: "z", offset: 2732, count: 1364 },
};

const finished = {}; // devEui -> { x?, y?, z? }: finished axes of the cycle in progress

const isAxisPort = (fPort) => Object.prototype.hasOwnProperty.call(AXES, Number(fPort));
const keyOf = (devEui, a) => `${devEui}:${a.axis}`;

function statsOf(samples) {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (const v of samples) {
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }
  return { min, max, avg: Number((sum / samples.length).toFixed(2)) };
}

function joinAxes(last, parts) {
  const samples = parts.flatMap((p) => p.samples);
  let from = 0;
  const axes = {};
  for (const p of parts) {
    axes[p.axis] = axisOf(samples, from, from + p.samples.length);
    from += p.samples.length;
  }
  let index = 0;
  const chunks = parts.flatMap((p) =>
    p.chunks.map((c) => ({ ...c, index: index++, axis: p.axis, startIndex: c.startIndex + (axes[p.axis].from || 0) })),
  );
  const { min, max, avg } = statsOf(samples);
  const result = {
    ...last,
    kind: "dataset",
    samples,
    sampleCount: samples.length,
    min,
    max,
    avg,
    chunks,
    chunkCount: chunks.length,
    receivedChunks: chunks.length,
    totalChunks: chunks.length,
    accelerometer: { unit: "mg", mgPerCount: MG_PER_COUNT, axes },
  };
  result.header = { ...last.header, total: chunks.length };
  delete result.warning; // the per-axis warning does not apply to the joined dataset
  return result;
}

// b64 = the "data" of the uplink; returns the same shapes as decodeChunkPacket ({ error, hex } on a bad packet)
function decodeAxisPacket(devEui, fPort, b64) {
  const a = AXES[Number(fPort)];
  const r = decodeAdcPacket(devEui, Buffer.from(b64, "base64"), { key: keyOf(devEui, a), expected: a.count, indexOffset: a.offset });
  if (r.error) return r;
  r.axis = a.axis;
  // X is sent first, so any X packet starts a new cycle: axes left over from an older cycle must not be joined to it
  if (a.axis === "x") delete finished[devEui];
  if (r.kind !== "dataset") return r;

  // this axis is finished
  // the same axis twice (or Y after Z) also means a new cycle, for when every X packet of it was lost
  if (finished[devEui]?.[a.axis] || (a.axis === "y" && finished[devEui]?.z)) delete finished[devEui];
  const state = finished[devEui] || (finished[devEui] = {});
  state[a.axis] = r;
  if (!(state.x && state.y && state.z)) {
    const { samples, min, max, avg, ...rest } = r; // no top-level samples: the page treats those as a finished dataset
    return { ...rest, kind: "chunk", axisComplete: true, axisSampleCount: samples.length };
  }
  delete finished[devEui];
  return joinAxes(r, [state.x, state.y, state.z].map((p) => ({ ...p, axis: p.axis })));
}

// the unfinished burst of one axis port, closed now (used by the timeout in uplink.service). Returns the partial, or null.
function flushAxis(devEui, fPort, reason = "timeout") {
  const a = AXES[Number(fPort)];
  if (!a) return null;
  const partial = flushIncompleteAdc(keyOf(devEui, a), reason);
  if (partial) partial.axis = a.axis;
  return partial;
}

module.exports = { AXES, isAxisPort, decodeAxisPacket, flushAxis };
