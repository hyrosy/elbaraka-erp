export type ItemType = 'raw_material' | 'blend' | 'packaging' | 'label' | 'finished_good';
export type StockUnit = 'g' | 'each';
export type WorkspaceRole = 'manager' | 'purchasing' | 'delivery';
export type WorkspacePage =
  | 'overview'
  | 'catalog'
  | 'inventory'
  | 'recipes'
  | 'purchasing'
  | 'marketplace'
  | 'production'
  | 'clients'
  | 'orders'
  | 'deliveries'
  | 'map'
  | 'invoices'
  | 'returns'
  | 'access';

export type RoleAccess = Record<WorkspaceRole, WorkspacePage[]>;

export const CATALOG_SUBPAGES = ['products', 'categories', 'stock'] as const;
export type CatalogSubpage = (typeof CATALOG_SUBPAGES)[number];

export function workspacePath(page: WorkspacePage, subpage?: string) {
  if (page === 'overview') return '/staff';
  return subpage ? `/staff/${page}/${subpage}` : `/staff/${page}`;
}

const PRODUCT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function productPath(productId: string) {
  return `/staff/catalog/products/${productId}`;
}

export function clientPath(clientId: string) {
  return `/staff/clients/${clientId}`;
}

export function parseWorkspacePath(pathname: string): { page: WorkspacePage; subpage: string | null; detailId: string | null } | null {
  const [root, pageSegment, subSegment, detailSegment, ...rest] = pathname.split('/').filter(Boolean);
  if (root !== 'staff' || rest.length > 0) return null;
  if (!pageSegment) return subSegment ? null : { page: 'overview', subpage: null, detailId: null };
  const page = WORKSPACE_PAGES.find((candidate) => candidate === pageSegment);
  if (!page || page === 'overview') return null;
  if (page === 'clients' && subSegment && PRODUCT_ID_PATTERN.test(subSegment) && !detailSegment) {
    return { page, subpage: null, detailId: subSegment };
  }
  if (subSegment && !(page === 'catalog' && (CATALOG_SUBPAGES as readonly string[]).includes(subSegment))) return null;
  if (detailSegment && !(subSegment === 'products' && PRODUCT_ID_PATTERN.test(detailSegment))) return null;
  return { page, subpage: subSegment ?? null, detailId: detailSegment ?? null };
}

export const WORKSPACE_PAGES: WorkspacePage[] = [
  'overview', 'catalog', 'inventory', 'recipes', 'purchasing', 'marketplace', 'production',
  'clients', 'orders', 'deliveries', 'map', 'invoices', 'returns', 'access',
];

export const INITIAL_ROLE_ACCESS: RoleAccess = {
  manager: ['overview', 'catalog', 'inventory', 'recipes', 'purchasing', 'marketplace', 'production', 'clients', 'orders', 'deliveries', 'map', 'invoices', 'returns', 'access'],
  purchasing: ['overview', 'catalog', 'inventory', 'recipes', 'purchasing', 'marketplace', 'production', 'clients'],
  delivery: ['overview', 'inventory', 'orders', 'deliveries', 'map', 'invoices', 'returns'],
};

export const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  raw_material: 'Raw material',
  blend: 'Bulk blend / mix',
  packaging: 'Packaging',
  label: 'Label',
  finished_good: 'Packaged finished product',
};

export function formatStock(quantity: number, unit: StockUnit, locale = 'en-MA'): string {
  const displayQuantity = unit === 'g' && quantity >= 1000 ? quantity / 1000 : quantity;
  const displayUnit = unit === 'g' && quantity >= 1000 ? 'kg' : unit === 'each' ? 'ea' : 'g';
  const formatted = new Intl.NumberFormat(locale, { maximumFractionDigits: unit === 'g' && quantity >= 1000 ? 1 : 0 }).format(displayQuantity);
  return `${formatted} ${displayUnit}`;
}

export function formatMad(amount: number, locale: 'en' | 'ar' = 'en'): string {
  return new Intl.NumberFormat(locale === 'ar' ? 'ar-MA' : 'en-MA', {
    style: 'currency',
    currency: 'MAD',
    maximumFractionDigits: 2,
  }).format(amount);
}
