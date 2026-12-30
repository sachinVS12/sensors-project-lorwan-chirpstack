// Extra lines for the success alert, from the "chirpstack" part of the backend response
export function chirpstackNote(cs) {
    if (!cs || !cs.enabled) return '';
    let note = '';
    if (cs.created) note += '\nAlso created in ChirpStack.';
    if (cs.updated && !cs.alreadyExisted) note += '\nAlso updated in ChirpStack.';
    if (cs.replaced) note += '\nChirpStack cannot change an EUI or Application in place, so it was created again there and the old one removed.';
    if (cs.regionSaved) note += '\nRegion saved in ChirpStack (gateway tag "region_id").';
    if (cs.alreadyExisted) note += '\nIt already existed in ChirpStack: it was linked and updated there with these values.';
    if (cs.deleted) note += '\nAlso removed from ChirpStack.';
    if (cs.notFound) note += '\nIt was not found in ChirpStack, so nothing was removed there.';
    if (cs.removedFromQueue) note += `\nAlso taken out of the ChirpStack device queue (${cs.removedFromQueue}).`;
    if (cs.warning) note += '\nNote: ' + cs.warning;
    return note;
}

// "5 minutes ago" for the last-seen time of a device or gateway ("Never" when ChirpStack has no time)
export function timeAgo(iso, now = Date.now()) {
    const t = iso ? Date.parse(iso) : NaN;
    if (!Number.isFinite(t)) return 'Never';
    const sec = Math.max(0, Math.round((now - t) / 1000));
    if (sec < 60) return 'Just now';
    const unit = (n, name) => `${n} ${name}${n === 1 ? '' : 's'} ago`;
    if (sec < 3600) return unit(Math.floor(sec / 60), 'minute');
    if (sec < 86400) return unit(Math.floor(sec / 3600), 'hour');
    return unit(Math.floor(sec / 86400), 'day');
}

// The lines of the ChirpStack part of the device pop-up, from GET /api/nodes/:id/chirpstack: [label, text]
export function deviceInfoRows(info, now = Date.now()) {
    if (!info || !info.enabled) return [];
    if (info.found === false) return [['Status', 'Not found in ChirpStack']];
    const st = info.status;
    const rows = [];
    if (st) {
        rows.push(['Last seen', st.lastSeenAt ? `${timeAgo(st.lastSeenAt, now)} (${new Date(st.lastSeenAt).toLocaleString()})` : 'Never']);
        rows.push(['Battery', st.externalPower ? 'External power' : st.batteryUnavailable ? 'Not available' : st.batteryLevel !== null && st.batteryLevel !== undefined ? `${st.batteryLevel} %` : 'Not reported yet']);
        rows.push(['Link margin', st.margin !== null && st.margin !== undefined ? `${st.margin} dB` : 'Not reported yet']);
    }
    const a = info.activation;
    if (a) {
        rows.push(['Device Address', a.devAddr || '-']);
        rows.push(['Uplink counter', String(a.fCntUp)]);
        rows.push(['Downlink counter', String(a.nFCntDown)]);
        rows.push(['Session keys', a.hasKeys ? 'Set' : 'Not set']);
    } else if (!info.activationFailed) {
        rows.push(['Activation', info.mode === 'ABP' ? 'Not activated: add the Device Address and session keys with Edit' : 'Not joined yet']);
    }
    return rows;
}
