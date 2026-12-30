import { useCallback, useEffect, useRef, useState } from 'react';
import { serialize, saveErrorText, withTenant, kindOf } from '../utils/topology';
import { trackSave, savesDone } from '../utils/topologySync';
import { toast } from '../utils/toast';

const SAVE_DELAY_MS = 700;

// The saved drawing of one tenant as plain state { nodes, edges } for the Tree view: it is read and saved the same way the Topology view
// does (GET / PUT /api/topology/:tenantId, autosave a moment after every change, saved again when the person leaves), so both designs
// always show the same boxes.
//   change(fn)  fn(drawing) -> { drawing, error } (the functions of utils/topology.js). An error is shown as a toast and nothing changes.
export default function useTopologyDrawing(tenantId, tenantName) {
    const API = `/api/topology/${tenantId}`;
    const [drawing, setDrawing] = useState({ nodes: [], edges: [] });
    const [status, setStatus] = useState('loading');   // loading | saved | unsaved | saving | offline | error | failed
    const current = useRef(drawing);                    // the newest drawing, readable inside async code
    const loaded = useRef(false);                       // autosave stays off until the stored drawing has been read
    const lastSaved = useRef('');
    const latest = useRef('');
    const running = useRef(null);

    const put = useCallback((next) => {
        current.current = next;
        setDrawing(next);
    }, []);

    const load = useCallback(async () => {
        setStatus('loading');
        try {
            await savesDone();   // a save of the Topology view that is still on its way
            const res = await fetch(API);
            const flow = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(flow.error || 'Failed to load the topology');
            const nodes = (Array.isArray(flow.nodes) ? flow.nodes : []).map((n) => withTenant(n, tenantId));
            const edges = Array.isArray(flow.edges) ? flow.edges : [];
            lastSaved.current = serialize(nodes, edges);   // written the way the drawing is saved, so loading never looks like a change
            latest.current = lastSaved.current;
            loaded.current = true;
            put({ nodes, edges });
            setStatus('saved');
        } catch (err) {
            loaded.current = false;
            setStatus('failed');
            toast.error(err.message === 'Failed to fetch' ? 'Could not reach the server.' : err.message);
        }
    }, [API, tenantId, put]);
    useEffect(() => { load(); }, [load]);

    // Sends the newest drawing: 'ok', 'refused' (the server said why) or 'offline'. A save that is on its way is waited for.
    const save = useCallback(() => {
        if (running.current) return running.current;
        const run = async () => {
            try {
                while (latest.current !== lastSaved.current) {
                    const body = latest.current;
                    setStatus('saving');
                    const res = await fetch(API, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body });
                    if (!res.ok) {
                        const err = await res.json().catch(() => ({}));
                        setStatus('error');
                        toast.error(saveErrorText(err));
                        return 'refused';
                    }
                    lastSaved.current = body;
                }
                setStatus('saved');
                return 'ok';
            } catch {
                setStatus('offline');
                return 'offline';
            }
        };
        const job = run().finally(() => { if (running.current === job) running.current = null; });
        running.current = job;
        return trackSave(job);
    }, [API]);

    const saveNow = useCallback(async () => {
        const result = await save();
        if (result === 'ok') toast.success('Topology saved successfully.');
        else if (result === 'offline') toast.error('Could not reach the server. The topology was not saved.');
    }, [save]);

    useEffect(() => {
        if (!loaded.current) return undefined;
        latest.current = serialize(drawing.nodes, drawing.edges);
        if (latest.current === lastSaved.current) return undefined;
        setStatus((st) => (st === 'saving' ? st : 'unsaved'));
        const t = setTimeout(save, SAVE_DELAY_MS);
        return () => clearTimeout(t);
    }, [drawing, save]);

    // leaving the page, or switching to the Topology view, inside the delay must not lose the last change
    useEffect(() => {
        const flush = () => {
            if (!loaded.current || latest.current === lastSaved.current) return;
            trackSave(fetch(API, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: latest.current, keepalive: true }).catch(() => {}));
            lastSaved.current = latest.current;
        };
        window.addEventListener('pagehide', flush);
        return () => { window.removeEventListener('pagehide', flush); flush(); };
    }, [API]);

    // the first Network box carries the tenant's name (the Topology view does the same)
    useEffect(() => {
        if (status === 'loading' || status === 'failed' || !tenantName) return;
        const first = current.current.nodes.find((n) => kindOf(n) === 'network');
        if (!first || (first.data && first.data.label) === tenantName) return;
        put({ ...current.current, nodes: current.current.nodes.map((n) => (n === first ? { ...n, data: { ...n.data, label: tenantName } } : n)) });
    }, [tenantName, status, put]);

    const change = useCallback((fn) => {
        if (!loaded.current) return false;   // the stored drawing is still on its way (or could not be read)
        const result = fn(current.current);
        if (result.error) { toast.warning(result.error); return false; }
        put(result.drawing);
        return true;
    }, [put]);

    return { drawing, current, status, ready: status !== 'loading' && status !== 'failed', canSave: status === 'unsaved' || status === 'error' || status === 'offline', change, load, saveNow };
}
