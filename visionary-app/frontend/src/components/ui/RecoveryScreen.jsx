/** One destination or retry action, with room for a request reference. */
export default function RecoveryScreen({
  surface, icon: Icon, title, children, action, onRetry,
}) {
  const primary = 'inline-flex min-h-12 items-center justify-center rounded-full bg-[#0066cc] px-6 py-3 font-medium text-white hover:bg-[#005bb7] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0066cc]';

  return (
    <main id="main" tabIndex={-1} data-font-surface={surface}
      className="grid min-h-screen min-h-dvh place-items-center bg-white px-6 py-12 text-center text-[#1d1d1f]">
      <div className="w-full min-w-0 max-w-md [overflow-wrap:anywhere]">
        <Icon size={52} strokeWidth={1.4} className="mx-auto mb-6 text-[#6e6e73]" aria-hidden="true" />
        <h1 className="text-balance text-3xl font-semibold tracking-tight md:text-4xl">{title}</h1>
        <div className="mx-auto mb-8 mt-4 max-w-sm space-y-3 text-pretty leading-relaxed text-[#56565b]">
          {children}
        </div>
        {onRetry ? <button type="button" onClick={onRetry} className={primary}>{action}</button>
          : <a href="/" className={primary}>{action}</a>}
      </div>
    </main>
  );
}
