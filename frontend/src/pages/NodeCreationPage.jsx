import { useEffect, useRef, useState } from 'react';
import useChirpstackStatus from '../hooks/useChirpstackStatus';
import { chirpstackNote, deviceInfoRows } from '../utils/chirpstack';
import { toast } from '../utils/toast';
import { confirmDialog } from '../utils/confirm';
import { asList, sameId } from '../utils/ids';
import { generateEui, generateAppKey, generateDevAddr, generateSessionKey, isEui, isAppKey, isDevAddr } from '../utils/keys';
import KeyField from '../components/common/KeyField';
import { copyText } from '../utils/keys';
import ListPager, { usePaging } from '../components/common/ListPager';
import Modal from '../components/common/Modal';
import ToggleSwitch from '../components/common/ToggleSwitch';
import { MODAL_BTN, MODAL_BTN_CANCEL, MODAL_BTN_PRIMARY } from '../components/common/modalClasses';
import { pageClass } from '../utils/layout';

const EMPTY_FORM = {
    deviceName: '',
    devEui: '',
    joinEui: '',           // Join EUI (EUI64), optional
    applicationId: '',
    mqttTopic: '',
    mode: 'OTAA',
    gatewayId: '',         // ID of the gateway ('' = none)
    deviceProfileId: '',   // ChirpStack device profile ID
    appKey: '',            // ChirpStack only (OTAA)
    devAddr: '',           // ChirpStack only (ABP): Device Address, 8 hex
    nwkSKey: '',           // ChirpStack only (ABP): Network Session Key, 32 hex
    appSKey: '',           // ChirpStack only (ABP): Application Session Key, 32 hex
    isDisabled: false      // the enable / disable switch (ChirpStack "is_disabled")
};

const iconProps = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const EyeIcon = () => (<svg {...iconProps}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>);
const EditIcon = () => (<svg {...iconProps}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>);
const TrashIcon = () => (<svg {...iconProps}><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /></svg>);

// fixed column widths (they add up to 100%), so the headers and the cells always line up; Actions is centred
const COLUMNS = [
    { key: 'deviceName', label: 'Device Name', width: '24%', align: 'left' },
    { key: 'devEui', label: 'Device Keys', width: '10%', align: 'center' },
    { key: 'application', label: 'Application', width: '15%', align: 'left' },
    { key: 'mode', label: 'Mode', width: '7%', align: 'left' },
    { key: 'gateway', label: 'Gateway', width: '12%', align: 'left' },
    { key: 'profile', label: 'Device Profile', width: '12%', align: 'left' },
    { key: 'status', label: 'Status', width: '9%', align: 'center' },
    { key: 'actions', label: 'Actions', width: '11%', align: 'center' },
];

// Device Creation page: a view-only device list. Devices are added, edited, enabled and deleted from a Node on the Topology canvas,
// which uses this component as a pop-up (onPopupClose set): preset.list = the devices of one application, otherwise the add / edit form.
export default function NodeCreationPage({ isCollapsed, preset = null, onPopupClose, nodeDeviceIds = [], takenDeviceIds = [], onAssign }) {
    const [formData, setFormData] = useState({ ...EMPTY_FORM });
    const chirpstack = useChirpstackStatus();
    const defaultProfileId = chirpstack.defaultDeviceProfileId || (chirpstack.deviceProfiles[0] && chirpstack.deviceProfiles[0].id) || '';
    const [devices, setDevices] = useState([]);
    const [devicesLoaded, setDevicesLoaded] = useState(false);
    const [gateways, setGateways] = useState([]);
    const [editingId, setEditingId] = useState(null);   // null = adding a new device, otherwise the one being edited
    const [showForm, setShowForm] = useState(false);    // the add / edit pop-up window is open
    const [saving, setSaving] = useState(false);
    const [switching, setSwitching] = useState(null);   // _id of the device whose switch is being saved
    const [applications, setApplications] = useState([]);   // ChirpStack applications for the Application ID dropdown

    const [appsState, setAppsState] = useState('loading');   // 'loading' | 'ok' | 'failed'

    const [nodeBoxes, setNodeBoxes] = useState([]);   // the Node boxes of this tenant's Topology drawing, for the drop-down
    const [nodeFilter, setNodeFilter] = useState('');  // '' = All
    useEffect(() => {
        if (onPopupClose) return;   // the pop-up has no drop-down
        const get = (url) => fetch(url, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(url))));
        get('/api/network/active')
            .then((a) => (a.tenant && a.tenant.id ? get(`/api/topology/${a.tenant.id}`) : { nodes: [] }))
            .then((t) => setNodeBoxes((t.nodes || []).filter((x) => x.type === 'node')
                .map((x) => ({ id: x.id, label: (x.data && x.data.label) || 'Node', deviceIds: (x.data && x.data.deviceIds) || [] }))
                .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))))
            .catch(() => toast.error('Could not load the Node list.'));
    }, []);   // eslint-disable-line react-hooks/exhaustive-deps

    // Load gateways from API on component mount
    useEffect(() => {
        fetchGateways();
    }, []);

    // Load devices from API on component mount
    useEffect(() => {
        fetchDevices();
    }, []);

    // Application ID dropdown: the applications of ChirpStack (when sync is off the field stays a text box)
    useEffect(() => {
        if (!chirpstack.enabled) return;
        fetch('/api/applications')
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error('applications'))))
            .then((list) => { setApplications(Array.isArray(list) ? list : []); setAppsState('ok'); })
            .catch(() => setAppsState('failed'));
    }, [chirpstack.enabled]);

    const fetchGateways = async () => {
        try {
            const response = await fetch('/api/gateways');
            const data = await response.json();
            setGateways(response.ok ? asList(data) : []);
        } catch (error) {
            console.error('Error fetching gateways:', error);
        }
    };

    const fetchDevices = async () => {
        try {
            const response = await fetch('/api/nodes');
            const data = await response.json();
            setDevices(response.ok ? asList(data) : []);
        } catch (error) {
            console.error('Error fetching devices:', error);
        } finally {
            setDevicesLoaded(true);
        }
    };

    const isEdit = editingId !== null;

    // ---- styles ----
    const alignClass = (key) => (COLUMNS.find((c) => c.key === key).align === 'center' ? 'text-center' : 'text-left');
    const thClass = (key) => `py-2.5 px-2 ${alignClass(key)} bg-[color:var(--c-header)] text-[color:var(--c-on-header)] text-[14px] font-bold border-b-2 border-b-[color:var(--c-header-line)]`;
    const tdClass = (key) => `py-2.5 px-2 ${alignClass(key)} border-b border-b-[color:var(--c-border)] text-[14px] leading-[1.4] text-[color:var(--c-text)] align-middle [overflow-wrap:anywhere]`;
    const iconBtn = 'w-8 h-8 p-0 inline-flex items-center justify-center border-none rounded-[6px] text-white cursor-pointer';
    // pop-up form: two columns (one on a phone)
    const labelClass = 'flex flex-col gap-1.5 text-[13px] font-semibold text-[color:var(--c-text-2)]';
    const fieldClass = 'block w-full h-9.5 py-0 px-2.5 m-0 box-border border border-[color:var(--c-border-strong)] rounded-[6px] text-[14px] font-[inherit] font-normal text-[color:var(--c-text)] bg-[color:var(--c-surface)] outline-none';
    const full = 'col-span-2 max-[560px]:col-span-1';

    // Generate Key: new Join EUI, Application Key (OTAA) and, for a new device, Device EUI.
    // An existing device keeps its Device EUI: it is the device's identity (feed data, downlinks and history follow it).
    const generateKeys = () => {
        setFormData((f) => ({
            ...f,
            devEui: editingId !== null ? f.devEui : generateEui(),
            joinEui: generateEui(),
            appKey: f.mode === 'OTAA' ? generateAppKey() : f.appKey,
            ...(f.mode === 'ABP' && chirpstack.enabled ? { devAddr: generateDevAddr(), nwkSKey: generateSessionKey(), appSKey: generateSessionKey() } : {})
        }));
        toast.success(formData.mode === 'OTAA' ? 'Generated Device EUI, Join EUI and Application Key'
            : chirpstack.enabled ? 'Generated Device EUI, Join EUI, Device Address and session keys' : 'Generated Device EUI and Join EUI (ABP has no Application Key)');
    };

    const openCreate = (applicationId = '') => {
        setEditingId(null);
        setFormData({ ...EMPTY_FORM, applicationId });
        setShowForm(true);
    };

    const closeForm = () => {
        if (saving) return;
        setShowForm(false);
        setEditingId(null);
        setFormData({ ...EMPTY_FORM });
        if (onPopupClose && !listOf) onPopupClose();
    };

    // Submit of the pop-up window: creates the device, or saves the changes of the edited one
    const handleSubmit = async (e) => {
        e.preventDefault();
        if (saving) return;

        if (!isEui(formData.devEui)) return toast.error('Device EUI must be 16 hex characters (0-9, a-f)');
        if (formData.joinEui.trim() && !isEui(formData.joinEui)) return toast.error('Join EUI must be 16 hex characters (0-9, a-f)');
        if (formData.mode === 'OTAA' && formData.appKey.trim() && !isAppKey(formData.appKey)) return toast.error('Application Key must be 32 hex characters (0-9, a-f)');
        // ABP activation (ChirpStack only): all three together or none; empty = leave the activation as it is
        const abpFilled = chirpstack.enabled && formData.mode === 'ABP' && [formData.devAddr, formData.nwkSKey, formData.appSKey].some((v) => v.trim());
        if (abpFilled) {
            if (!isDevAddr(formData.devAddr)) return toast.error('Device Address must be 8 hex characters (0-9, a-f)');
            if (!isAppKey(formData.nwkSKey)) return toast.error('Network Session Key must be 32 hex characters (0-9, a-f)');
            if (!isAppKey(formData.appSKey)) return toast.error('Application Session Key must be 32 hex characters (0-9, a-f)');
        }

        setSaving(true);
        try {
            const response = await fetch(isEdit ? `/api/nodes/${editingId}` : '/api/nodes', {
                method: isEdit ? 'PUT' : 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ ...formData, deviceProfileId: isEdit ? formData.deviceProfileId : (formData.deviceProfileId || defaultProfileId) })
            });

            const result = await response.json().catch(() => ({}));

            if (response.ok) {
                let activationNote = '';
                if (isEdit && abpFilled) {
                    // an edit saves the activation with its own call (it needs the device to exist in ChirpStack, which the save above made sure of)
                    const act = await fetch(`/api/nodes/${editingId}/activation`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ devAddr: formData.devAddr, nwkSKey: formData.nwkSKey, appSKey: formData.appSKey })
                    });
                    const actBody = await act.json().catch(() => ({}));
                    if (act.ok) activationNote = '\nActivation (Device Address and session keys) saved in ChirpStack.';
                    else toast.error(`The device was saved, but its activation was not: ${actBody.error || 'failed'}`);
                } else if (!isEdit && result.chirpstack && result.chirpstack.activated) {
                    activationNote = '\nActivation (Device Address and session keys) saved in ChirpStack.';
                }
                toast.success((isEdit ? 'Device updated successfully!' : 'Device created successfully!') + chirpstackNote(result.chirpstack) + activationNote);
                setShowForm(false);
                setEditingId(null);
                setFormData({ ...EMPTY_FORM });
                const newId = !isEdit && ((result.node || result)._id);
                if (newId && onAssign) onAssign(newId);
                if (onPopupClose && !listOf) onPopupClose(); else fetchDevices();
            } else {
                toast.error(result.error || `Failed to ${isEdit ? 'update' : 'create'} device`);
            }
        } catch (error) {
            console.error('Error saving device:', error);
            toast.error('Failed to connect to server');
        } finally {
            setSaving(false);
        }
    };

    const handleChange = (e) => {
        setFormData({
            ...formData,
            [e.target.name]: e.target.value
        });
    };

    const handleEdit = (device) => {
        setFormData({
            deviceName: device.deviceName,
            devEui: device.devEui,
            joinEui: device.joinEui || '',
            applicationId: device.applicationId,
            mqttTopic: device.mqttTopic,
            mode: device.mode,
            gatewayId: device.gatewayId || '',
            deviceProfileId: device.deviceProfileId || '',
            appKey: '',
            devAddr: '',
            nwkSKey: '',
            appSKey: '',
            isDisabled: !!device.isDisabled
        });
        setEditingId(device._id);
        setShowForm(true);
    };

    // Pop-up use: preset.device = edit that device, otherwise a new device with preset.applicationId chosen
    const listOf = preset && preset.list;
    const confirming = useRef(false);   // the delete question is open: Esc must close only the question

    useEffect(() => {
        if (!preset || preset.list) return;
        if (preset.device) {
            handleEdit(preset.device);
        } else {
            openCreate(preset.applicationId || '');
        }
    }, [preset]);

    // The switch of a table row: ChirpStack and the dashboard change together (the server does ChirpStack first and refuses the change if it fails)
    const toggleDevice = async (device, enable) => {
        if (switching) return;
        setSwitching(device._id);
        try {
            const response = await fetch(`/api/nodes/${device._id}/disabled`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ isDisabled: !enable })
            });
            const result = await response.json().catch(() => ({}));
            if (response.ok) {
                toast.success(`${device.deviceName} ${enable ? 'enabled' : 'disabled'}.` + (result.chirpstack && result.chirpstack.enabled ? '\nAlso changed in ChirpStack.' : ''));
                setDevices((list) => list.map((d) => (d._id === device._id ? { ...d, isDisabled: !enable } : d)));
            } else {
                toast.error(result.error || 'Failed to change the device state');
            }
        } catch (error) {
            console.error('Error changing device state:', error);
            toast.error('Failed to connect to server');
        } finally {
            setSwitching(null);
        }
    };

    const handleDelete = async (id) => {
        confirming.current = true;
        const ok = await confirmDialog({
            title: 'Delete device?',
            message: 'This device will be removed from ChirpStack and from the dashboard. If ChirpStack cannot remove it, it is kept in both.',
            confirmText: 'Delete'
        });
        confirming.current = false;
        if (!ok) return;

        try {
            const response = await fetch(`/api/nodes/${id}`, {
                method: 'DELETE'
            });

            const result = await response.json().catch(() => ({}));
            if (response.ok) {
                toast.success('Device deleted successfully!' + chirpstackNote(result.chirpstack));
            } else {
                toast.error(result.error || 'Failed to delete device');
            }
            fetchDevices();
        } catch (error) {
            console.error('Error deleting device:', error);
            toast.error('Failed to connect to server');
        }
    };

    const formModal = showForm && (
                <Modal
                    title={isEdit ? 'Edit device' : 'Add device'}
                    subtitle={chirpstack.enabled ? (isEdit ? 'Changes are saved here and in ChirpStack' : 'It is created here and in ChirpStack') : 'It is saved in the dashboard'}
                    onClose={closeForm}
                    maxWidth="680px"
                >
                    <form onSubmit={handleSubmit} className="grid grid-cols-2 max-[560px]:grid-cols-1 gap-4">
                        <label className={labelClass}>
                            Device Name
                            <input
                                type="text"
                                name="deviceName"
                                value={formData.deviceName}
                                onChange={handleChange}
                                className={fieldClass}
                                placeholder="e.g. mohan, lucky"
                                required
                                autoFocus
                            />
                        </label>
                        <label className={labelClass}>
                            Mode
                            <select
                                name="mode"
                                value={formData.mode}
                                onChange={handleChange}
                                className={fieldClass}
                            >
                                <option value="OTAA">OTAA</option>
                                <option value="ABP">ABP</option>
                            </select>
                        </label>

                        <div className={`${full} border border-[color:var(--c-border)] rounded-[8px] pt-3.5 px-4 pb-1 bg-[color:var(--c-surface-2)]`}>
                            <div className="flex items-center justify-between mb-3 gap-2.5 flex-wrap">
                                <strong className="text-[14px] text-[color:var(--c-text)]">Device identity and keys</strong>
                                <button
                                    type="button"
                                    onClick={generateKeys}
                                    className="h-8 py-0 px-3.5 bg-[#8e44ad] text-white border-none rounded-[6px] text-[13px] font-bold cursor-pointer"
                                    title={isEdit ? 'New Join EUI and Application Key (the Device EUI of an existing device stays)' : 'New Device EUI, Join EUI and Application Key'}
                                >
                                    Generate Key
                                </button>
                            </div>
                            <KeyField
                                label="Device EUI (EUI64)"
                                name="devEui"
                                value={formData.devEui}
                                onChange={handleChange}
                                onGenerate={!isEdit ? () => setFormData((f) => ({ ...f, devEui: generateEui() })) : undefined}
                                generateDisabledReason="The Device EUI of an existing device is kept (its data follows it). Create a new device for a new EUI."
                                maxLength={16}
                                placeholder="16 hex characters, e.g. 50c6c10d19c40cce"
                            />
                            <KeyField
                                label="Join EUI (EUI64)"
                                hint="(optional)"
                                name="joinEui"
                                value={formData.joinEui}
                                onChange={handleChange}
                                onGenerate={() => setFormData((f) => ({ ...f, joinEui: generateEui() }))}
                                maxLength={16}
                                placeholder="16 hex characters"
                            />
                            {formData.mode === 'OTAA' ? (
                                <KeyField
                                    label="Application Key"
                                    name="appKey"
                                    value={formData.appKey}
                                    onChange={handleChange}
                                    onGenerate={() => setFormData((f) => ({ ...f, appKey: generateAppKey() }))}
                                    maxLength={32}
                                    placeholder={isEdit ? 'Leave empty to keep the current key' : '32 hex characters, saved as the device key in ChirpStack'}
                                />
                            ) : chirpstack.enabled ? (
                                <>
                                    <KeyField
                                        label="Device Address"
                                        hint={isEdit ? '(leave all three empty to keep the activation)' : '(optional)'}
                                        name="devAddr"
                                        value={formData.devAddr}
                                        onChange={handleChange}
                                        onGenerate={() => setFormData((f) => ({ ...f, devAddr: generateDevAddr() }))}
                                        maxLength={8}
                                        placeholder="8 hex characters, e.g. 26011bda"
                                    />
                                    <KeyField
                                        label="Network Session Key"
                                        name="nwkSKey"
                                        value={formData.nwkSKey}
                                        onChange={handleChange}
                                        onGenerate={() => setFormData((f) => ({ ...f, nwkSKey: generateSessionKey() }))}
                                        maxLength={32}
                                        placeholder="32 hex characters"
                                    />
                                    <KeyField
                                        label="Application Session Key"
                                        name="appSKey"
                                        value={formData.appSKey}
                                        onChange={handleChange}
                                        onGenerate={() => setFormData((f) => ({ ...f, appSKey: generateSessionKey() }))}
                                        maxLength={32}
                                        placeholder="32 hex characters"
                                    />
                                    <p className="text-[12px] text-[color:var(--c-muted)] m-0 mb-3.5">ABP has no Application Key. The Device Address and the two session keys activate the device in ChirpStack; ChirpStack keeps the keys and this page cannot show them again.</p>
                                </>
                            ) : (
                                <p className="text-[12px] text-[color:var(--c-muted)] m-0 mb-3.5">ABP devices have no Application Key. Switch Mode to OTAA to set one.</p>
                            )}
                            <p className="text-[12px] text-[color:var(--c-muted)] m-0 mb-3">
                                {chirpstack.enabled
                                    ? 'Copy the Application Key now: ChirpStack keeps it, this page cannot show it again.'
                                    : 'ChirpStack sync is OFF: the Application Key is not saved anywhere. Copy it into your device or ChirpStack yourself.'}
                            </p>
                        </div>

                        <label className={labelClass}>
                            Application ID
                            {applications.length > 0 ? (
                                <select
                                    name="applicationId"
                                    value={formData.applicationId}
                                    onChange={handleChange}
                                    className={fieldClass}
                                    required
                                >
                                    <option value="">Select application</option>
                                    {applications.map(a => (
                                        <option key={a.id} value={a.id}>{a.name} ({a.id})</option>
                                    ))}
                                    {formData.applicationId && !applications.some(a => sameId(a.id, formData.applicationId)) && (
                                        <option value={formData.applicationId}>{formData.applicationId} (not in ChirpStack list)</option>
                                    )}
                                </select>
                            ) : (
                                <input
                                    type="text"
                                    name="applicationId"
                                    value={formData.applicationId}
                                    onChange={handleChange}
                                    className={fieldClass}
                                    placeholder="Enter application ID"
                                    required
                                />
                            )}
                        </label>
                        <label className={labelClass}>
                            Gateway (optional)
                            <select
                                name="gatewayId"
                                value={formData.gatewayId}
                                onChange={handleChange}
                                className={fieldClass}
                            >
                                <option value="">No gateway</option>
                                {gateways.map((gateway) => (
                                    <option key={gateway._id} value={gateway._id}>
                                        {gateway.gatewayName}
                                    </option>
                                ))}
                            </select>
                        </label>

                        {chirpstack.enabled && (
                            <label className={`${labelClass} ${full}`}>
                                ChirpStack Device Profile
                                {chirpstack.deviceProfiles.length > 0 ? (
                                    <select
                                        name="deviceProfileId"
                                        value={isEdit ? formData.deviceProfileId : (formData.deviceProfileId || defaultProfileId)}
                                        onChange={handleChange}
                                        className={fieldClass}
                                    >
                                        {isEdit && <option value="">Keep current profile</option>}
                                        {chirpstack.deviceProfiles.map((p) => (
                                            <option key={p.id} value={p.id}>{p.name}</option>
                                        ))}
                                    </select>
                                ) : (
                                    <input
                                        type="text"
                                        name="deviceProfileId"
                                        value={isEdit ? formData.deviceProfileId : (formData.deviceProfileId || defaultProfileId)}
                                        onChange={handleChange}
                                        className={fieldClass}
                                        placeholder={isEdit ? 'Leave empty to keep the current profile' : 'Device profile ID from ChirpStack'}
                                    />
                                )}
                            </label>
                        )}

                        <div className={`${full} flex items-center gap-3 border border-[color:var(--c-border)] rounded-[8px] py-2.5 px-4 bg-[color:var(--c-surface-2)]`}>
                            <ToggleSwitch
                                checked={!formData.isDisabled}
                                onChange={(on) => setFormData((f) => ({ ...f, isDisabled: !on }))}
                                label="Device enabled"
                                title={formData.isDisabled ? 'Disabled - click to enable' : 'Enabled - click to disable'}
                            />
                            <div className="flex flex-col gap-0.5 min-w-0">
                                <strong className={`text-[14px] ${formData.isDisabled ? 'text-[color:var(--c-muted)]' : 'text-[color:var(--c-success)]'}`}>{formData.isDisabled ? 'Device disabled' : 'Device enabled'}</strong>
                                <span className="text-[12px] text-[color:var(--c-muted)]">
                                    {chirpstack.enabled
                                        ? 'Saved in ChirpStack too: a disabled device stays in the list, but ChirpStack ignores its uplinks.'
                                        : 'ChirpStack sync is OFF: the state is saved in the dashboard only.'}
                                </span>
                            </div>
                        </div>

                        <p className={`${full} text-[12px] text-[color:var(--c-muted)] m-0`}>
                            The MQTT topic is generated automatically from the Application ID and Device EUI,
                            saved with the device, and subscribed to as soon as the device is created.
                        </p>

                        <div className={`${full} flex justify-end gap-3 mt-1 max-[420px]:flex-col-reverse max-[420px]:[&>button]:w-full`}>
                            <button type="button" onClick={closeForm} disabled={saving} className={`${MODAL_BTN} ${MODAL_BTN_CANCEL}`}>Cancel</button>
                            <button type="submit" disabled={saving} className={`${MODAL_BTN} ${MODAL_BTN_PRIMARY} ${saving ? 'opacity-[0.6]' : ''}`}>{saving ? 'Saving...' : (isEdit ? 'Update' : 'Create')}</button>
                        </div>
                    </form>
                </Modal>
    );

    // The page lists only the devices of the tenant in use: those whose application belongs to it.
    // Without ChirpStack there are no tenants, so every device shows.
    const tenantDevices = !chirpstack.loaded || chirpstack.failed ? []   // tenant unknown: show nothing rather than every tenant's devices
        : !chirpstack.enabled ? devices
        : devices.filter((d) => applications.some((a) => sameId(a.id, d.applicationId)));
    const waiting = !devicesLoaded || !chirpstack.loaded || (chirpstack.enabled && appsState === 'loading');

    // the Device EUI / Join EUI / Application Key pop-up of one device (the key is read from ChirpStack only when the eye is clicked)
    const [keysFor, setKeysFor] = useState(null);   // { device, state: 'loading' | 'ok' | 'failed', keys }
    const openKeys = async (device) => {
        setKeysFor({ device, state: 'loading' });
        // what ChirpStack knows (last seen, battery, margin, activation) is asked at the same time and shown when it arrives
        fetch(`/api/nodes/${device._id}/chirpstack`, { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : Promise.reject(new Error('failed'))))
            .then((info) => setKeysFor((k) => (k && k.device === device ? { ...k, info, infoState: 'ok' } : k)))
            .catch(() => setKeysFor((k) => (k && k.device === device ? { ...k, infoState: 'failed' } : k)));
        try {
            const r = await fetch(`/api/nodes/${device._id}/keys`, { cache: 'no-store' });
            const body = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(body.error || 'failed');
            setKeysFor((k) => (k && k.device === device ? { ...k, state: 'ok', keys: body } : k));
        } catch (e) {
            setKeysFor((k) => (k && k.device === device ? { ...k, state: 'failed', error: e.message } : k));
        }
    };
    const copy = async (text) => {
        if (await copyText(text)) toast.success('Copied'); else toast.error('Could not copy');
    };
    const keyRows = keysFor && keysFor.state === 'ok' ? [
        ['Device EUI', keysFor.keys.devEui, ''],
        ['Join EUI', keysFor.keys.joinEui, 'Not set'],
        ['Application Key', keysFor.keys.appKey, keysFor.keys.chirpstack ? 'Not saved in ChirpStack' : 'Not available (ChirpStack sync is off)'],
    ] : [];
    const infoRows = keysFor && keysFor.infoState === 'ok' ? deviceInfoRows(keysFor.info) : [];
    const keysModal = keysFor && (
        <Modal title="Device Keys" subtitle={keysFor.device.deviceName} onClose={() => setKeysFor(null)} maxWidth="560px">
            {keysFor.state === 'loading' && <p className="m-0 text-center text-[color:var(--c-muted)]">Loading...</p>}
            {keysFor.state === 'failed' && <p role="alert" className="m-0 text-center text-[#be123c] dark:text-[color:color-mix(in_srgb,#be123c_45%,white)] font-semibold">{keysFor.error}</p>}
            {keysFor.state === 'ok' && (
                <div className="flex flex-col gap-3">
                    {keyRows.map(([label, value, empty]) => (
                        <div key={label}>
                            <div className="text-[12px] font-bold text-[color:var(--c-text-2)] mb-1">{label}</div>
                            <div className="flex items-center gap-2">
                                <code className="flex-1 min-w-0 py-2 px-3 rounded-[6px] bg-[color:var(--c-surface-2)] text-[color:var(--c-text)] text-[13px] break-all">{value || <span className="text-[color:var(--c-muted)]">{empty}</span>}</code>
                                {value && <button type="button" onClick={() => copy(value)} className="py-1.5 px-3 border border-[color:var(--c-border-strong)] rounded-[6px] bg-[color:var(--c-surface)] text-[color:var(--c-text)] cursor-pointer text-[12px] font-semibold">Copy</button>}
                            </div>
                        </div>
                    ))}
                    {infoRows.length > 0 && (
                        <div className="mt-2 pt-3 border-t border-[color:var(--c-border)]">
                            <div className="text-[13px] font-bold text-[color:var(--c-text)] mb-2">From ChirpStack</div>
                            <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
                                {infoRows.map(([label, text]) => (
                                    <div key={label} className="contents">
                                        <dt className="font-semibold text-[color:var(--c-text-2)]">{label}</dt>
                                        <dd className="m-0 text-[color:var(--c-text)] break-all">{text}</dd>
                                    </div>
                                ))}
                            </dl>
                        </div>
                    )}
                    {keysFor.infoState === 'failed' && <p className="m-0 text-[12px] text-[color:var(--c-muted)]">The device status could not be read from ChirpStack.</p>}
                </div>
            )}
        </Modal>
    );

    const box = nodeBoxes.find((x) => x.id === nodeFilter);
    const shownDevices = box ? tenantDevices.filter((d) => box.deviceIds.includes(String(d._id).toLowerCase())) : tenantDevices;

    const paging = usePaging(shownDevices);   // 10 a page to begin with

    const table = (rows, controls) => {
        const columns = controls ? COLUMNS : COLUMNS.filter((c) => c.key !== 'actions');
        return (
                <div className="border border-[color:var(--c-border)] rounded-[8px] overflow-x-auto [-webkit-overflow-scrolling:touch]">
                    <table className="w-full border-collapse table-fixed min-w-[860px]">
                        <colgroup>
                            {columns.map((c) => (<col key={c.key} style={{ width: c.width }} />))}
                        </colgroup>
                        <thead>
                            <tr>
                                {columns.map((c) => (<th key={c.key} className={thClass(c.key)}>{c.label}</th>))}
                            </tr>
                        </thead>
                        <tbody className="[&>tr:last-child>td]:border-b-0">
                            {rows.length === 0 && (
                                <tr>
                                    <td colSpan={columns.length} className="text-[14px] align-middle text-center text-[color:var(--c-muted)] py-6 px-3">
                                        {controls ? (devicesLoaded ? 'No devices yet.' : 'Loading...')
                                            : waiting ? 'Loading...'
                                            : appsState === 'failed' || chirpstack.failed ? 'Could not load the applications of this tenant. Refresh the page to try again.'
                                            : box ? `No devices on ${box.label} yet.`
                                            : 'No devices in this tenant yet - add one with the "+" on a Node in the Topology page'}
                                    </td>
                                </tr>
                            )}

                            {rows.map((device, i) => (
                                <tr key={device._id} className={i % 2 === 0 ? 'bg-[color:var(--c-surface)]' : 'bg-[color:var(--c-surface-2)]'}>
                                    <td className={`${tdClass('deviceName')} font-semibold ${device.isDisabled ? 'text-[color:var(--c-muted)]' : ''}`}>{device.deviceName}</td>
                                    <td className={tdClass('devEui')}>
                                        <button type="button" onClick={() => openKeys(device)} aria-label={`View the keys of ${device.deviceName}`} title="View Device EUI, Join EUI and Application Key" className="inline-flex items-center justify-center w-8 h-8 border-none rounded-full cursor-pointer bg-[color:var(--c-surface-2)] text-[color:var(--c-text-2)] hover:bg-[color:var(--c-border)]"><EyeIcon /></button>
                                    </td>
                                    <td className={tdClass('application')} title={device.applicationId}>
                                        {(applications.find(a => sameId(a.id, device.applicationId)) || {}).name || device.applicationId}
                                    </td>
                                    <td className={tdClass('mode')}>{device.mode}</td>
                                    <td className={tdClass('gateway')}>{device.gatewayName || '-'}</td>
                                    <td className={tdClass('profile')} title={device.deviceProfileId}>
                                        {(chirpstack.deviceProfiles.find(p => sameId(p.id, device.deviceProfileId)) || {}).name || '-'}
                                    </td>
                                    <td className={tdClass('status')}>
                                        {!controls ? (
                                            <span className={`inline-block py-1 px-2.5 rounded-full text-[12px] font-bold text-white ${device.isDisabled ? 'bg-[#c0392b]' : 'bg-[#1e8449]'}`}>{device.isDisabled ? 'Disabled' : 'Enabled'}</span>
                                        ) : (
                                        <div className="flex items-center justify-center">
                                            <ToggleSwitch
                                                checked={!device.isDisabled}
                                                busy={switching === device._id}
                                                disabled={!!switching}
                                                onChange={(on) => toggleDevice(device, on)}
                                                label={`${device.deviceName} enabled`}
                                                title={device.isDisabled ? 'Disabled - click to enable' : 'Enabled - click to disable'}
                                            />
                                        </div>
                                        )}
                                    </td>
                                    {controls && (
                                    <td className={tdClass('actions')}>
                                        <div className="flex items-center justify-center gap-2">
                                            <button type="button" className={`${iconBtn} bg-[#f39c12]`} onClick={() => handleEdit(device)} title="Edit device" aria-label={`Edit ${device.deviceName}`}><EditIcon /></button>
                                            <button type="button" className={`${iconBtn} bg-[#e74c3c]`} onClick={() => handleDelete(device._id)} title="Delete device" aria-label={`Delete ${device.deviceName}`}><TrashIcon /></button>
                                        </div>
                                    </td>
                                    )}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
        );
    };

    if (onPopupClose) {
        if (formModal || !listOf) return formModal || null;
        const free = devices.filter((d) => sameId(d.applicationId, listOf) && !takenDeviceIds.includes(String(d._id).toLowerCase()));
        return (
            <>
            <Modal title="Devices" subtitle={preset.name} onClose={() => { if (!confirming.current && !keysFor) onPopupClose(); }} maxWidth="1100px">
                {table(devices.filter((d) => nodeDeviceIds.includes(String(d._id).toLowerCase())), true)}
                {/* devices of this application that are on no Node yet (made before, or their Node was removed) */}
                {free.length > 0 && (
                    <label className="flex flex-wrap items-center gap-2 mt-4 text-[13px] font-semibold text-[color:var(--c-text-2)]">
                        Add an existing device to this Node
                        <select value="" onChange={(e) => onAssign(e.target.value)} className="h-9 px-2 border border-[color:var(--c-border-strong)] rounded-[6px] bg-[color:var(--c-surface)] text-[color:var(--c-text)]">
                            <option value="">Select device</option>
                            {free.map((d) => (<option key={d._id} value={d._id}>{d.deviceName} ({d.devEui})</option>))}
                        </select>
                    </label>
                )}
            </Modal>
            {keysModal}
            </>
        );
    }

    return (
        <div className={pageClass(isCollapsed)}>
            <h2 className="mb-5">Device Management</h2>

            <div className="bg-[color:var(--c-surface)] rounded-[8px] [box-shadow:0_0_0_1px_var(--c-border),_0_2px_10px_rgba(0,0,0,0.1)] p-5">
                <h3 className="mt-0 mx-0 mb-1.5 text-[color:var(--c-text-2)]">Device List</h3>
                <label className="flex flex-wrap items-center gap-2 mb-3 text-[13px] font-semibold text-[color:var(--c-text-2)]">
                    Node
                    <select value={nodeFilter} onChange={(e) => { setNodeFilter(e.target.value); paging.setPage(1); }} className="h-9 min-w-44 px-2 border border-[color:var(--c-border-strong)] rounded-[6px] bg-[color:var(--c-surface)] text-[color:var(--c-text)] text-[14px]">
                        <option value="">All</option>
                        {nodeBoxes.map((x) => (<option key={x.id} value={x.id}>{x.label}</option>))}
                    </select>
                    <span className="font-normal text-[color:var(--c-muted)]">{shownDevices.length} device{shownDevices.length === 1 ? '' : 's'}</span>
                </label>
                <p className="text-[12px] mt-0 mx-0 mb-3.5 text-[color:var(--c-muted)]">
                    View only. To add, edit, enable or delete a device, use the + and eye buttons of a Node on the Topology page.
                    {chirpstack.error ? ` (${chirpstack.error})` : ''}
                </p>

                {table(paging.rows, false)}
                {shownDevices.length > 0 && <ListPager paging={paging} total={shownDevices.length} suffix="in this list" />}

            </div>

            {formModal}
            {keysModal}
        </div>
    );
}
