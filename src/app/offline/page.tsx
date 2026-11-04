export const dynamic = 'force-static';

export default function OfflinePage() {
  return (
    <main className="grid min-h-dvh place-items-center p-5 text-center sm:p-8">
      <section className="grid w-full max-w-md justify-items-center gap-4 rounded-lg bg-card p-6 sm:p-10">
        <h1 className="m-0 text-3xl font-medium tracking-[-0.02em] text-foreground">You are offline</h1>
        <p className="m-0 text-sm leading-6 text-muted-foreground">Elbaraka needs a connection to load live stock, orders and invoices. Reconnect and try again.</p>
        <p className="m-0 text-sm leading-6 text-muted-foreground" lang="ar" dir="rtl">لا يوجد اتصال. يحتاج التطبيق إلى اتصال لعرض المخزون والطلبات والفواتير. أعد الاتصال وحاول مجددًا.</p>
        {/* A full reload is intended here: client navigation cannot recover from offline. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground no-underline transition-colors hover:bg-primary-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Retry · إعادة المحاولة</a>
      </section>
    </main>
  );
}
