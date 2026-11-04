'use client';

import Link from 'next/link';
import { ChevronsLeft, ChevronsRight, Download, LogOut, type LucideIcon } from 'lucide-react';
import { ThemeToggle } from '@/components/theme/ThemeToggle';
import { Button } from '@/components/ui/button';
import type { Locale } from '@/lib/i18n';
import { useLocale } from './LocaleContext';

export type SidebarItem = { id: string; label: string; href: string; icon: LucideIcon };
export type SidebarGroup = { title: string | null; items: SidebarItem[] };

// Desktop navigation: a flat, quiet column. Icons stay thin, the current page is a soft grey fill.
export function StaffSidebar({
  groups,
  current,
  roleLabel,
  fullName,
  collapsed,
  onToggle,
  locale,
  onLocale,
  onSignOut,
  signingOut,
  onInstall,
  canInstall,
}: {
  groups: SidebarGroup[];
  current: string;
  roleLabel: string;
  fullName?: string;
  collapsed: boolean;
  onToggle: () => void;
  locale: Locale;
  onLocale: (locale: Locale) => void;
  onSignOut: () => void;
  signingOut: boolean;
  onInstall: () => void;
  canInstall: boolean;
}) {
  const { t } = useLocale();
  return (
    <aside
      id="primary-navigation"
      aria-label={t('navigation')}
      className={`fixed inset-y-0 start-0 z-40 flex flex-col border-e border-divider nav-surface pb-4 pt-5 transition-[width] duration-200 ease-out max-[760px]:hidden ${collapsed ? 'w-[72px] px-3' : 'w-[224px] px-4 min-[1181px]:w-[248px]'}`}
    >
      <div className={`flex min-h-10 items-center ${collapsed ? 'justify-center' : 'justify-between ps-2'}`}>
        {!collapsed && <Link href="/staff" className="text-[15px] font-semibold tracking-[0.3em] text-foreground no-underline" aria-label="Elbaraka">ELBARAKA</Link>}
        <Button type="button" variant="ghost" size="icon" className="size-9 text-subtle" aria-label={t(collapsed ? 'expandSidebar' : 'collapseSidebar')} aria-expanded={!collapsed} aria-controls="primary-navigation" title={t(collapsed ? 'expandSidebar' : 'collapseSidebar')} onClick={onToggle}>
          {collapsed ? <ChevronsRight className="rtl:rotate-180" /> : <ChevronsLeft className="rtl:rotate-180" />}
        </Button>
      </div>

      <nav className="mt-6 grid min-h-0 flex-1 content-start gap-5 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
        {groups.map((group) => (
          <div key={group.title ?? 'main'} className="grid gap-0.5" role="group" aria-label={group.title ?? undefined}>
            {group.title && !collapsed && <p className="m-0 mb-1 px-3 text-xs text-subtle">{group.title}</p>}
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = item.id === current;
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  title={item.label}
                  aria-label={collapsed ? item.label : undefined}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm no-underline transition-colors hover:bg-muted ${active ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground'} ${collapsed ? 'justify-center px-0' : ''}`}
                >
                  <Icon size={18} strokeWidth={active ? 2 : 1.5} className="shrink-0" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className={`grid gap-2 border-t border-divider pt-4 ${collapsed ? 'justify-items-center' : ''}`}>
        {!collapsed && (
          <div className="grid gap-0.5 px-3 pb-1">
            <strong className="truncate text-sm font-medium text-foreground">{fullName || roleLabel}</strong>
            <small className="text-xs text-subtle">{roleLabel}</small>
          </div>
        )}
        <div className={`flex items-center gap-1 ${collapsed ? 'flex-col' : 'px-1'}`}>
          <Button type="button" variant="ghost" size="sm" className="min-w-9 px-2 text-xs" aria-label={t('language')} onClick={() => onLocale(locale === 'en' ? 'ar' : 'en')}>{locale === 'en' ? 'ع' : 'EN'}</Button>
          <ThemeToggle className="size-9 border-0" />
          {canInstall && <Button type="button" variant="ghost" size="icon" className="size-9" onClick={onInstall} title={t('downloadApp')} aria-label={t('downloadApp')}><Download /></Button>}
          <Button type="button" variant="ghost" size="icon" className="size-9" disabled={signingOut} onClick={onSignOut} title={t('signOut')} aria-label={t('signOut')}><LogOut /></Button>
        </div>
      </div>
    </aside>
  );
}
