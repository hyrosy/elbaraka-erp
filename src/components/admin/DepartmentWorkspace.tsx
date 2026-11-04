'use client';

import { Input } from '@/components/ui/input';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

import { FormEvent, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Check, CircleAlert, ClipboardList, PackageCheck, Pencil, Plus, Search, UserRoundCheck, UserRoundX } from 'lucide-react';
import { useLocale } from './LocaleContext';
import {
  WorkspacePage,
  WorkspaceRole,
  formatStock,
} from '@/lib/workspace';
import { TranslationKey } from '@/lib/i18n';
import { LiveInventoryControls } from './LiveInventoryControls';
import { LivePurchasingOperations } from './LivePurchasingOperations';
import { SupplierPayablesPanel } from './SupplierPayablesPanel';
import { StockNeedsPanel } from './StockNeedsPanel';
import { ClientAccountManager } from './ClientAccountManager';
import { ClientsViews } from './ClientsViews';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

function dateLabel(iso: string, locale: 'en' | 'ar') {
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-MA' : 'en-MA', { dateStyle: 'medium' }).format(new Date(iso));
}

type LiveInventoryBalance = {
  item_id: string;
  sku: string;
  name: string;
  item_type: 'raw_material' | 'packaging' | 'label' | 'blend' | 'finished_good';
  base_unit: 'g' | 'each';
  reorder_point: number | string;
  is_active: boolean;
  location_id: string | null;
  location_name: string | null;
  location_type: string | null;
  on_hand: number | string;
  reserved: number | string;
  quarantined: number | string;
  available: number | string;
};

type LiveInventoryMovement = {
  id: string;
  item_id: string;
  location_id: string;
  movement_type: string;
  quantity_delta: number | string;
  reference_type: string;
  reference_id: string;
  recorded_at: string;
};

type InventoryTypeFilter = 'all' | 'raw_material' | 'blend' | 'packaging' | 'label' | 'finished_good';
type InventoryHealthFilter = 'all' | 'low' | 'zero' | 'above';

type InventoryItemSummary = {
  item: LiveInventoryBalance;
  onHand: number;
  reserved: number;
  quarantined: number;
  available: number;
  locations: LiveInventoryBalance[];
};

function LiveInventoryDepartment({ role }: { role: WorkspaceRole }) {
  const { t, locale } = useLocale();
  const [balances, setBalances] = useState<LiveInventoryBalance[]>([]);
  const [movements, setMovements] = useState<LiveInventoryMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [typeFilter, setTypeFilter] = useState<InventoryTypeFilter>('all');
  const [locationFilter, setLocationFilter] = useState('all');
  const [healthFilter, setHealthFilter] = useState<InventoryHealthFilter>('all');
  const [includeInactive, setIncludeInactive] = useState(false);

  const loadInventory = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/operations/inventory', { cache: 'no-store' });
      const result = await response.json() as {
        balances?: LiveInventoryBalance[];
        movements?: LiveInventoryMovement[];
        error?: string;
      };
      if (!response.ok || !result.balances || !result.movements) {
        throw new Error(result.error || 'Could not load live inventory balances.');
      }
      setBalances(result.balances);
      setMovements(result.movements);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load live inventory balances.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadInventory();
  }, []);

  const inventoryItems = useMemo(() => {
    const items = new Map<string, InventoryItemSummary>();
    for (const balance of balances) {
      let current = items.get(balance.item_id);
      if (!current) {
        current = { item: balance, available: 0, onHand: 0, reserved: 0, quarantined: 0, locations: [] };
        items.set(balance.item_id, current);
      }
      current.available += Number(balance.available);
      current.onHand += Number(balance.on_hand);
      current.reserved += Number(balance.reserved);
      current.quarantined += Number(balance.quarantined);
      current.locations.push(balance);
    }
    return [...items.values()];
  }, [balances]);
  const itemById = useMemo(() => new Map(inventoryItems.map(({ item }) => [item.item_id, item])), [inventoryItems]);
  const activeItems = useMemo(() => new Set(inventoryItems.filter(({ item }) => item.is_active).map(({ item }) => item.item_id)), [inventoryItems]);
  const locations = useMemo(() => {
    const found = new Map<string, string>();
    for (const balance of balances) {
      if (balance.location_id && balance.location_name) found.set(balance.location_id, balance.location_name);
    }
    return [...found.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [balances]);
  const locationNameById = useMemo(() => new Map(locations), [locations]);
  const activeInventoryItems = inventoryItems.filter(({ item }) => item.is_active);
  const lowStockCount = activeInventoryItems.filter(({ item, available }) => available > 0 && Number(item.reorder_point) > 0 && available <= Number(item.reorder_point)).length;
  const outOfStockCount = activeInventoryItems.filter(({ available }) => available <= 0).length;
  const typeCounts = useMemo(() => {
    const counts: Record<InventoryTypeFilter, number> = { all: 0, raw_material: 0, blend: 0, packaging: 0, label: 0, finished_good: 0 };
    for (const { item } of inventoryItems) {
      if (!includeInactive && !item.is_active) continue;
      counts.all += 1;
      counts[item.item_type] += 1;
    }
    return counts;
  }, [includeInactive, inventoryItems]);
  const visibleItems = useMemo(() => {
    const needle = deferredQuery.trim().toLocaleLowerCase(locale === 'ar' ? 'ar-MA' : 'en-MA');
    return inventoryItems.filter(({ item, available, locations: itemLocations }) => {
      if (!includeInactive && !item.is_active) return false;
      if (typeFilter !== 'all' && item.item_type !== typeFilter) return false;
      if (locationFilter === 'unassigned' && !itemLocations.some((balance) => balance.location_id === null)) return false;
      if (locationFilter !== 'all' && locationFilter !== 'unassigned' && !itemLocations.some((balance) => balance.location_id === locationFilter)) return false;
      if (needle && !item.sku.toLocaleLowerCase().includes(needle) && !item.name.toLocaleLowerCase().includes(needle)) return false;
      const reorderPoint = Number(item.reorder_point);
      if (healthFilter === 'zero' && available > 0) return false;
      if (healthFilter === 'low' && (available <= 0 || reorderPoint <= 0 || available > reorderPoint)) return false;
      if (healthFilter === 'above' && (reorderPoint <= 0 || available <= reorderPoint)) return false;
      return true;
    });
  }, [deferredQuery, healthFilter, includeInactive, inventoryItems, locale, locationFilter, typeFilter]);
  const groupedItems = (['raw_material', 'blend', 'packaging', 'label', 'finished_good'] as const)
    .map((itemType) => ({
      itemType,
      items: visibleItems.filter(({ item }) => item.item_type === itemType),
    }))
    .filter(({ items: groupItems }) => groupItems.length > 0);

  return <div className="grid gap-[14px]">
    <section className="grid gap-4 rounded-lg border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="m-0 text-lg font-bold tracking-tight text-foreground">{t('navInventory')}</h2>
          <p className="m-0 mt-1 text-xs text-muted-foreground">{t('inventorySubtitle')}</p>
        </div>
        {(role === 'manager' || role === 'purchasing') && <LiveInventoryControls onChanged={() => void loadInventory()} />}
      </div>
      <div className="grid grid-cols-3 gap-2 sm:max-w-2xl">
        <div className="rounded-md bg-surface px-3 py-2"><strong className="block text-lg leading-tight text-foreground">{loading ? '—' : activeItems.size}</strong><span className="text-caption text-subtle">{t('activeInventoryItems')}</span></div>
        <button type="button" aria-pressed={healthFilter === 'low'} onClick={() => setHealthFilter(healthFilter === 'low' ? 'all' : 'low')} className={`rounded-md px-3 py-2 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron/50 ${healthFilter === 'low' ? 'bg-accent' : 'bg-surface hover:bg-muted'}`}><strong className="block text-lg leading-tight text-accent-foreground">{loading ? '—' : lowStockCount}</strong><span className="text-caption text-muted-foreground">{t('inventoryLowItems')}</span></button>
        <button type="button" aria-pressed={healthFilter === 'zero'} onClick={() => setHealthFilter(healthFilter === 'zero' ? 'all' : 'zero')} className={`rounded-md px-3 py-2 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron/50 ${healthFilter === 'zero' ? 'bg-destructive-soft' : 'bg-surface hover:bg-muted'}`}><strong className="block text-lg leading-tight text-destructive">{loading ? '—' : outOfStockCount}</strong><span className="text-caption text-muted-foreground">{t('inventoryOutOfStock')}</span></button>
      </div>
      <div className="grid gap-3 border-b border-border pb-4">
        <div className="flex max-w-full gap-1 overflow-x-auto pb-1" role="group" aria-label={t('inventoryTypeFilter')}>
          {(['all', 'raw_material', 'blend', 'packaging', 'label', 'finished_good'] as InventoryTypeFilter[]).map((itemType) => {
            const label = itemType === 'all' ? t('allItems') : t(itemType === 'raw_material' ? 'rawMaterials' : itemType === 'finished_good' ? 'finishedGoods' : itemType === 'packaging' ? 'packaging' : itemType === 'label' ? 'labels' : 'blends');
            const active = typeFilter === itemType;
            return <button key={itemType} type="button" aria-pressed={active} onClick={() => setTypeFilter(itemType)} className={`inline-flex min-h-9 shrink-0 items-center gap-2 rounded-md px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron/50 ${active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-background hover:text-foreground'}`}><span>{label}</span><span className={`rounded px-1.5 py-0.5 text-micro ${active ? 'bg-white/15' : 'bg-muted'}`}>{typeCounts[itemType]}</span></button>;
          })}
        </div>
        <div className="grid gap-2 sm:grid-cols-[minmax(220px,1fr)_minmax(180px,.55fr)_auto]">
          <Label className="flex min-h-10 items-center gap-2 rounded-md border border-input bg-background px-3 text-muted-foreground"><Search size={16} aria-hidden="true" /><Input className="h-auto border-0 bg-transparent p-0 text-xs focus-visible:ring-0" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('inventorySearchPlaceholder')} aria-label={t('inventorySearchPlaceholder')} /></Label>
          <Select value={locationFilter} onValueChange={setLocationFilter}><SelectTrigger aria-label={t('inventoryLocationFilter')}><SelectValue placeholder={t('inventoryLocationFilter')} /></SelectTrigger><SelectContent><SelectItem value="all">{t('allLocations')}</SelectItem><SelectItem value="unassigned">{t('inventoryUnassignedLocation')}</SelectItem>{locations.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}</SelectContent></Select>
          <Label className="flex min-h-10 items-center gap-2 px-1 text-xs text-muted-foreground"><Checkbox checked={includeInactive} onCheckedChange={(checked) => setIncludeInactive(checked === true)} /><span>{t('inventoryInactiveToggle')}</span></Label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-subtle">
          <span>{t('inventoryGlobalReorderHint')}</span>
          <span>{visibleItems.length} {t('inventoryShowingItems')}</span>
        </div>
      </div>
      {error && <div className="m-0 flex items-start gap-[7px] rounded-lg border border-accent-border bg-destructive-soft px-[10px] py-[9px] text-micro leading-[1.5] text-accent-foreground [&_svg]:mt-px [&_svg]:shrink-0" role="alert"><CircleAlert size={15} />{error}<Button variant="outline" onClick={() => void loadInventory()} disabled={loading}>{t('retry')}</Button></div>}
      {loading
        ? <p className="my-5 grid min-h-[110px] place-items-center text-center text-sm text-subtle" role="status">{t('loadingInventory')}</p>
        : error && balances.length === 0
          ? null
        : balances.length === 0
          ? <p className="my-5 grid min-h-[110px] place-items-center text-center text-sm text-subtle">{t('noInventoryItems')}</p>
          : visibleItems.length === 0
            ? <p className="my-5 grid min-h-[110px] place-items-center text-center text-sm text-subtle">{t('inventoryNoMatches')}</p>
            : <div className="grid gap-5">
              {groupedItems.map(({ itemType, items }) => (
                <section key={itemType} aria-label={t(itemType === 'raw_material' ? 'rawMaterials' : itemType === 'blend' ? 'blends' : itemType === 'packaging' ? 'packaging' : itemType === 'label' ? 'labels' : 'finishedGoods')}>
                  <h3 className="mb-2 flex items-center gap-2 text-xs font-bold text-muted-foreground">
                    <span>{t(itemType === 'raw_material' ? 'rawMaterials' : itemType === 'blend' ? 'blends' : itemType === 'packaging' ? 'packaging' : itemType === 'label' ? 'labels' : 'finishedGoods')}</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 text-micro">{items.length}</span>
                  </h3>
                  <div className="w-full overflow-x-auto rounded-md border border-border">
                    <Table className="w-full min-w-[760px] border-collapse text-start text-xs [&_th]:h-9 [&_th]:bg-surface [&_th]:px-3 [&_th]:text-start [&_th]:font-semibold [&_th]:text-subtle [&_th]:whitespace-nowrap [&_td]:border-t [&_td]:border-divider [&_td]:px-3 [&_td]:py-2.5 [&_td]:text-muted-foreground [&_td>strong]:block [&_td>strong]:font-semibold [&_td>strong]:text-foreground [&_td>small]:mt-1 [&_td>small]:block [&_td>small]:text-caption [&_td>small]:text-subtle [&_tr:hover]:bg-surface/70">
                      <TableHeader><TableRow><TableHead>{t('item')}</TableHead><TableHead>{t('location')}</TableHead><TableHead>{t('available')}</TableHead><TableHead>{t('onHand')}</TableHead><TableHead>{t('reserved')}</TableHead><TableHead>{t('reorderAt')}</TableHead><TableHead>{t('status')}</TableHead></TableRow></TableHeader>
                      <TableBody>{items.map(({ item, onHand, reserved, quarantined, available, locations: itemLocations }) => {
                        const reorderPoint = Number(item.reorder_point);
                        const isOut = available <= 0;
                        const isLow = !isOut && reorderPoint > 0 && available <= reorderPoint;
                        const locationRows = itemLocations.filter((balance) => locationFilter === 'all'
                          || (locationFilter === 'unassigned' ? balance.location_id === null : balance.location_id === locationFilter));
                        const locationNames = locationRows.map((balance) => balance.location_name).filter((value): value is string => Boolean(value));
                        const shownStock = locationFilter === 'all'
                          ? { available, onHand, reserved, quarantined }
                          : locationRows.reduce((total, balance) => ({
                            available: total.available + Number(balance.available),
                            onHand: total.onHand + Number(balance.on_hand),
                            reserved: total.reserved + Number(balance.reserved),
                            quarantined: total.quarantined + Number(balance.quarantined),
                          }), { available: 0, onHand: 0, reserved: 0, quarantined: 0 });
                        return <TableRow key={item.item_id}>
                          <TableCell><strong>{item.name}</strong><small dir="ltr">{item.sku}</small></TableCell>
                          <TableCell><span className="block max-w-[220px] truncate" title={locationNames.join(', ') || t('noLocation')}>{locationNames.length > 0 ? locationNames.join(', ') : t('noLocation')}</span>{locationRows.length > 1 && <small>{locationRows.length} {t('inventoryLocationCount')}</small>}</TableCell>
                          <TableCell className={`font-semibold ${isOut || isLow ? 'text-destructive' : 'text-foreground'}`}>{formatStock(shownStock.available, item.base_unit, locale === 'ar' ? 'ar-MA' : 'en-MA')}</TableCell>
                          <TableCell>{formatStock(shownStock.onHand, item.base_unit, locale === 'ar' ? 'ar-MA' : 'en-MA')}{shownStock.quarantined > 0 && <small>{t('quarantined')}: {formatStock(shownStock.quarantined, item.base_unit, locale === 'ar' ? 'ar-MA' : 'en-MA')}</small>}</TableCell>
                          <TableCell>{formatStock(shownStock.reserved, item.base_unit, locale === 'ar' ? 'ar-MA' : 'en-MA')}</TableCell>
                          <TableCell>{formatStock(reorderPoint, item.base_unit, locale === 'ar' ? 'ar-MA' : 'en-MA')}</TableCell>
                          <TableCell><span className={`inline-flex min-h-[23px] items-center justify-center whitespace-nowrap rounded-lg px-2 text-caption font-bold ${!item.is_active ? 'bg-muted text-muted-foreground' : isOut ? 'bg-destructive-soft text-destructive' : isLow ? 'bg-accent text-accent-foreground' : 'bg-secondary text-success'}`}>{!item.is_active ? t('inactive') : isOut ? t('inventoryZeroLabel') : isLow ? t('inventoryLowLabel') : t('available')}</span></TableCell>
                        </TableRow>;
                      })}</TableBody>
                    </Table>
                  </div>
                </section>
              ))}
            </div>}
      <details className="group border-t border-border pt-3">
        <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 rounded-md px-2 text-sm font-semibold text-foreground outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-saffron/50 [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-2"><ClipboardList size={16} className="text-primary" />{t('recentMovements')}</span>
          <span className="text-xs font-normal text-subtle">{movements.length}</span>
        </summary>
        <div className="mt-2 divide-y divide-divider">
          {loading
            ? <p className="py-4 text-sm text-subtle" role="status">{t('loadingMovements')}</p>
            : movements.length === 0
              ? <p className="py-4 text-sm text-subtle">{t('noMovements')}</p>
              : movements.map((movement) => {
                const item = itemById.get(movement.item_id);
                const positive = Number(movement.quantity_delta) > 0;
                return <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 py-3 text-xs sm:grid-cols-[auto_minmax(120px,1fr)_minmax(120px,.8fr)_minmax(150px,1fr)]" key={movement.id}>
                  <span className={`row-span-2 rounded px-2 py-1 font-mono font-semibold sm:row-span-1 ${positive ? 'bg-secondary text-success' : 'bg-destructive-soft text-destructive'}`}>{positive ? '+' : ''}{formatStock(Number(movement.quantity_delta), item?.base_unit ?? 'each', locale === 'ar' ? 'ar-MA' : 'en-MA')}</span>
                  <strong className="text-foreground">{item?.name ?? t('item')} <small className="font-normal text-subtle">{item?.sku}</small></strong>
                  <span className="text-muted-foreground">{t(movementTypeKey(movement.movement_type))}</span>
                  <small className="text-subtle">{locationNameById.get(movement.location_id) ?? t('noLocation')} · {movement.reference_type} · {dateLabel(movement.recorded_at, locale)}</small>
                </div>;
              })}
        </div>
      </details>
    </section>
  </div>;
}

function movementTypeKey(type: string): TranslationKey {
  const keys: Record<string, TranslationKey> = {
    opening_balance: 'openingBalance',
    purchase_receipt: 'received',
    production_output: 'completed',
    production_consumption: 'productionUse',
    shipment: 'delivered',
    customer_return: 'inspection',
    supplier_return: 'supplierReturn',
    adjustment: 'stockAdjustment',
    transfer_in: 'stockTransferIn',
    transfer_out: 'stockTransferOut',
  };
  return keys[type] ?? 'auditTrail';
}

type LiveSupplier = {
  id: string;
  code: string;
  name: string;
  contact_name: string;
  phone: string;
  lead_time_days: number;
  is_active: boolean;
};

function LiveSupplierDirectory({ canManage }: { canManage: boolean }) {
  const { t } = useLocale();
  const [suppliers, setSuppliers] = useState<LiveSupplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [leadTimeDays, setLeadTimeDays] = useState('7');

  const loadSuppliers = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/operations/suppliers', { cache: 'no-store' });
      const result = await response.json() as { suppliers?: LiveSupplier[]; error?: string };
      if (!response.ok || !result.suppliers) throw new Error(result.error || 'Could not load supplier records.');
      setSuppliers(result.suppliers);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load supplier records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSuppliers();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setContactName('');
    setPhone('');
    setLeadTimeDays('7');
    setOpen(false);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/operations/suppliers', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(editingId ? { id: editingId, isActive: suppliers.find((supplier) => supplier.id === editingId)?.is_active ?? true } : {}),
          name,
          contactName,
          phone,
          leadTimeDays: Number(leadTimeDays),
        }),
      });
      const result = await response.json() as { supplier?: LiveSupplier; error?: string };
      if (!response.ok || !result.supplier) throw new Error(result.error || 'Could not save this supplier record.');
      const savedSupplier = result.supplier;
      setSuppliers((current) => editingId
        ? current.map((supplier) => supplier.id === savedSupplier.id ? savedSupplier : supplier)
        : [...current, savedSupplier].sort((a, b) => a.name.localeCompare(b.name)));
      setNotice(editingId ? t('supplierUpdated') : t('supplierCreated'));
      resetForm();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save this supplier record.');
    } finally {
      setSaving(false);
    }
  };

  const editSupplier = (supplier: LiveSupplier) => {
    setEditingId(supplier.id);
    setName(supplier.name);
    setContactName(supplier.contact_name);
    setPhone(supplier.phone);
    setLeadTimeDays(String(supplier.lead_time_days));
    setOpen(true);
    setError('');
    setNotice('');
  };

  const toggleActive = async (supplier: LiveSupplier) => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/operations/suppliers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: supplier.id,
          isActive: !supplier.is_active,
          name: supplier.name,
          contactName: supplier.contact_name,
          phone: supplier.phone,
          leadTimeDays: supplier.lead_time_days,
        }),
      });
      const result = await response.json() as { supplier?: LiveSupplier; error?: string };
      if (!response.ok || !result.supplier) throw new Error(result.error || 'Could not update this supplier record.');
      const updatedSupplier = result.supplier;
      setSuppliers((current) => current.map((record) => record.id === supplier.id ? updatedSupplier : record));
      setNotice(t(supplier.is_active ? 'supplierDeactivated' : 'supplierReactivated'));
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Could not update this supplier record.');
    } finally {
      setSaving(false);
    }
  };

  return <section className="rounded-lg border border-border bg-card px-0 py-5 max-[760px]:px-[14px] max-[760px]:py-4">
    <div className="mb-[17px] flex items-center justify-between gap-[15px] [&_h2]:mt-[3px] [&_h2]:text-base [&_h2]:font-bold [&_h2]:tracking-[-.15px] [&_h2]:text-foreground [&>svg]:text-subtle">
      <div><p className="m-0 text-caption font-bold tracking-[.35px] text-subtle">{t('suppliers')}</p><h2>{t('supplierDirectorySubtitle')}</h2></div>
      {canManage && <Button className="min-h-[38px] rounded-md px-3.5 py-2 text-xs font-bold transition-colors active:translate-y-px border-transparent bg-brand-gradient text-primary-foreground hover:brightness-110" onClick={() => { resetForm(); setOpen(true); }}><Plus size={16} />{t('addSupplier')}</Button>}
    </div>
    <p className="m-0 flex items-start gap-[7px] rounded-lg border border-accent-border bg-destructive-soft px-[10px] py-[9px] text-micro leading-[1.5] text-accent-foreground [&_svg]:mt-px [&_svg]:shrink-0"><PackageCheck size={15} />{t('supplierDirectoryLiveNote')}</p>
    {open && canManage && <form className="grid gap-[11px] rounded-md border border-border bg-surface p-[14px] sm:grid-cols-2 lg:grid-cols-4" onSubmit={submit}>
      <Input aria-label={t('supplierName')} placeholder={t('supplierName')} value={name} onChange={(event) => setName(event.target.value)} maxLength={160} required />
      <Input aria-label={t('contact')} placeholder={t('contact')} value={contactName} onChange={(event) => setContactName(event.target.value)} maxLength={160} />
      <Input aria-label={t('phone')} placeholder={t('phone')} value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={40} />
      <Input aria-label={t('leadTimeDays')} placeholder={t('leadTimeDays')} type="number" min="0" max="3650" step="1" value={leadTimeDays} onChange={(event) => setLeadTimeDays(event.target.value)} required />
      <Button className="min-h-[38px] rounded-md px-3.5 py-2 text-xs font-bold transition-colors active:translate-y-px border-transparent bg-brand-gradient text-primary-foreground hover:brightness-110" type="submit" disabled={saving}>{saving ? t('saving') : t('saveChanges')}</Button>
      <Button variant="outline" type="button" onClick={resetForm} disabled={saving}>{t('cancel')}</Button>
    </form>}
    {error && <div className="m-0 flex items-start gap-[7px] rounded-lg border border-accent-border bg-destructive-soft px-[10px] py-[9px] text-micro leading-[1.5] text-accent-foreground [&_svg]:mt-px [&_svg]:shrink-0" role="alert"><CircleAlert size={15} />{error}<Button variant="outline" onClick={() => void loadSuppliers()} disabled={loading}>{t('retry')}</Button></div>}
    {notice && <p className="m-0 flex items-start gap-[7px] rounded-lg border border-accent-border bg-destructive-soft px-[10px] py-[9px] text-micro leading-[1.5] text-accent-foreground [&_svg]:mt-px [&_svg]:shrink-0" role="status"><Check size={15} />{notice}</p>}
    {loading
      ? <p className="my-5 grid min-h-[110px] place-items-center text-center text-sm text-subtle" role="status">{t('loadingSuppliers')}</p>
      : suppliers.length === 0
        ? <p className="my-5 grid min-h-[110px] place-items-center text-center text-sm text-subtle">{t('noSuppliers')}</p>
        : <div className="w-full overflow-x-auto rounded-md border border-border"><Table className="w-full min-w-max border-collapse text-start text-xs [&_th]:h-10 [&_th]:bg-surface [&_th]:px-3 [&_th]:text-start [&_th]:font-semibold [&_th]:text-subtle [&_th]:whitespace-nowrap [&_td]:border-t [&_td]:border-divider [&_td]:px-3 [&_td]:py-3 [&_td]:text-muted-foreground [&_td>strong]:block [&_td>strong]:font-semibold [&_td>strong]:text-primary [&_td>small]:mt-1 [&_td>small]:block [&_td>small]:text-caption [&_td>small]:text-subtle [&_tr:hover]:bg-card">
          <TableHeader><TableRow><TableHead>{t('supplierName')}</TableHead><TableHead>{t('contact')}</TableHead><TableHead>{t('phone')}</TableHead><TableHead>{t('leadTimeDays')}</TableHead><TableHead>{t('status')}</TableHead>{canManage && <TableHead>{t('actions')}</TableHead>}</TableRow></TableHeader>
          <TableBody>{suppliers.map((supplier) => <TableRow key={supplier.id}>
            <TableCell><strong>{supplier.name}</strong><small>{supplier.code}</small></TableCell>
            <TableCell>{supplier.contact_name || '—'}</TableCell>
            <TableCell dir="ltr">{supplier.phone || '—'}</TableCell>
            <TableCell>{supplier.lead_time_days} {t('days')}</TableCell>
            <TableCell><span className={`inline-flex min-h-[23px] items-center justify-center whitespace-nowrap rounded-lg px-2 text-caption font-bold ${supplier.is_active ? 'bg-secondary text-success' : 'bg-destructive-soft text-destructive'}`}>{t(supplier.is_active ? 'supplierActive' : 'supplierInactive')}</span></TableCell>
            {canManage && <TableCell className="flex flex-wrap items-center gap-1.5">
              <Button variant="outline" size="sm" onClick={() => editSupplier(supplier)} disabled={saving} aria-label={`${t('editSupplier')}: ${supplier.name}`}><Pencil size={15} />{t('editSupplier')}</Button>
              <Button variant="outline" size="sm" onClick={() => void toggleActive(supplier)} disabled={saving} aria-label={`${t(supplier.is_active ? 'supplierDeactivate' : 'supplierReactivate')}: ${supplier.name}`}>
                {supplier.is_active ? <UserRoundX size={15} /> : <UserRoundCheck size={15} />}{t(supplier.is_active ? 'supplierDeactivate' : 'supplierReactivate')}
              </Button>
            </TableCell>}
          </TableRow>)}</TableBody>
        </Table></div>}
  </section>;
}

type LiveClient = {
  id: string;
  code: string;
  name: string;
  contact_name: string;
  phone: string;
  address: string;
  city: string;
  latitude: number | string | null;
  longitude: number | string | null;
  is_active: boolean;
  account_status?: 'active' | 'invited' | 'none';
  account_count?: number;
  metrics?: import('./ClientsViews').ViewClient['metrics'];
};

function coordinateValue(value: LiveClient['latitude']) {
  return value === null ? '' : String(value);
}

function LiveClientsDepartment({ canManage }: { canManage: boolean }) {
  const { t } = useLocale();
  const [clients, setClients] = useState<LiveClient[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [accountClientId, setAccountClientId] = useState<string | null>(null);

  const loadClients = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/operations/clients', { cache: 'no-store' });
      const result = await response.json() as { clients?: LiveClient[]; error?: string };
      if (!response.ok || !result.clients) throw new Error(result.error || 'Could not load client records.');
      setClients(result.clients);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load client records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadClients();
  }, []);

  // Pick up portal sign-ups made in another tab without a manual reload.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      void fetch('/api/operations/clients', { cache: 'no-store' })
        .then((response) => (response.ok ? response.json() as Promise<{ clients?: LiveClient[] }> : null))
        .then((result) => { if (result?.clients) setClients(result.clients); })
        .catch(() => undefined);
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setContactName('');
    setPhone('');
    setCity('');
    setAddress('');
    setLatitude('');
    setLongitude('');
    setOpen(false);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/operations/clients', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(editingId ? { id: editingId, isActive: clients.find((client) => client.id === editingId)?.is_active ?? true } : {}),
          name,
          contactName,
          phone,
          city,
          address,
          latitude: latitude.trim() === '' ? null : Number(latitude),
          longitude: longitude.trim() === '' ? null : Number(longitude),
        }),
      });
      const result = await response.json() as { client?: LiveClient; error?: string };
      if (!response.ok || !result.client) throw new Error(result.error || 'Could not save this client record.');
      const savedClient = result.client;
      setClients((current) => editingId
        ? current.map((client) => client.id === savedClient.id ? savedClient : client)
        : [...current, savedClient].sort((a, b) => a.name.localeCompare(b.name)));
      setNotice(editingId ? t('clientUpdated') : t('clientCreated'));
      resetForm();
      if (!editingId) setAccountClientId(savedClient.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save this client record.');
    } finally {
      setSaving(false);
    }
  };

  const editClient = (client: LiveClient) => {
    setEditingId(client.id);
    setName(client.name);
    setContactName(client.contact_name);
    setPhone(client.phone);
    setCity(client.city);
    setAddress(client.address);
    setLatitude(coordinateValue(client.latitude));
    setLongitude(coordinateValue(client.longitude));
    setOpen(true);
    setError('');
    setNotice('');
  };

  const toggleActive = async (client: LiveClient) => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/operations/clients', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: client.id,
          isActive: !client.is_active,
          name: client.name,
          contactName: client.contact_name,
          phone: client.phone,
          city: client.city,
          address: client.address,
        }),
      });
      const result = await response.json() as { client?: LiveClient; error?: string };
      if (!response.ok || !result.client) throw new Error(result.error || 'Could not update this client record.');
      const updatedClient = result.client;
      setClients((current) => current.map((record) => record.id === client.id ? updatedClient : record));
      setNotice(t(client.is_active ? 'clientDeactivated' : 'clientReactivated'));
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Could not update this client record.');
    } finally {
      setSaving(false);
    }
  };

  return <section className="rounded-lg border border-border bg-card px-0 py-5 max-[760px]:px-[14px] max-[760px]:py-4">
    <div className="mb-[17px] flex items-center justify-between gap-[15px] [&_h2]:mt-[3px] [&_h2]:text-base [&_h2]:font-bold [&_h2]:tracking-[-.15px] [&_h2]:text-foreground [&>svg]:text-subtle">
      <div><p className="m-0 text-caption font-bold tracking-[.35px] text-subtle">{t('navClients')}</p><h2>{t('clientsSubtitle')}</h2></div>
      <div className="flex items-center gap-3 max-[760px]:flex-col-reverse max-[760px]:items-end">
        {canManage && <Button className="min-h-[38px] rounded-md px-3.5 py-2 text-xs font-bold transition-colors active:translate-y-px border-transparent bg-brand-gradient text-primary-foreground hover:brightness-110" onClick={() => { resetForm(); setOpen(true); }}><Plus size={16} />{t('addClient')}</Button>}
      </div>
    </div>
    {open && canManage && <form className="grid gap-[11px] rounded-md border border-border bg-surface p-[14px] sm:grid-cols-2 lg:grid-cols-4 mb-4 grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] items-end gap-[11px] rounded-lg border border-border bg-surface p-[14px]" onSubmit={submit}>
      <Input aria-label={t('customerOrStore')} placeholder={t('customerOrStore')} value={name} onChange={(event) => setName(event.target.value)} maxLength={160} required />
      <Input aria-label={t('contact')} placeholder={t('contact')} value={contactName} onChange={(event) => setContactName(event.target.value)} maxLength={160} />
      <Input aria-label={t('phone')} placeholder={t('phone')} value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={40} />
      <Input aria-label={t('city')} placeholder={t('city')} value={city} onChange={(event) => setCity(event.target.value)} maxLength={120} />
      <Input aria-label={t('address')} placeholder={t('address')} value={address} onChange={(event) => setAddress(event.target.value)} maxLength={240} />
      <Label className="grid gap-[5px] text-caption font-semibold text-muted-foreground">
        <span>{t('latitude')}</span>
        <Input aria-label={t('latitude')} type="number" min="-90" max="90" step="any" value={latitude} onChange={(event) => setLatitude(event.target.value)} />
      </Label>
      <Label className="grid gap-[5px] text-caption font-semibold text-muted-foreground">
        <span>{t('longitude')}</span>
        <Input aria-label={t('longitude')} type="number" min="-180" max="180" step="any" value={longitude} onChange={(event) => setLongitude(event.target.value)} />
      </Label>
      <p className="col-span-full m-0 mt-[-2px] text-caption leading-[1.45] text-subtle max-[760px]:col-auto">{t('clientCoordinateHelp')}</p>
      <Button className="min-h-[38px] rounded-md px-3.5 py-2 text-xs font-bold transition-colors active:translate-y-px border-transparent bg-brand-gradient text-primary-foreground hover:brightness-110" type="submit" disabled={saving}>{saving ? t('saving') : t('saveChanges')}</Button>
      <Button variant="outline" type="button" onClick={resetForm} disabled={saving}>{t('cancel')}</Button>
    </form>}
    {error && <div className="m-0 flex items-start gap-[7px] rounded-lg border border-accent-border bg-destructive-soft px-[10px] py-[9px] text-micro leading-[1.5] text-accent-foreground [&_svg]:mt-px [&_svg]:shrink-0" role="alert"><CircleAlert size={15} />{error}<Button variant="outline" onClick={() => void loadClients()} disabled={loading}>{t('retry')}</Button></div>}
    {notice && <p className="m-0 flex items-start gap-[7px] rounded-lg border border-accent-border bg-destructive-soft px-[10px] py-[9px] text-micro leading-[1.5] text-accent-foreground [&_svg]:mt-px [&_svg]:shrink-0" role="status"><Check size={15} />{notice}</p>}
    {loading
      ? <p className="my-5 grid min-h-[110px] place-items-center text-center text-sm text-subtle" role="status">{t('loadingClients')}</p>
      : clients.length === 0
        ? <p className="my-5 grid min-h-[110px] place-items-center text-center text-sm text-subtle">{t('noClients')}</p>
        : <ClientsViews clients={clients} canManage={canManage} saving={saving} onEdit={(id) => { const client = clients.find((entry) => entry.id === id); if (client) editClient(client); }} onToggle={(id) => { const client = clients.find((entry) => entry.id === id); if (client) void toggleActive(client); }} onAccount={setAccountClientId} />}
    <Dialog open={accountClientId !== null} onOpenChange={(next) => { if (!next) { setAccountClientId(null); void loadClients(); } }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{t('customerAccountDetails')}</DialogTitle><DialogDescription>{clients.find((client) => client.id === accountClientId)?.name}</DialogDescription></DialogHeader>
        <DialogBody>
          {canManage && accountClientId && (() => {
            const client = clients.find((entry) => entry.id === accountClientId);
            return client ? <ClientAccountManager clientId={client.id} clientName={client.name} clientActive={client.is_active} /> : null;
          })()}
        </DialogBody>
      </DialogContent>
    </Dialog>
  </section>;
}

function PurchasingDepartment({ role }: { role: WorkspaceRole }) {
  const { t } = useLocale();
  return role === 'delivery'
    ? <p className="my-5 grid min-h-[110px] place-items-center text-center text-sm text-subtle" role="alert">{t('purchasingAccessRequired')}</p>
    : <div className="grid gap-[14px]"><StockNeedsPanel /><LivePurchasingOperations /><SupplierPayablesPanel /><LiveSupplierDirectory canManage /></div>;
}

export function DepartmentWorkspace({ page, role }: { page: WorkspacePage; role: WorkspaceRole }) {
  if (page === 'inventory') return <LiveInventoryDepartment role={role} />;
  if (page === 'purchasing') return <PurchasingDepartment role={role} />;
  if (page === 'clients') return <LiveClientsDepartment canManage={role === 'manager'} />;
  return null;
}
