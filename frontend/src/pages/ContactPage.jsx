import { useState } from 'react';
import { toast } from '../utils/toast';
import { pageClass } from '../utils/layout';
import WalkingRobot from '../components/WalkingRobot';

const SERVICES = ['Not sure yet / something else', 'Gateway setup', 'Device onboarding', 'Dashboard and reports', 'Alerts and thresholds'];
const EMPTY = { name: '', email: '', phone: '', service: SERVICES[0], company: '', message: '' };
const MAX_WORDS = 500;
const MAX_CHARS = 6000;   // room for 500 long words; the backend cuts at the same length
const countWords = (text) => text.split(/\s+/).filter(Boolean).length;
const CARD = 'rounded-[16px] border border-[color:var(--c-border)] bg-[color:var(--c-surface)]';
const INPUT = 'w-full box-border rounded-[10px] border border-[color:var(--c-border)] bg-[color:var(--c-surface-2)] text-[color:var(--c-text)] placeholder:text-[color:var(--c-muted)] px-3.5 py-3 text-[14px] font-[inherit] focus:outline-2 focus:outline-[color:var(--c-accent)]';
const LABEL = 'flex flex-col gap-1.5 text-[13px] font-bold text-[color:var(--c-text-2)] min-w-0';

export default function ContactPage() {
    const [form, setForm] = useState(EMPTY);
    const [status, setStatus] = useState(null);   // { ok, text }
    const [busy, setBusy] = useState(false);
    const bind = (key) => ({ className: INPUT, value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });

    const words = countWords(form.message);
    const over = words - MAX_WORDS;

    const send = async (e) => {
        e.preventDefault();
        if (over > 0) return;
        setBusy(true);
        setStatus(null);
        try {
            const res = await fetch('/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'The message could not be sent.');
            setForm(EMPTY);
            setStatus({ ok: true, text: data.reply });
            toast.success('Message sent successfully');
        } catch (err) {
            // fetch throws a TypeError (worded differently by each browser) when the server cannot be reached
            const text = err instanceof TypeError ? 'Could not reach the server. Check your connection and try again.' : err.message;
            setStatus({ ok: false, text });
            toast.error(text);
        }
        setBusy(false);
    };

    return (
        <div className={pageClass()}>
            <h1 className="mt-0 mb-1 text-[24px] font-extrabold text-[color:var(--c-text)]">Contact Us</h1>
            <p className="mt-0 mb-5 text-[14px] text-[color:var(--c-muted)]">Send us a question or report a problem.</p>
            <div className="grid lg:grid-cols-[300px_1fr] gap-4 items-start">
                <aside className={`${CARD} p-6 flex flex-col gap-4 order-2 lg:order-1`}>
                    <WalkingRobot />
                    <h2 className="m-0 text-[16px] text-[color:var(--c-text)]">Helpful to include</h2>
                    <ul className="m-0 pl-5 text-[14px] leading-relaxed text-[color:var(--c-text-2)]">
                        <li>Device EUI or gateway name</li>
                        <li>When the problem started</li>
                        <li>Any error message you saw</li>
                    </ul>
                </aside>
                <form onSubmit={send} className={`${CARD} p-6 flex flex-col gap-4 order-1 lg:order-2`}>
                    <div className="grid md:grid-cols-3 gap-4">
                        <label className={LABEL}>Name<input {...bind('name')} maxLength={120} required placeholder="Your name" /></label>
                        <label className={LABEL}>Email<input {...bind('email')} maxLength={120} type="email" required placeholder="you@company.com" /></label>
                        <label className={LABEL}>Phone / WhatsApp<input {...bind('phone')} maxLength={120} type="tel" placeholder="10-digit mobile (optional)" /></label>
                    </div>
                    <div className="grid md:grid-cols-2 gap-4">
                        <label className={LABEL}>Company<input {...bind('company')} maxLength={120} placeholder="Company (optional)" /></label>
                        <label className={LABEL}>Service needed<select {...bind('service')}>{SERVICES.map(s => <option key={s}>{s}</option>)}</select></label>
                    </div>
                    <div className="flex flex-col gap-1.5 min-w-0">
                        <label className={LABEL}>What’s the problem?<textarea {...bind('message')} className={`${INPUT} block h-48 resize-none overflow-y-auto`} maxLength={MAX_CHARS} required aria-describedby="contact-words" placeholder="e.g. A gateway shows offline although it has power" /></label>
                        <p id="contact-words" className={`m-0 text-right text-[12px] ${over > 0 ? 'text-[color:var(--c-danger)]' : 'text-[color:var(--c-muted)]'}`}>{words} / {MAX_WORDS} words{over > 0 ? `. Remove ${over} to send.` : ''}</p>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-3">
                        {status && <p role="status" className={`m-0 mr-auto text-[14px] ${status.ok ? 'text-[color:var(--c-text)]' : 'text-[color:var(--c-danger)]'}`}>{status.text}</p>}
                        <button type="submit" disabled={busy || over > 0} className="rounded-[999px] border-none bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)] font-bold text-[14px] px-6 py-3 cursor-pointer disabled:opacity-60">{busy ? 'Sending…' : 'Send message'}</button>
                    </div>
                </form>
            </div>
        </div>
    );
}
