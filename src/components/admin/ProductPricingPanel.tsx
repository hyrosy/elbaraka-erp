'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { ClientPriceRow, CostComponent } from '@/lib/api/pricing';
import { formatMad } from '@/lib/workspace';
import { useLocale } from './LocaleContext';

type Detail = {
  item: { id: string; sku: string; name: string };
  basePriceMad: number;
  costMad: number | null;
  missing: { sku: string; name: string }[];
  components: CostComponent[];
  days: number;
  clients: ClientPriceRow[];
  stats: { soldQty: number; revenueMad: number; minInvoicedMad: number | null; maxInvoicedMad: number | null; avgInvoicedMad: number | null };
};

const BAR_COLORS = ['bg-primary', 'bg-saffron', 'bg-success', 'bg-warning', 'bg-subtle', 'bg-destructive'];

function marginTone(pct: number | null) {
  if (pct === null) return 'text-subtle';
  if (pct < 0) return 'text-danger font-semibold';
  if (pct < 15) return 'text-warning font-medium';
  return 'text-success font-medium';
}

// Pricing for one product: base price vs cost, where the cost comes from, and what each
// client pays. Managers can set or reset a client's own price here.
export function ProductPricingPanel({ itemId, onBack }: { itemId: string; onBack: () => void }) {
  const { t, locale } = useLocale();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/operations/pricing?itemId=${itemId}`, { cache: 'no-store' });
      const result = await response.json() as Detail & { error?: string };
      if (!response.ok) throw new Error(result.error ?? t('mkLoadFailed'));
      setData(result);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('mkLoadFailed'));
    }
  }, [itemId, t]);

  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (data?.clients ?? [])
      .filter((row) => !needle || `${row.name} ${row.city}`.toLowerCase().includes(needle))
      .sort((a, b) => b.soldQty - a.soldQty || a.name.localeCompare(b.name));
  }, [data, query]);

  async function setPrice(clientId: string, priceMad: number | null) {
    setBusy(clientId);
    setNotice('');
    try {
      const response = await fetch('/api/operations/pricing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'setClientPrice', clientId, itemId, priceMad }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? t('mapActionFailed'));
      setDrafts((current) => { const next = { ...current }; delete next[clientId]; return next; });
      setNotice(t('prSaved'));
      await load();
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : t('mapActionFailed'));
    } finally {
      setBusy(null);
    }
  }

  if (error) return <p className="rounded-lg border border-border bg-card p-4 text-sm text-danger" role="alert">{error} <Button variant="link" onClick={onBack}>{t('mkBack')}</Button></p>;
  if (!data) return <p className="text-sm text-subtle" role="status">{t('mkLoading')}</p>;

  const marginMad = data.costMad === null ? null : Math.round((data.basePriceMad - data.costMad) * 100) / 100;
  const marginPct = marginMad === null || data.basePriceMad <= 0 ? null : Math.round((marginMad / data.basePriceMad) * 1000) / 10;
  const kpis: [string, string, string?][] = [
    [t('prBasePrice'), formatMad(data.basePriceMad, locale)],
    [t('mkCost'), data.costMad === null ? '–' : formatMad(data.costMad, locale)],
    [t('mkMargin'), marginMad === null ? '–' : `${formatMad(marginMad, locale)}${marginPct === null ? '' : ` · ${marginPct}%`}`, marginTone(marginPct)],
    [t('prAvgInvoiced'), data.stats.avgInvoicedMad === null ? '–' : formatMad(data.stats.avgInvoicedMad, locale)],
    [t('prRangeInvoiced'), data.stats.minInvoicedMad === null ? '–' : `${formatMad(data.stats.minInvoicedMad, locale)} – ${formatMad(data.stats.maxInvoicedMad ?? 0, locale)}`],
    [t('prUnitsSold'), String(data.stats.soldQty)],
  ];

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" size="sm" onClick={onBack}>← {t('mkBack')}</Button>
        <h2 className="m-0 text-lg font-semibold">{data.item.name} <span className="text-sm font-normal text-subtle">{data.item.sku}</span></h2>
        <span className="text-xs text-subtle">{t('prWindow')}: {data.days} {t('days')}</span>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        {kpis.map(([label, value, tone]) => (
          <Card key={label} className="p-3"><p className="m-0 text-xs text-subtle">{label}</p><p className={`m-0 mt-1 text-base font-semibold tabular-nums ${tone ?? ''}`}>{value}</p></Card>
        ))}
      </div>

      <Card className="grid gap-3 p-4">
        <h3 className="m-0 text-sm font-semibold">{t('prCostBreakdown')}</h3>
        {data.components.length === 0 ? <p className="m-0 text-sm text-subtle">{t('prNoRecipe')}</p> : (
          <>
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted" role="img" aria-label={t('prCostBreakdown')}>
              {data.components.filter((component) => component.sharePct !== null).map((component, index) => (
                <span key={component.itemId} className={BAR_COLORS[index % BAR_COLORS.length]} style={{ width: `${component.sharePct}%` }} title={`${component.name} ${component.sharePct}%`} />
              ))}
            </div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader><TableRow><TableHead>{t('item')}</TableHead><TableHead>{t('prQtyPerUnit')}</TableHead><TableHead>{t('prUnitCost')}</TableHead><TableHead>{t('prLineCost')}</TableHead><TableHead>%</TableHead></TableRow></TableHeader>
                <TableBody>
                  {data.components.map((component, index) => (
                    <TableRow key={component.itemId}>
                      <TableCell><span className={`me-2 inline-block size-2 rounded-full ${BAR_COLORS[index % BAR_COLORS.length]}`} aria-hidden="true" />{component.name}<div className="text-xs text-subtle">{component.sku}</div></TableCell>
                      <TableCell className="tabular-nums">{component.quantity} {component.unit}</TableCell>
                      <TableCell className="tabular-nums">{component.unitCostMad === null ? <Badge variant="warning">{t('mkNoPrice')}</Badge> : `${component.unitCostMad} / ${component.unit}`}</TableCell>
                      <TableCell className="tabular-nums">{component.lineCostMad === null ? '–' : formatMad(component.lineCostMad, locale)}</TableCell>
                      <TableCell className="tabular-nums">{component.sharePct === null ? '–' : `${component.sharePct}%`}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
        {data.missing.length > 0 && <p className="m-0 text-xs text-warning">{t('mkMissing')}: {data.missing.map((entry) => entry.sku).join(', ')}</p>}
      </Card>

      <Card className="grid gap-3 p-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div><h3 className="m-0 text-sm font-semibold">{t('prClientPrices')}</h3><p className="m-0 mt-1 text-xs text-subtle">{t('prClientPricesHint')}</p></div>
          <Input className="max-w-xs" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('memoFindClient')} aria-label={t('memoFindClient')} />
        </div>
        {notice && <p className="m-0 text-xs text-foreground" role="status">{notice}</p>}
        <div className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead>{t('customerOrStore')}</TableHead><TableHead>{t('memoPrice')}</TableHead><TableHead>{t('prVsBase')}</TableHead><TableHead>{t('mkMargin')}</TableHead><TableHead>{t('prUnitsSold')}</TableHead><TableHead>{t('prAvgInvoiced')}</TableHead><TableHead>{t('actions')}</TableHead></TableRow></TableHeader>
            <TableBody>
              {rows.length === 0 && <TableRow><TableCell colSpan={7} className="text-center text-subtle">{t('mkEmpty')}</TableCell></TableRow>}
              {rows.map((row) => {
                const draft = drafts[row.clientId];
                const value = draft === undefined ? '' : draft;
                const parsed = Number(value);
                const canSave = draft !== undefined && value !== '' && Number.isFinite(parsed) && parsed >= 0;
                return (
                  <TableRow key={row.clientId}>
                    <TableCell><div className="font-medium">{row.name}</div><div className="text-xs text-subtle">{row.city}</div></TableCell>
                    <TableCell className="tabular-nums">
                      {formatMad(row.effectivePriceMad, locale)}{' '}
                      <Badge variant={row.priceMad === null ? 'secondary' : row.source === 'manual' ? 'warning' : 'success'}>{row.priceMad === null ? t('prSourceBase') : row.source === 'manual' ? t('mkSourceManual') : t('prSourceInvoice')}</Badge>
                    </TableCell>
                    <TableCell className="tabular-nums">{row.deltaToBasePct === null || row.priceMad === null ? '–' : `${row.deltaToBasePct > 0 ? '+' : ''}${row.deltaToBasePct}%`}</TableCell>
                    <TableCell className={`tabular-nums ${marginTone(row.marginPct)}`}>{row.marginPct === null ? '–' : `${row.marginPct}%`}</TableCell>
                    <TableCell className="tabular-nums">{row.soldQty}</TableCell>
                    <TableCell className="tabular-nums">{row.avgInvoicedMad === null ? '–' : formatMad(row.avgInvoicedMad, locale)}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <Input className="w-24" type="number" min={0} step="0.01" aria-label={`${t('memoPrice')}: ${row.name}`} value={value} placeholder={String(row.effectivePriceMad)} onChange={(event) => setDrafts((current) => ({ ...current, [row.clientId]: event.target.value }))} />
                        <Button size="sm" variant="primary" disabled={!canSave || busy === row.clientId} onClick={() => void setPrice(row.clientId, Math.round(parsed * 100) / 100)}>{t('catSave')}</Button>
                        {row.priceMad !== null && <Button size="sm" variant="ghost" disabled={busy === row.clientId} onClick={() => void setPrice(row.clientId, null)}>{t('prReset')}</Button>}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
