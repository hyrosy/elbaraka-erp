import Link from 'next/link';

export function AuthFrame({
  children,
  locale,
  direction,
}: {
  children: React.ReactNode;
  locale: string;
  direction: 'ltr' | 'rtl';
}) {
  return (
    <main className="relative grid min-h-dvh place-items-center px-4 py-20 text-foreground" lang={locale} dir={direction}>
      <header className="absolute inset-x-5 top-0 z-10 mx-auto flex h-14 w-full max-w-6xl items-center justify-between sm:inset-x-10">
        <Link href="/" className="rounded-lg text-[15px] font-semibold tracking-[0.3em] text-foreground no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Elbaraka Epices">
          ELBARAKA
        </Link>
      </header>
      <section className="relative z-10 w-full max-w-md">{children}</section>
    </main>
  );
}
