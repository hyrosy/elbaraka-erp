'use client';

import { LogOut, MoreHorizontal } from 'lucide-react';
import Link from 'next/link';
import { useState, type ComponentType } from 'react';
import { ThemeToggle } from '@/components/theme/ThemeToggle';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { Locale } from '@/lib/i18n';
import { useLocale } from './LocaleContext';

export type MobileNavItem = { id: string; label: string; href: string; icon: ComponentType<{ size?: number; strokeWidth?: number }>; badge?: number };
export type MobileNavGroup = { title: string | null; items: MobileNavItem[] };

// The pages each role opens all day sit on the bar; the rest are one tap away under "More".
const PREFERRED: Record<string, string[]> = {
  manager: ['overview', 'orders', 'deliveries', 'invoices'],
  purchasing: ['overview', 'inventory', 'purchasing', 'production'],
  delivery: ['overview', 'deliveries', 'map', 'invoices'],
};

export function MobileNav({
  groups,
  current,
  role,
  roleLabel,
  fullName,
  locale,
  onLocale,
  onSignOut,
  signingOut,
}: {
  groups: MobileNavGroup[];
  current: string;
  role: string;
  roleLabel: string;
  fullName?: string;
  locale: Locale;
  onLocale: (locale: Locale) => void;
  onSignOut?: () => void;
  signingOut?: boolean;
}) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const items = groups.flatMap((group) => group.items);
  const preferred = PREFERRED[role] ?? [];
  const primary = [
    ...preferred.map((id) => items.find((item) => item.id === id)).filter((item): item is MobileNavItem => Boolean(item)),
    ...items.filter((item) => !preferred.includes(item.id)),
  ].slice(0, 4);
  const inMore = !primary.some((item) => item.id === current);

  return (
    <>
      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-divider nav-surface pb-[env(safe-area-inset-bottom)] min-[761px]:hidden"
        aria-label={t('navigation')}
      >
        {primary.map((item) => {
          const Icon = item.icon;
          const active = item.id === current;
          return (
            <Link
              key={item.id}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={`relative flex min-h-[60px] flex-col items-center justify-center gap-1 px-1 text-[11px] no-underline transition-colors ${active ? 'font-medium text-foreground' : 'text-subtle'}`}
            >
              {active && <span className="absolute top-0 h-0.5 w-10 bg-primary" aria-hidden="true" />}
              <Icon size={22} strokeWidth={active ? 2 : 1.5} />
              <span className="max-w-full truncate">{item.label}</span>
              {item.badge ? <i className="absolute end-[calc(50%-22px)] top-1.5 min-w-4 rounded-sm bg-primary px-1 text-center text-micro not-italic text-primary-foreground">{item.badge}</i> : null}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          className={`relative flex min-h-[60px] flex-col items-center justify-center gap-1 border-0 bg-transparent px-1 text-[11px] transition-colors ${inMore ? 'font-medium text-foreground' : 'text-subtle'}`}
        >
          {inMore && <span className="absolute top-0 h-0.5 w-10 bg-primary" aria-hidden="true" />}
          <MoreHorizontal size={22} strokeWidth={inMore ? 2 : 1.5} />
          <span>{t('more')}</span>
        </button>
      </nav>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{fullName || roleLabel}</DialogTitle>
            <DialogDescription>{roleLabel}</DialogDescription>
          </DialogHeader>
          <nav className="grid gap-5 px-6 py-3" aria-label={t('navigation')}>
            {groups.map((group) => (
              <div key={group.title ?? 'main'} className="grid gap-0.5">
                {group.title && <p className="m-0 mb-1 text-xs text-subtle">{group.title}</p>}
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = item.id === current;
                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      onClick={() => setOpen(false)}
                      aria-current={active ? 'page' : undefined}
                      className={`-mx-3 flex min-h-12 items-center gap-3.5 rounded-lg px-3 text-base no-underline active:bg-muted ${active ? 'font-medium text-primary' : 'text-foreground'}`}
                    >
                      <Icon size={20} strokeWidth={1.5} />
                      <span className="flex-1">{item.label}</span>
                      {item.badge ? <i className="min-w-4 rounded-sm bg-primary px-1 text-center text-micro not-italic text-primary-foreground">{item.badge}</i> : null}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
          <div className="grid gap-3 border-t border-divider px-6 py-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex gap-1" role="group" aria-label={t('language')}>
                {(['en', 'ar'] as const).map((code) => (
                  <Button key={code} type="button" size="sm" variant={locale === code ? 'secondary' : 'ghost'} aria-pressed={locale === code} onClick={() => onLocale(code)}>
                    {code === 'en' ? 'English' : 'العربية'}
                  </Button>
                ))}
              </div>
              <ThemeToggle className="size-10 border-0" />
            </div>
            {onSignOut && <Button type="button" variant="outline" className="w-full gap-2" disabled={signingOut} onClick={onSignOut}><LogOut size={16} />{t('signOut')}</Button>}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
