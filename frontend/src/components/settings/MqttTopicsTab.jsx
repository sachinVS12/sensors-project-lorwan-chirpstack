import { useCallback, useEffect, useState } from 'react';
import { toast } from '../../utils/toast';
import Modal from '../common/Modal';
import ListPager, { usePaging } from '../common/ListPager';

const PIN_KEY = 'mqttPinnedDevice';
const readPin = () => { try { return localStorage.getItem(PIN_KEY) || ''; } catch { return ''; } };
let lastData = null;   // shown at once when the tab is opened again, then refreshed

const BTN = 'h-9 px-4 font-[inherit] text-[13px] font-semibold rounded-[4px] cursor-pointer disabled:opacity-50 disabled:cursor-default';

// the same table look as the Application page
const TH = 'py-2.5 px-3 bg-[color:var(--c-header)] text-[color:var(--c-on-header)] text-[14px] font-bold border-b-2 border-b-[color:var(--c-header-line)] whitespace-nowrap';
const TD = 'py-2.5 px-3 border-b border-b-[color:var(--c-border)] text-[14px] leading-[1.4] text-[color:var(--c-text)] align-middle [overflow-wrap:anywhere]';
const ICON = 'inline-flex items-center justify-center w-8 h-8 rounded-[6px] cursor-pointer bg-transparent border border-[color:var(--c-border)] text-[color:var(--c-text)] hover:border-[color:var(--c-accent2)]';
const Svg = ({ d }) => <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const EYE = 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z';
const PENCIL = 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4';
const CHECK = 'M5 13l4 4L19 7';

function ViewTopic({ device, onClose }) {
    return (
        <Modal title="MQTT topic" subtitle={`${device.applicationName || 'Application'} / ${device.deviceName}`} onClose={onClose}>
            <div className="p-3 rounded-[6px] bg-[color:var(--c-tint)] text-[14px] break-all text-[color:var(--c-text)]">{device.topic}</div>
            <p className="mb-0 text-[13px] text-[color:var(--c-text-2)]">{device.topic === device.defaultTopic ? 'Default topic' : 'Custom topic'}</p>
        </Modal>
    );
}

function EditTopic({ device, onSaved, onClose }) {
    const [value, setValue] = useState(device.topic);
    const [busy, setBusy] = useState(false);

    const save = async (topic) => {
        setBusy(true);
        try {
            const res = await fetch(`/api/settings/mqtt/${device.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic }) });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'Failed to save the topic');
            onSaved({ ...device, ...data.device });
            toast.success(`Topic saved successfully for ${device.deviceName}.`);
            onClose();
        } catch (err) {
            toast.error(err.message);
            setBusy(false);
        }
    };

    return (
        <Modal title="Edit MQTT topic" subtitle={device.deviceName} onClose={onClose}>
            <form onSubmit={(e) => { e.preventDefault(); save(value); }}>
                <textarea aria-label="MQTT topic" value={value} onChange={(e) => setValue(e.target.value.replace(/[\r\n]/g, ''))} rows={3} maxLength={250} spellCheck="false"
                    className="block w-full box-border p-3 rounded-[6px] border border-[color:var(--c-border)] bg-[color:var(--c-surface-2)] text-[color:var(--c-text)] font-[inherit] text-[14px] break-all" />
                <div className="mt-4 flex flex-wrap justify-end gap-2">
                    <button type="button" disabled={busy || device.topic === device.defaultTopic} onClick={() => save('')} className={`${BTN} border border-[color:var(--c-border)] text-[color:var(--c-text)] bg-[color:var(--c-tint)]`}>Use default</button>
                    <button type="submit" disabled={busy || !value.trim() || value.trim() === device.topic} className={`${BTN} border-none text-[color:var(--c-on-accent)] bg-[color:var(--c-accent)]`}>Save topic</button>
                </div>
            </form>
        </Modal>
    );
}

// Settings > MQTT: the topic each device is subscribed to; a change applies at once.
export default function MqttTopicsTab() {
    const [data, setData] = useState(lastData);
    const [pin, setPin] = useState(readPin);
    const [popup, setPopup] = useState(null);   // { type: 'view' | 'edit', device }
    useEffect(() => { if (data) lastData = data; }, [data]);
    const choosePin = (id) => {
        setPin(id);
        try { localStorage.setItem(PIN_KEY, id); } catch { /* kept until the page is closed */ }
    };
    const [error, setError] = useState('');

    const [search, setSearch] = useState('');
    const q = search.trim().toLowerCase();
    const shown = [...(data?.devices || [])]
        .filter((d) => !q || `${d.applicationName} ${d.deviceName} ${d.topic}`.toLowerCase().includes(q))
        .sort((a, b) => (b.id === pin) - (a.id === pin));
    const paging = usePaging(shown);
    const setActive = (d) => {
        choosePin(d.id);
        paging.setPage(1);
        toast.success(`Active MQTT topic: ${d.topic}`);
    };

    const load = useCallback(async () => {
        setError('');
        try {
            const res = await fetch('/api/settings/mqtt');
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(body.error || 'Failed to load MQTT topics');
            setData(body);
        } catch (err) {
            setError(err.message);
        }
    }, []);
    useEffect(() => { load(); }, [load]);

    if (error && !data) return <p className="text-[color:var(--c-danger)]">{error} <button type="button" onClick={load} className={BTN}>Try again</button></p>;
    if (!data) return <p className="text-[color:var(--c-text-2)]">Loading topics...</p>;

    const onSaved = (device) => setData((d) => ({ ...d, devices: d.devices.map((x) => (x.id === device.id ? device : x)) }));

    return (
        <>
            <div className="flex justify-between items-center gap-3 mb-3 flex-wrap">
                <h3 className="m-0 text-[color:var(--c-text-2)]">MQTT Topic List</h3>
                <div className="flex items-center gap-3 flex-wrap">
                    <input className="block h-9.5 py-0 px-2.5 m-0 box-border border border-[color:var(--c-border-strong)] rounded-[6px] text-[14px] font-[inherit] text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none w-[280px] max-w-full max-[480px]:w-full"
                        placeholder="Search by application or device" aria-label="Search MQTT topics" value={search} onChange={(e) => { setSearch(e.target.value); paging.setPage(1); }} />
                    <button type="button" onClick={load} className="h-9.5 py-0 px-4.5 bg-[color:var(--c-surface)] text-[color:var(--c-accent2)] border border-[color:var(--c-accent2)] rounded-[6px] text-[14px] font-[inherit] cursor-pointer">Refresh</button>
                </div>
            </div>
            <p className="mt-0 mb-3 text-[13px] break-all text-[color:var(--c-text-2)]">
                Broker {data.broker}: <strong className={data.connected ? 'text-[color:var(--c-success)]' : 'text-[color:var(--c-danger)]'}>{data.connected ? 'Connected' : 'Not connected'}</strong>
            </p>
            <div className="mb-3 py-3 px-4 rounded-[8px] border border-[color:var(--c-border)] bg-[color:var(--c-tint)] text-[14px] break-all text-[color:var(--c-text)]">
                <div><strong>Topic format:</strong> <code>application/{'<Application ID>'}/device/{'<DevEUI>'}/event/up</code></div>
                <div className="mt-1.5 text-[13px] text-[color:var(--c-text-2)]"><strong>Example:</strong> <code>application/a1b2c3d4-1111-2222-3333-abcdefabcdef/device/70b3d57ed0001234/event/up</code></div>
            </div>
            <div className="border border-[color:var(--c-border)] rounded-[8px] overflow-x-auto [-webkit-overflow-scrolling:touch]">
                <table className="w-full border-collapse table-fixed min-w-[760px]">
                    <thead>
                        <tr>
                            <th className={`${TH} text-left w-[27%]`}>Application name</th>
                            <th className={`${TH} text-left w-[27%]`}>Device name</th>
                            <th className={`${TH} text-center w-[16%]`}>MQTT topic</th>
                            <th className={`${TH} text-center w-[10%]`}>Edit</th>
                            <th className={`${TH} text-center w-[20%]`}>Active</th>
                        </tr>
                    </thead>
                    <tbody className="[&>tr:last-child>td]:border-b-0">
                        {shown.length === 0 ? (
                            <tr><td colSpan={5} className="text-[14px] text-center text-[color:var(--c-text-2)] py-6 px-3">{data.devices.length === 0 ? 'No devices yet. Create a node and its topic appears here.' : 'No topic matches your search'}</td></tr>
                        ) : paging.rows.map((d, i) => (
                            <tr key={d.id} className={i % 2 === 0 ? 'bg-[color:var(--c-surface)]' : 'bg-[color:var(--c-surface-2)]'}>
                                <td className={`${TD} text-left font-semibold`}>{d.applicationName || '-'}</td>
                                <td className={`${TD} text-left`}>{d.deviceName}</td>
                                <td className={`${TD} text-center`}><button type="button" className={ICON} title="View topic" aria-label={`View topic of ${d.deviceName}`} onClick={() => setPopup({ type: 'view', device: d })}><Svg d={EYE} /></button></td>
                                <td className={`${TD} text-center`}><button type="button" className={ICON} title="Edit topic" aria-label={`Edit topic of ${d.deviceName}`} onClick={() => setPopup({ type: 'edit', device: d })}><Svg d={PENCIL} /></button></td>
                                <td className={`${TD} text-center`}>
                                    {d.id === pin
                                        ? <span className="inline-flex items-center gap-1.5 font-bold text-[color:var(--c-success)]"><Svg d={CHECK} />Active</span>
                                        : <button type="button" className={`${BTN} border border-[color:var(--c-border)] bg-transparent text-[color:var(--c-text)]`} onClick={() => setActive(d)}>Set active</button>}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <ListPager paging={paging} total={shown.length} filteredFrom={data.devices.length} />
            {popup?.type === 'view' && <ViewTopic device={popup.device} onClose={() => setPopup(null)} />}
            {popup?.type === 'edit' && <EditTopic device={popup.device} onSaved={(d) => { onSaved(d); choosePin(d.id); }} onClose={() => setPopup(null)} />}
        </>
    );
}
