'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { TranslationKey } from '@/lib/i18n';
import { formatMad } from '@/lib/workspace';
import { useLocale } from './LocaleContext';

const DRIVER_API = '/api/operations/driver';
const round = (value: number) => Math.round(value * 100) / 100;

const METHODS: { value: string; key: TranslationKey }[] = [
  { value: 'cash', key: 'payCash' },
  { value: 'bank_transfer', key: 'payBankTransfer' },
  { value: 'card', key: 'payCard' },
  { value: 'cheque', key: 'payCheque' },
  { value: 'other', key: 'payOther' },
];

type ApiResult = { error?: string; shortages?: { sku: string; short: number }[] };

async function driverPost(body: Record<string, unknown>, idempotencyKey: string, fallback: string): Promise<string | null> {
  try {
    const response = await fetch(DRIVER_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, idempotencyKey }),
    });
    if (response.ok) return null;
    const result = await response.json().catch(() => ({})) as ApiResult;
    const shortages = result.shortages?.map((item) => `${item.sku} (−${item.short})`).join(', ');
    return [result.error ?? fallback, shortages].filter(Boolean).join(' ');
  } catch {
    return fallback;
  }
}

type MemoClient = { id: string; name: string; city: string; phone: string; mine: boolean };
type MemoProduct = { itemId: string; sku: string; name: string; listPriceMad: number; clientPriceMad: number | null; available: number };
type MemoLine = { key: string; itemId: string; quantity: string; price: string };

const newLine = (): MemoLine => ({ key: crypto.randomUUID(), itemId: '', quantity: '1', price: '' });

// A memo is the driver's on-the-spot note: client, products, quantities and prices.
// Prices default to what this client paid before, then to the list price.
export function MemoDialog({ open, onClose, onDone, clientId: presetClientId }: { open: boolean; onClose: () => void; onDone: (message: string) => void; clientId?: string }) {
  const { t, locale } = useLocale();
  const [clients, setClients] = useState<MemoClient[]>([]);
  const [products, setProducts] = useState<MemoProduct[]>([]);
  const [clientId, setClientId] = useState('');
  const [filter, setFilter] = useState('');
  const [lines, setLines] = useState<MemoLine[]>([newLine()]);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const keyRef = useRef(crypto.randomUUID());

  useEffect(() => {
    if (open && presetClientId) setClientId(presetClientId);
  }, [open, presetClientId]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const query = clientId ? `?clientId=${encodeURIComponent(clientId)}` : '';
    fetch(`${DRIVER_API}${query}`, { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('load');
        const result = await response.json() as { clients: MemoClient[]; products: MemoProduct[] };
        if (cancelled) return;
        setClients(result.clients);
        setProducts(result.products);
        setLoadError('');
      })
      .catch(() => { if (!cancelled) setLoadError(t('mapLoadError')); });
    return () => { cancelled = true; };
  }, [open, clientId, t]);

  const productById = useMemo(() => new Map(products.map((product) => [product.itemId, product])), [products]);
  const visibleClients = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return clients
      .filter((client) => !needle || `${client.name} ${client.city}`.toLowerCase().includes(needle))
      .sort((a, b) => Number(b.mine) - Number(a.mine) || a.name.localeCompare(b.name))
      .slice(0, 200);
  }, [clients, filter]);

  const suggested = (itemId: string) => {
    const product = productById.get(itemId);
    return product ? (product.clientPriceMad ?? product.listPriceMad) : null;
  };
  const effectivePrice = (line: MemoLine) => (line.price === '' ? suggested(line.itemId) : Number(line.price));
  const parsed = lines.map((line) => ({ line, quantity: Number(line.quantity), price: effectivePrice(line) }));
  const valid = clientId !== ''
    && parsed.every(({ line, quantity, price }) => line.itemId && Number.isInteger(quantity) && quantity >= 1 && quantity <= 10000 && price !== null && Number.isFinite(price) && price >= 0)
    && new Set(lines.map((line) => line.itemId)).size === lines.length;
  const total = parsed.reduce((sum, { quantity, price }) => sum + (Number.isFinite(quantity) ? quantity : 0) * (price ?? 0), 0);

  function reset() {
    setClientId(presetClientId ?? '');
    setFilter('');
    setLines([newLine()]);
    setError('');
    keyRef.current = crypto.randomUUID();
  }

  async function submit() {
    setBusy(true);
    setError('');
    const failure = await driverPost({
      action: 'memo',
      clientId,
      lines: parsed.map(({ line, quantity }) => ({ itemId: line.itemId, quantity, unitPriceMad: line.price === '' ? null : round(Number(line.price)) })),
    }, keyRef.current, t('mapActionFailed'));
    setBusy(false);
    if (failure) return setError(failure);
    reset();
    onDone(t('memoCreated'));
  }

  const update = (key: string, patch: Partial<MemoLine>) => setLines((current) => current.map((entry) => (entry.key === key ? { ...entry, ...patch } : entry)));

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{t('memoTitle')}</DialogTitle><DialogDescription>{t('memoHint')}</DialogDescription></DialogHeader>
        <DialogBody className="grid gap-3">
          {loadError && <p className="m-0 text-xs text-destructive" role="alert">{loadError}</p>}
          <div className="grid gap-2 sm:grid-cols-2">
            <Label className="grid gap-1 text-caption text-subtle">{t('memoFindClient')}<Input value={filter} onChange={(event) => setFilter(event.target.value)} /></Label>
            <Label className="grid gap-1 text-caption text-subtle">{t('customerOrStore')}
              <Select value={clientId} onValueChange={(value) => { setClientId(value); setLines((current) => current.map((entry) => ({ ...entry, price: '' }))); }}>
                <SelectTrigger aria-label={t('selectClient')}><SelectValue placeholder={t('selectClient')} /></SelectTrigger>
                <SelectContent>{visibleClients.map((client) => <SelectItem key={client.id} value={client.id}>{client.name}{client.city ? ` · ${client.city}` : ''}</SelectItem>)}</SelectContent>
              </Select>
            </Label>
          </div>

          {lines.map((line) => {
            const product = productById.get(line.itemId);
            const suggestion = suggested(line.itemId);
            return (
              <div key={line.key} className="grid grid-cols-[minmax(0,1fr)_76px_96px_auto] items-end gap-2 max-[520px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                <div className="grid gap-1 max-[520px]:col-span-full">
                  <Select value={line.itemId} onValueChange={(value) => update(line.key, { itemId: value, price: '' })}>
                    <SelectTrigger aria-label={t('orderProduct')}><SelectValue placeholder={t('selectProduct')} /></SelectTrigger>
                    <SelectContent>
                      {products.map((entry) => (
                        <SelectItem key={entry.itemId} value={entry.itemId} disabled={entry.available <= 0 || lines.some((other) => other.key !== line.key && other.itemId === entry.itemId)}>
                          {entry.name} · {formatMad(entry.clientPriceMad ?? entry.listPriceMad, locale)} · {t('opInStock')}: {entry.available}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {product && <small className="text-caption text-subtle">{product.clientPriceMad !== null ? t('memoClientPrice') : t('memoListPrice')}: {formatMad(suggestion ?? 0, locale)}</small>}
                </div>
                <Input type="number" min={1} max={Math.max(1, product?.available ?? 10000)} step={1} aria-label={t('quantity')} value={line.quantity} onChange={(event) => update(line.key, { quantity: event.target.value })} />
                <Input type="number" min={0} step="0.01" aria-label={t('memoPrice')} placeholder={suggestion === null ? '' : String(suggestion)} value={line.price} onChange={(event) => update(line.key, { price: event.target.value })} />
                <Button type="button" variant="ghost" size="icon" aria-label={t('removeLine')} disabled={lines.length === 1} onClick={() => setLines((current) => current.filter((entry) => entry.key !== line.key))}><Trash2 size={16} /></Button>
              </div>
            );
          })}
          <Button type="button" variant="secondary" size="sm" className="justify-self-start" onClick={() => setLines((current) => [...current, newLine()])}><Plus size={14} />{t('addLine')}</Button>
          <p className="m-0 text-xs font-bold text-foreground">{t('total')}: {formatMad(total, locale)}</p>
          {error && <p className="m-0 text-xs text-destructive" role="alert">{error}</p>}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => { reset(); onClose(); }}>{t('cancel')}</Button>
          <Button type="button" variant="primary" disabled={!valid || busy} onClick={() => void submit()}>{busy ? t('saving') : t('memoSubmit')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export type FinalizeNote = {
  id: string;
  documentNumber: string;
  clientName: string;
  lines: { id: string; sku: string; name: string; quantity: number; unitPriceMad: number }[];
};

// Delivers a note at the door: set what was not delivered (stays on the order for another
// trip), correct prices, then invoice it and record what the client paid.
export function FinalizeDeliveryDialog({ note, onClose, onDone }: { note: FinalizeNote | null; onClose: () => void; onDone: (message: string) => void }) {
  const { t, locale } = useLocale();
  const [missing, setMissing] = useState<Record<string, string>>({});
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [payMode, setPayMode] = useState<'none' | 'full' | 'partial'>('full');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const keyRef = useRef(crypto.randomUUID());

  useEffect(() => {
    if (!note) return;
    setMissing({});
    setPrices(Object.fromEntries(note.lines.map((line) => [line.id, String(line.unitPriceMad)])));
    setReason('');
    setPayMode('full');
    setAmount('');
    setMethod('cash');
    setError('');
    keyRef.current = crypto.randomUUID();
  }, [note]);

  const rows = (note?.lines ?? []).map((line) => {
    const short = Number(missing[line.id] || 0);
    const price = Number(prices[line.id]);
    return { line, short, price, delivered: line.quantity - short };
  });
  const shortages = rows.filter((row) => row.short !== 0);
  const rowsValid = rows.every((row) => Number.isInteger(row.short) && row.short >= 0 && row.short <= row.line.quantity && Number.isFinite(row.price) && row.price >= 0);
  const deliveredCount = rows.reduce((sum, row) => sum + Math.max(0, row.delivered), 0);
  const subtotal = round(rows.reduce((sum, row) => sum + Math.max(0, row.delivered) * (Number.isFinite(row.price) ? row.price : 0), 0));
  const partialValue = Number(amount);
  const valid = rowsValid && deliveredCount > 0
    && (shortages.length === 0 || reason.trim() !== '')
    && (payMode !== 'partial' || (Number.isFinite(partialValue) && partialValue > 0));

  async function submit() {
    if (!note) return;
    setBusy(true);
    setError('');
    for (const row of rows) {
      if (row.price === row.line.unitPriceMad || row.short === row.line.quantity) continue;
      const failure = await driverPost({ action: 'setPrice', lineId: row.line.id, priceMad: round(row.price) }, crypto.randomUUID(), t('mapActionFailed'));
      if (failure) { setBusy(false); return setError(failure); }
    }
    const failure = await driverPost({
      action: 'finalize',
      noteId: note.id,
      shortages: shortages.map((row) => ({ lineId: row.line.id, quantity: row.short })),
      reason: reason.trim(),
      payInFull: payMode === 'full',
      paidAmountMad: payMode === 'partial' ? round(partialValue) : null,
      method,
    }, keyRef.current, t('mapActionFailed'));
    setBusy(false);
    if (failure) return setError(failure);
    onDone(t('finalizeDone'));
  }

  return (
    <Dialog open={note !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{t('finalizeTitle')} · {note?.documentNumber}</DialogTitle><DialogDescription>{note?.clientName} — {t('finalizeHint')}</DialogDescription></DialogHeader>
        <DialogBody className="grid gap-3">
          <div className="grid grid-cols-[minmax(0,1fr)_88px_96px] items-center gap-2 text-caption font-semibold text-subtle max-[520px]:hidden">
            <span>{t('orderProduct')}</span><span>{t('finalizeNotDelivered')}</span><span>{t('memoPrice')}</span>
          </div>
          {rows.map(({ line }) => (
            <div key={line.id} className="grid grid-cols-[minmax(0,1fr)_88px_96px] items-center gap-2 text-xs text-foreground max-[520px]:grid-cols-2">
              <span className="max-[520px]:col-span-full max-[520px]:text-sm">{line.name} <span className="text-subtle">× {line.quantity}</span></span>
              <Input type="number" min={0} max={line.quantity} step={1} placeholder="0" aria-label={`${t('shortMissing')}: ${line.name}`} value={missing[line.id] ?? ''} onChange={(event) => setMissing((current) => ({ ...current, [line.id]: event.target.value }))} />
              <Input type="number" min={0} step="0.01" aria-label={`${t('memoPrice')}: ${line.name}`} value={prices[line.id] ?? ''} onChange={(event) => setPrices((current) => ({ ...current, [line.id]: event.target.value }))} />
            </div>
          ))}
          {shortages.length > 0 && <Label className="grid gap-1 text-caption text-subtle">{t('shortReason')}<Textarea maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} /></Label>}
          <p className="m-0 text-xs font-bold text-foreground">{t('finalizeSubtotal')}: {formatMad(subtotal, locale)}</p>

          <fieldset className="grid gap-2 rounded-md border border-border p-3">
            <legend className="px-1 text-caption font-semibold text-subtle">{t('finalizePayment')}</legend>
            <div className="flex flex-wrap gap-1.5">
              {([['full', 'finalizePayFull'], ['partial', 'finalizePayPartial'], ['none', 'finalizePayNone']] as const).map(([mode, key]) => (
                <Button key={mode} type="button" size="sm" variant={payMode === mode ? 'primary' : 'secondary'} aria-pressed={payMode === mode} onClick={() => setPayMode(mode)}>{t(key)}</Button>
              ))}
            </div>
            {payMode !== 'none' && (
              <div className="grid gap-2 sm:grid-cols-2">
                {payMode === 'partial' && <Label className="grid gap-1 text-caption text-subtle">{t('amount')}<Input type="number" min={0} step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} /></Label>}
                <Label className="grid gap-1 text-caption text-subtle">{t('paymentMethod')}
                  <Select value={method} onValueChange={setMethod}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{METHODS.map((entry) => <SelectItem key={entry.value} value={entry.value}>{t(entry.key)}</SelectItem>)}</SelectContent>
                  </Select>
                </Label>
              </div>
            )}
            <p className="m-0 text-caption text-subtle">{t('finalizeTaxNote')}</p>
          </fieldset>
          {deliveredCount === 0 && <p className="m-0 text-xs text-destructive">{t('finalizeNothingDelivered')}</p>}
          {error && <p className="m-0 text-xs text-destructive" role="alert">{error}</p>}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>{t('close')}</Button>
          <Button type="button" variant="primary" disabled={!valid || busy} onClick={() => void submit()}>{busy ? t('saving') : t('finalizeSubmit')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
