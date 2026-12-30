// devEui (lower-case) -> device name. Filled from the database on startup and kept in sync by the node controller.
const deviceNames = {};

// devEui (lower-case) of the devices switched off in the dashboard: their uplinks are not saved or shown.
const disabledDevices = new Set();
const setDeviceDisabled = (devEui, disabled) => disabledDevices[disabled ? "add" : "delete"](String(devEui).toLowerCase());

module.exports = { deviceNames, disabledDevices, setDeviceDisabled };
