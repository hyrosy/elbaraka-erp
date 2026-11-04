'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useLocale } from './LocaleContext';

type Item = { id: string; sku: string; name: string; type: string; unit: string };
type Template = {
  id: string; name: string; notes: string; outputQuantity: number; outputUnit: 'g' | 'each';
  components: { itemId: string; quantity: number }[];
};
type Line = { key: string; itemId: string; quantity: string };
type Editor = { templateId: string | null; name: string; notes: string; outputQuantity: string; outputUnit: 'g' | 'each'; lines: Line[] };

const COMPONENT_TYPES = ['raw_material', 'packaging', 'label', 'blend'];
const OUTPUT_TYPES = ['blend', 'finished_good'];
const newLine = (itemId = '', quantity = ''): Line => ({ key: crypto.randomUUID(), itemId, quantity });

// A directory of reusable formulas. A formula is not tied to an item: apply it to a blend or
// a packed product to start that item's recipe as a draft.
export function RecipeDirectory({ items, onApplied }: { items: Item[]; onApplied: () => void }) {
  const { t } = useLocale();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [useTarget, setUseTarget] = useState<Template | null>(null);
  const [outputItemId, setOutputItemId] = useState('');

  const itemById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const inputs = useMemo(() => items.filter((item) => COMPONENT_TYPES.includes(item.type)), [items]);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/operations/recipe-templates', { cache: 'no-store' });
      if (!response.ok) throw new Error('load');
      setTemplates(((await response.json()) as { templates: Template[] }).templates);
    } catch {
      setMessage({ tone: 'error', text: t('mapLoadError') });
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  async function post(body: Record<string, unknown>, okText: string): Promise<boolean> {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch('/api/operations/recipe-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) {
        setMessage({ tone: 'error', text: result.error ?? t('mapActionFailed') });
        return false;
      }
      setMessage({ tone: 'ok', text: okText });
      await load();
      return true;
    } catch {
      setMessage({ tone: 'error', text: t('mapActionFailed') });
      return false;
    } finally {
      setBusy(false);
    }
  }

  const filled = editor?.lines.filter((line) => line.itemId && line.quantity !== '') ?? [];
  const yieldValue = Number(editor?.outputQuantity);
  const editorValid = editor !== null && editor.name.trim() !== '' && Number.isFinite(yieldValue) && yieldValue > 0
    && filled.length > 0 && filled.every((line) => Number(line.quantity) > 0)
    && new Set(filled.map((line) => line.itemId)).size === filled.length;

  const targets = useTarget ? items.filter((item) => OUTPUT_TYPES.includes(item.type) && item.unit === useTarget.outputUnit) : [];

  return (
    <section className="grid gap-3 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h3 className="m-0 text-sm font-bold text-foreground">{t('recipeDirectory')}</h3><p className="m-0 mt-1 text-xs text-subtle">{t('recipeDirectoryHint')}</p></div>
        <Button type="button" variant="secondary" size="sm" onClick={() => setEditor({ templateId: null, name: '', notes: '', outputQuantity: '', outputUnit: 'g', lines: [newLine()] })}><Plus size={14} />{t('recipeTemplateNew')}</Button>
      </div>
      {message && <p className={`m-0 rounded-md border p-2 text-xs ${message.tone === 'ok' ? 'border-success bg-secondary text-success' : 'border-destructive bg-destructive-soft text-destructive'}`} role={message.tone === 'ok' ? 'status' : 'alert'}>{message.text}</p>}
      {!loading && templates.length === 0 && <p className="m-0 text-xs text-subtle">{t('recipeTemplateEmpty')}</p>}
      <div className="grid gap-2">
        {templates.map((template) => (
          <article key={template.id} className="grid gap-2 rounded-md border border-border p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-sm">{template.name}</strong>
              <span className="flex flex-wrap items-center gap-1.5">
                <Badge variant="secondary">{t('recipeTemplateYield')} {template.outputQuantity} {template.outputUnit === 'g' ? 'g' : t('each')}</Badge>
                <Button type="button" size="sm" variant="primary" onClick={() => { setOutputItemId(''); setUseTarget(template); }}>{t('recipeTemplateUse')}</Button>
                <Button type="button" size="sm" variant="secondary" onClick={() => setEditor({ templateId: template.id, name: template.name, notes: template.notes, outputQuantity: String(template.outputQuantity), outputUnit: template.outputUnit, lines: template.components.map((component) => newLine(component.itemId, String(component.quantity))) })}>{t('catEdit')}</Button>
                <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void post({ action: 'delete', templateId: template.id }, t('recipeTemplateDeleted'))}>{t('deleteDraft')}</Button>
              </span>
            </div>
            {template.notes && <p className="m-0 text-subtle">{template.notes}</p>}
            <div className="flex flex-wrap gap-1.5">
              {template.components.map((component) => {
                const item = itemById.get(component.itemId);
                return <span key={component.itemId} className="rounded-full border border-border bg-surface px-2 py-1 text-micro text-muted-foreground">{component.quantity} {item?.unit === 'g' ? 'g' : '×'} {item?.name ?? '?'}</span>;
              })}
            </div>
          </article>
        ))}
      </div>

      <Dialog open={editor !== null} onOpenChange={(open) => { if (!open) setEditor(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader><DialogTitle>{t('recipeDirectory')}</DialogTitle><DialogDescription>{t('recipeDirectoryHint')}</DialogDescription></DialogHeader>
          {editor && (
            <DialogBody className="grid gap-3">
              <Label className="grid gap-1 text-caption text-subtle">{t('recipeTemplateName')}<Input maxLength={120} value={editor.name} onChange={(event) => setEditor({ ...editor, name: event.target.value })} /></Label>
              <div className="grid grid-cols-2 gap-2">
                <Label className="grid gap-1 text-caption text-subtle">{t('recipeTemplateYield')}<Input type="number" min={0} step="0.001" value={editor.outputQuantity} onChange={(event) => setEditor({ ...editor, outputQuantity: event.target.value })} /></Label>
                <Label className="grid gap-1 text-caption text-subtle">{t('type')}
                  <Select value={editor.outputUnit} onValueChange={(value) => setEditor({ ...editor, outputUnit: value === 'each' ? 'each' : 'g' })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="g">g</SelectItem><SelectItem value="each">{t('each')}</SelectItem></SelectContent>
                  </Select>
                </Label>
              </div>
              {editor.lines.map((line) => (
                <div key={line.key} className="grid grid-cols-[1fr_100px_auto] items-center gap-2">
                  <Select value={line.itemId} onValueChange={(value) => setEditor({ ...editor, lines: editor.lines.map((entry) => (entry.key === line.key ? { ...entry, itemId: value } : entry)) })}>
                    <SelectTrigger aria-label={t('recipeComponentSelect')}><SelectValue placeholder={t('recipeComponentSelect')} /></SelectTrigger>
                    <SelectContent>{inputs.map((item) => <SelectItem key={item.id} value={item.id}>{item.name} ({item.unit === 'g' ? 'g' : t('each')})</SelectItem>)}</SelectContent>
                  </Select>
                  <Input type="number" min={0} step="0.001" aria-label={t('quantity')} value={line.quantity} onChange={(event) => setEditor({ ...editor, lines: editor.lines.map((entry) => (entry.key === line.key ? { ...entry, quantity: event.target.value } : entry)) })} />
                  <Button type="button" variant="ghost" size="icon" aria-label={t('removeLine')} disabled={editor.lines.length === 1} onClick={() => setEditor({ ...editor, lines: editor.lines.filter((entry) => entry.key !== line.key) })}><Trash2 size={16} /></Button>
                </div>
              ))}
              <Button type="button" variant="secondary" size="sm" className="justify-self-start" onClick={() => setEditor({ ...editor, lines: [...editor.lines, newLine()] })}><Plus size={14} />{t('addLine')}</Button>
              <Label className="grid gap-1 text-caption text-subtle">{t('recipeTemplateNotes')}<Textarea maxLength={500} value={editor.notes} onChange={(event) => setEditor({ ...editor, notes: event.target.value })} /></Label>
            </DialogBody>
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setEditor(null)}>{t('cancel')}</Button>
            <Button type="button" variant="primary" disabled={!editorValid || busy} onClick={() => {
              if (!editor) return;
              void post({
                action: 'save', templateId: editor.templateId, name: editor.name, notes: editor.notes,
                outputQuantity: yieldValue, outputUnit: editor.outputUnit,
                components: filled.map((line) => ({ itemId: line.itemId, quantity: Number(line.quantity) })),
              }, t('recipeTemplateSaved')).then((ok) => { if (ok) setEditor(null); });
            }}>{t('catSave')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={useTarget !== null} onOpenChange={(open) => { if (!open) setUseTarget(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{useTarget?.name}</DialogTitle><DialogDescription>{t('recipeTemplateChooseItem')}</DialogDescription></DialogHeader>
          <DialogBody>
            <Select value={outputItemId} onValueChange={setOutputItemId}>
              <SelectTrigger aria-label={t('recipeTemplateChooseItem')}><SelectValue placeholder={t('recipeTemplateChooseItem')} /></SelectTrigger>
              <SelectContent>{targets.map((item) => <SelectItem key={item.id} value={item.id}>{item.name} · {item.sku}</SelectItem>)}</SelectContent>
            </Select>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setUseTarget(null)}>{t('cancel')}</Button>
            <Button type="button" variant="primary" disabled={!outputItemId || busy} onClick={() => {
              if (!useTarget) return;
              void post({ action: 'apply', templateId: useTarget.id, outputItemId }, t('recipeTemplateUsed')).then((ok) => { if (ok) { setUseTarget(null); onApplied(); } });
            }}>{t('recipeTemplateUse')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
