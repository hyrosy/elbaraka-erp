'use client';

import { promptInstall, requestInstallUi, useInstallApp } from '@/components/pwa/install';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';

import { useEffect, useState } from 'react';
import {
  BarChart3,
  Boxes,
  ClipboardList,
  FlaskConical,
  LayoutDashboard,
  MapPinned,
  PackageCheck,
  Plus,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
  TrendingUp,
  Truck,
} from 'lucide-react';
import { MobileNav } from './MobileNav';
import { StaffSidebar, type SidebarGroup } from './StaffSidebar';
import { getSupabaseBrowserClient } from '@/lib/supabase/browser';
import { LocaleProvider } from './LocaleContext';
import {
  WorkspacePage,
  WorkspaceRole,
  INITIAL_ROLE_ACCESS,
  CATALOG_SUBPAGES,
  parseWorkspacePath,
  workspacePath,
} from '@/lib/workspace';
import { Locale, PAGE_LABEL_KEYS, ROLE_LABEL_KEYS, TranslationKey, translate } from '@/lib/i18n';

// Each page is loaded only when it is opened (and only in the browser). Compiling every page into one
// bundle made the first visit after sign-in slow and memory-hungry, enough to crash a small dev machine.
function PageLoading() {
  return <p className="text-sm text-subtle" role="status" aria-busy="true">…</p>;
}

const DeliveryMapPage = dynamic(() => import('./DeliveryMapPage').then((module) => module.DeliveryMapPage), { ssr: false, loading: PageLoading });
const DepartmentWorkspace = dynamic(() => import('./DepartmentWorkspace').then((module) => module.DepartmentWorkspace), { ssr: false, loading: PageLoading });
const LiveDeliveriesPage = dynamic(() => import('./LiveDeliveriesPage').then((module) => module.LiveDeliveriesPage), { ssr: false, loading: PageLoading });
const LiveInvoicesPage = dynamic(() => import('./LiveInvoicesPage').then((module) => module.LiveInvoicesPage), { ssr: false, loading: PageLoading });
const LiveReturnsPage = dynamic(() => import('./LiveReturnsPage').then((module) => module.LiveReturnsPage), { ssr: false, loading: PageLoading });
const MarketplacePage = dynamic(() => import('./MarketplacePage').then((module) => module.MarketplacePage), { ssr: false, loading: PageLoading });
const LiveProductionPage = dynamic(() => import('./LiveProductionPage').then((module) => module.LiveProductionPage), { ssr: false, loading: PageLoading });
const LiveRecipesPage = dynamic(() => import('./LiveRecipesPage').then((module) => module.LiveRecipesPage), { ssr: false, loading: PageLoading });
const LiveOverviewPage = dynamic(() => import('./LiveOverviewPage').then((module) => module.LiveOverviewPage), { ssr: false, loading: PageLoading });
const LiveCatalogPage = dynamic(() => import('./LiveCatalogPage').then((module) => module.LiveCatalogPage), { ssr: false, loading: PageLoading });
const ProductDetailPage = dynamic(() => import('./catalog/ProductDetailPage').then((module) => module.ProductDetailPage), { ssr: false, loading: PageLoading });
const ClientProfilePage = dynamic(() => import('./ClientProfilePage').then((module) => module.ClientProfilePage), { ssr: false, loading: PageLoading });
const LiveAccessPage = dynamic(() => import('./LiveAccessPage').then((module) => module.LiveAccessPage), { ssr: false, loading: PageLoading });
const LiveOrdersPage = dynamic(() => import('./LiveOrdersPage').then((module) => module.LiveOrdersPage), { ssr: false, loading: PageLoading });

const navigation: { id: WorkspacePage; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', icon: LayoutDashboard },
  { id: 'catalog', icon: Boxes },
  { id: 'inventory', icon: PackageCheck },
  { id: 'recipes', icon: FlaskConical },
  { id: 'purchasing', icon: ClipboardList },
  { id: 'marketplace', icon: TrendingUp },
  { id: 'production', icon: BarChart3 },
  { id: 'clients', icon: Boxes },
  { id: 'orders', icon: ClipboardList },
  { id: 'deliveries', icon: Truck },
  { id: 'map', icon: MapPinned },
  { id: 'invoices', icon: ReceiptText },
  { id: 'returns', icon: RotateCcw },
  { id: 'access', icon: ShieldCheck },
];

const navigationGroups: { title: TranslationKey | null; pages: WorkspacePage[] }[] = [
  { title: null, pages: ['overview'] },
  { title: 'navGroupSetup', pages: ['catalog', 'inventory', 'recipes'] },
  { title: 'navGroupSupply', pages: ['purchasing', 'marketplace', 'production'] },
  { title: 'navGroupSales', pages: ['clients', 'orders', 'deliveries', 'map'] },
  { title: 'navGroupFinance', pages: ['invoices', 'returns', 'access'] },
];

const CATALOG_SUBPAGE_KEYS = { products: 'catProducts', categories: 'catCategories', stock: 'catStock' } as const satisfies Record<(typeof CATALOG_SUBPAGES)[number], TranslationKey>;

const CATALOG_SUBPAGE_SUBTITLE_KEYS = { products: 'catProductsSubtitle', categories: 'catCategoriesSubtitle', stock: 'catStockSubtitle' } as const satisfies Record<(typeof CATALOG_SUBPAGES)[number], TranslationKey>;

const pageSubtitleKeys: Record<WorkspacePage, TranslationKey> = {
  overview: 'overviewSubtitle', catalog: 'catalogSubtitle', inventory: 'inventorySubtitle',
  recipes: 'recipesSubtitle', purchasing: 'purchasingSubtitle', marketplace: 'marketplaceSubtitle', production: 'productionSubtitle',
  clients: 'clientsSubtitle', orders: 'ordersSubtitle', deliveries: 'deliveriesSubtitle', map: 'mapSubtitle',
  invoices: 'invoicesSubtitle', returns: 'returnsSubtitle', access: 'accessSubtitle',
};

export function AdminWorkspace({
  authenticatedRole,
  fullName,
}: {
  authenticatedRole: WorkspaceRole;
  fullName?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const route = parseWorkspacePath(pathname) ?? { page: 'overview' as WorkspacePage, subpage: null, detailId: null };
  const page = route.page;
  const subpage = route.subpage;
  const detailId = route.detailId;
  const [locale, setLocale] = useState<Locale>('en');
  const role = authenticatedRole;
  const roleAccess = INITIAL_ROLE_ACCESS;
  const [loaded, setLoaded] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const { event: installEvent, installed: appInstalled } = useInstallApp();
  const [notice, setNotice] = useState('');

  useEffect(() => {
    try {
      const savedLocale = window.localStorage.getItem('elbaraka-locale-v1');
      if (savedLocale === 'en' || savedLocale === 'ar') setLocale(savedLocale);
      setSidebarCollapsed(window.localStorage.getItem('elbaraka-sidebar-collapsed-v1') === 'true');
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
    if (loaded) window.localStorage.setItem('elbaraka-locale-v1', locale);
  }, [locale, loaded]);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem('elbaraka-sidebar-collapsed-v1', String(sidebarCollapsed));
    } catch {
      // The sidebar still collapses for this session when storage is blocked.
    }
  }, [sidebarCollapsed, loaded]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(''), 3800);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const navigate = (nextPage: WorkspacePage, nextSubpage?: string) => {
    router.push(workspacePath(nextPage, nextSubpage));
  };

  const t = (key: TranslationKey) => translate(locale, key);
  const pageTitle = page === 'overview' ? t('overviewTitle') : t(PAGE_LABEL_KEYS[page] as TranslationKey);
  const catalogSubpage = page === 'catalog' ? ((CATALOG_SUBPAGES as readonly string[]).includes(subpage ?? '') ? subpage as (typeof CATALOG_SUBPAGES)[number] : 'products') : null;
  async function signOut() {
    setSigningOut(true);
    try {
      const { error } = await getSupabaseBrowserClient().auth.signOut();
      if (error) throw error;
      window.location.assign('/login');
    } catch {
      setSigningOut(false);
      setNotice(t('signOutFailed'));
    }
  }

  const pageHeading = detailId ? t(page === 'clients' ? 'acctProfile' : 'prodDetails') : page === 'catalog' && catalogSubpage ? t(CATALOG_SUBPAGE_KEYS[catalogSubpage]) : pageTitle;
  const pageSubtitle = detailId ? t(page === 'clients' ? 'acctProfileSubtitle' : 'prodDetailsSubtitle') : page === 'catalog' && catalogSubpage ? t(CATALOG_SUBPAGE_SUBTITLE_KEYS[catalogSubpage]) : t(pageSubtitleKeys[page]);
  const visibleNavigation = navigation.filter((item) => roleAccess[role].includes(item.id));

  const groups: SidebarGroup[] = navigationGroups
    .map((group) => ({
      title: group.title ? t(group.title) : null,
      items: visibleNavigation
        .filter((item) => group.pages.includes(item.id))
        .map((item) => ({ id: item.id, label: t(PAGE_LABEL_KEYS[item.id] as TranslationKey), href: workspacePath(item.id), icon: item.icon })),
    }))
    .filter((group) => group.items.length > 0);
  const backHref = detailId ? (page === 'catalog' && catalogSubpage ? workspacePath('catalog', catalogSubpage) : workspacePath(page)) : subpage ? workspacePath(page) : null;
  const backLabel = detailId ? (page === 'catalog' && catalogSubpage ? t(CATALOG_SUBPAGE_KEYS[catalogSubpage]) : pageTitle) : pageTitle;
  const roleLabel = t(ROLE_LABEL_KEYS[role] as TranslationKey);

  return (
    <LocaleProvider locale={locale}>
    <div className="workspace-app min-h-dvh" lang={locale} dir={locale === 'ar' ? 'rtl' : 'ltr'}>
      <StaffSidebar
        groups={groups}
        current={page}
        roleLabel={roleLabel}
        fullName={fullName}
        collapsed={sidebarCollapsed}
        onToggle={() => setSidebarCollapsed((value) => !value)}
        locale={locale}
        onLocale={setLocale}
        onSignOut={() => void signOut()}
        signingOut={signingOut}
        onInstall={() => (installEvent ? void promptInstall() : requestInstallUi())}
        canInstall={!appInstalled}
      />

      <MobileNav
        groups={groups}
        current={page}
        role={role}
        roleLabel={roleLabel}
        fullName={fullName}
        locale={locale}
        onLocale={setLocale}
        onSignOut={() => void signOut()}
        signingOut={signingOut}
      />

      <main className={`workspace-main min-h-dvh transition-[margin] duration-200 max-[760px]:ms-0 ${sidebarCollapsed ? 'ms-[72px]' : 'ms-[248px] max-[1180px]:ms-[224px]'}`}>
        <header className="workspace-topbar sticky top-0 z-20 flex h-14 items-center justify-between px-5 min-[761px]:hidden">
          <Link href="/staff" className="text-[15px] font-semibold tracking-[0.3em] text-foreground no-underline" aria-label="Elbaraka">ELBARAKA</Link>
          <Button type="button" variant="ghost" size="sm" className="min-w-10 px-2" aria-label={t('language')} onClick={() => setLocale(locale === 'en' ? 'ar' : 'en')}>{locale === 'en' ? 'ع' : 'EN'}</Button>
        </header>

        {page === 'map' && (
          <div className={`fixed bottom-0 end-0 top-0 z-10 transition-[inset] duration-200 ${sidebarCollapsed ? 'start-[72px]' : 'start-[248px] max-[1180px]:start-[224px]'} max-[760px]:bottom-[calc(60px+env(safe-area-inset-bottom))] max-[760px]:start-0 max-[760px]:top-14`}>
            <DeliveryMapPage />
          </div>
        )}

        <div hidden={page === 'map'} className="workspace-content mx-auto w-full max-w-[1440px] px-5 pb-[calc(88px+env(safe-area-inset-bottom))] pt-4 min-[761px]:px-10 min-[761px]:pb-20 min-[761px]:pt-14">
          <div className="mb-6 flex items-end justify-between gap-6 min-[761px]:mb-12">
            <div>
              {backHref && <Link href={backHref} className="mb-4 inline-flex items-center gap-1.5 text-sm text-subtle no-underline hover:text-foreground">← {backLabel}</Link>}
              <h1 className="workspace-page-title m-0 text-foreground">{pageHeading}</h1>
              <p className="mt-2 max-w-[560px] text-sm leading-relaxed text-subtle min-[761px]:mt-3 min-[761px]:text-[15px]">{pageSubtitle}</p>
            </div>
            {page === 'overview' && role === 'manager' && <Button variant="primary" className="max-[520px]:hidden" onClick={() => navigate('catalog')}><Plus size={16} />{t('addItem')}</Button>}
          </div>

          {page === 'catalog' && !detailId && (
            <nav className="-mt-2 mb-6 flex gap-6 overflow-x-auto border-b border-divider [scrollbar-width:none] min-[761px]:-mt-4 min-[761px]:mb-8 min-[761px]:gap-7" aria-label={pageTitle}>
              {CATALOG_SUBPAGES.map((entry) => {
                const active = (subpage ?? 'products') === entry;
                return (
                  <Link
                    key={entry}
                    href={workspacePath('catalog', entry === 'products' ? undefined : entry)}
                    aria-current={active ? 'page' : undefined}
                    className={`-mb-px shrink-0 whitespace-nowrap border-b-2 pb-3 text-sm font-medium no-underline transition-colors ${active ? 'border-foreground text-foreground' : 'border-transparent text-subtle hover:text-foreground'}`}
                  >
                    {t(CATALOG_SUBPAGE_KEYS[entry])}
                  </Link>
                );
              })}
            </nav>
          )}

          {page === 'overview' && <LiveOverviewPage role={role} onNavigate={navigate} />}
          {page === 'clients' && role === 'manager' && detailId && <ClientProfilePage clientId={detailId} />}
          {page === 'catalog' && (detailId ? <ProductDetailPage productId={detailId} /> : <LiveCatalogPage canManage={role === 'manager'} subpage={subpage} />)}
          {page === 'access' && <LiveAccessPage />}
          {page === 'recipes' && <LiveRecipesPage />}
          {page === 'orders' && <LiveOrdersPage />}
          {page === 'deliveries' && <LiveDeliveriesPage />}
          {page === 'invoices' && <LiveInvoicesPage />}
          {page === 'returns' && <LiveReturnsPage />}
          {page === 'production' && <LiveProductionPage />}
          {page === 'marketplace' && <MarketplacePage isManager={role === 'manager'} />}
          {(page === 'inventory' || page === 'purchasing' || (page === 'clients' && !detailId)) && <DepartmentWorkspace page={page} role={role} />}
        </div>
      </main>

      {notice && <div className="fixed bottom-[calc(76px+env(safe-area-inset-bottom))] end-4 z-[150] min-[761px]:bottom-6 min-[761px]:end-6 max-w-[min(390px,calc(100vw-48px))] rounded-lg bg-hero px-4 py-3 text-sm leading-snug text-hero-foreground shadow-popover" role="status">{notice}</div>}
    </div>
    </LocaleProvider>
  );
}

