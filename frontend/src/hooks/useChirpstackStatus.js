import { useEffect, useState } from 'react';

// Is ChirpStack sync on in the backend? Also gives the device profiles that can be chosen.
export default function useChirpstackStatus() {
    const [status, setStatus] = useState({ enabled: false, defaultDeviceProfileId: '', deviceProfiles: [] });

    useEffect(() => {
        fetch('/api/chirpstack/status')
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error('status'))))
            .then((s) => setStatus({ deviceProfiles: [], defaultDeviceProfileId: '', ...s, loaded: true }))
            .catch(() => setStatus((s) => ({ ...s, loaded: true, failed: true })));
    }, []);

    return status;
}
