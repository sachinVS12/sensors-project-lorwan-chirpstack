// Settings > Apps & Downloads. Put the installer links in frontend/.env (VITE_APK_URL, VITE_WINDOWS_URL) and rebuild.
const APPS = [
    {
        title: 'Android Mobile Application (APK)', button: 'Download APK', url: import.meta.env.VITE_APK_URL, color: 'text-[#10b981]',
        text: 'Install the Sarayu IIOT APK on your Android phone or tablet to monitor live telemetry sensors on the go.',
        icon: <><path d="M6 10a6 6 0 0 1 12 0v7H6z" /><path d="m8 3 1.5 2.5M16 3l-1.5 2.5M3 11v5M21 11v5M9 17v4M15 17v4" /></>,
    },
    {
        title: 'Windows Desktop Application', button: 'Download for Windows', url: import.meta.env.VITE_WINDOWS_URL, color: 'text-[#3b82f6]',
        text: 'Install the Sarayu IIOT Windows application for continuous desktop telemetry monitoring.',
        icon: <><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>,
    },
];

const Svg = ({ children, size = 26 }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const BUTTON = 'mt-auto flex items-center justify-center gap-2 rounded-[4px] py-3.5 px-4 text-[14px] font-bold uppercase tracking-[0.03em] no-underline text-center';

export default function AppsDownloadsTab() {
    return (
        <>
            <h3 className="m-0 flex items-center gap-3 text-[18px] text-[color:var(--c-text)]">
                <span className="shrink-0 text-[#10b981]"><Svg size={22}><rect x="7" y="2" width="10" height="20" rx="2" /><path d="M12 18h.01" /></Svg></span>
                Sarayu IIOT Mobile &amp; Desktop Applications
            </h3>
            <p className="mt-1 mb-0 pb-5 border-b border-b-[color:var(--c-border)] text-[14px] text-[color:var(--c-muted)]">Download applications for Android devices and Windows computers.</p>
            <div className="grid md:grid-cols-2 gap-6 mt-6">
                {APPS.map((app) => (
                    <section key={app.title} className="flex flex-col rounded-[14px] border border-[color:var(--c-border)] bg-[color:var(--c-surface-2)] p-6 max-[480px]:p-4">
                        <span className={`w-16 h-16 rounded-[14px] flex items-center justify-center bg-[color:var(--c-surface)] border border-[color:var(--c-border)] ${app.color}`}><Svg>{app.icon}</Svg></span>
                        <h4 className="mt-5 mb-2 text-[17px] font-extrabold text-[color:var(--c-text)]">{app.title}</h4>
                        <p className="mt-0 mb-6 text-[14px] leading-relaxed text-[color:var(--c-muted)]">{app.text}</p>
                        {app.url ? (
                            <a href={app.url} download rel="noopener" className={`${BUTTON} bg-[color:var(--c-accent)] text-[color:var(--c-on-accent)]`}>
                                <Svg size={18}><path d="M12 4v11m-4-4 4 4 4-4M5 20h14" /></Svg>{app.button}
                            </a>
                        ) : (
                            <button type="button" disabled className={`${BUTTON} border-none bg-[color:var(--c-border)] text-[color:var(--c-muted)] cursor-not-allowed`}>Not available yet</button>
                        )}
                    </section>
                ))}
            </div>
        </>
    );
}
