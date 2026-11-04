import type { getSupabaseServerClient } from '@/lib/supabase/server';
import { type ItemCost, type ItemInfo, type RecipeRow, unitFactor } from './marketplace';

type Db = Awaited<ReturnType<typeof getSupabaseServerClient>>;

const DAY = 86_400_000;
const num = (value: unknown) => Number(value ?? 0) || 0;
const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;

export type CostComponent = {
  itemId: string; sku: string; name: string; type: string; unit: string;
  quantity: number; unitCostMad: number | null; lineCostMad: number | null; sharePct: number | null;
};

// What one unit of an item costs, line by line, from its approved recipe.
export function costBreakdown(
  itemId: string,
  items: ItemInfo[],
  recipes: Map<string, RecipeRow>,
  itemCost: (id: string) => ItemCost,
): { components: CostComponent[]; recipeOutput: number | null } {
  const recipe = recipes.get(itemId);
  if (!recipe || recipe.components.length === 0) return { components: [], recipeOutput: null };
  const info = new Map(items.map((item) => [item.id, item]));
  const lines = recipe.components.map((component) => {
    const item = info.get(component.itemId);
    const unitCost = itemCost(component.itemId).unitCost;
    const quantity = component.quantity / recipe.outputQuantity;
    const lineCost = unitCost === null ? null : unitCost * quantity;
    return { component, item, unitCost, quantity, lineCost };
  });
  const total = lines.reduce((sum, line) => sum + (line.lineCost ?? 0), 0);
  return {
    recipeOutput: recipe.outputQuantity,
    components: lines.map(({ component, item, unitCost, quantity, lineCost }) => ({
      itemId: component.itemId,
      sku: item?.sku ?? '',
      name: item?.name ?? '',
      type: item?.type ?? '',
      unit: item ? (unitFactor(item.baseUnit) === 1000 ? 'g' : 'each') : '',
      quantity: round(quantity, 4),
      unitCostMad: unitCost === null ? null : round(unitCost, 5),
      lineCostMad: lineCost === null ? null : round(lineCost, 4),
      sharePct: lineCost === null || total <= 0 ? null : round((lineCost / total) * 100, 1),
    })),
  };
}

export type ClientPriceRow = {
  clientId: string; name: string; city: string;
  priceMad: number | null; source: 'invoice' | 'manual' | null; updatedAt: string | null;
  effectivePriceMad: number; marginMad: number | null; marginPct: number | null; deltaToBasePct: number | null;
  soldQty: number; avgInvoicedMad: number | null;
};

// Every active client with their own price (if any), what they actually paid over the last
// `days`, and the margin each price leaves over cost.
export async function loadClientPricing(
  supabase: Db,
  workspaceId: string,
  itemId: string,
  basePriceMad: number,
  unitCost: number | null,
  days = 90,
) {
  const since = new Date(Date.now() - days * DAY).toISOString();
  const [clients, prices, lines] = await Promise.all([
    supabase.from('erp_clients').select('id, name, city').eq('workspace_id', workspaceId).eq('is_active', true).order('name').limit(2000),
    supabase.from('erp_client_prices').select('client_id, price_mad, source, updated_at').eq('workspace_id', workspaceId).eq('item_id', itemId).limit(5000),
    supabase.from('erp_delivery_note_lines')
      .select('quantity, unit_price_mad, erp_delivery_notes!inner(client_id, status, delivered_at)')
      .eq('workspace_id', workspaceId).eq('item_id', itemId).eq('erp_delivery_notes.status', 'delivered')
      .gte('erp_delivery_notes.delivered_at', since).limit(10_000),
  ]);
  if (clients.error || prices.error || lines.error) throw new Error('pricing_unavailable');

  const priceByClient = new Map((prices.data ?? []).map((row) => [row.client_id, row]));
  const sold = new Map<string, { qty: number; revenue: number }>();
  const all: number[] = [];
  let totalQty = 0;
  let totalRevenue = 0;
  for (const line of lines.data ?? []) {
    const note = (Array.isArray(line.erp_delivery_notes) ? line.erp_delivery_notes[0] : line.erp_delivery_notes) as { client_id: string } | null;
    if (!note) continue;
    const qty = num(line.quantity);
    const price = num(line.unit_price_mad);
    const entry = sold.get(note.client_id) ?? { qty: 0, revenue: 0 };
    entry.qty += qty;
    entry.revenue += qty * price;
    sold.set(note.client_id, entry);
    totalQty += qty;
    totalRevenue += qty * price;
    all.push(price);
  }

  const margin = (price: number) => {
    if (unitCost === null) return { marginMad: null, marginPct: null };
    const marginMad = round(price - unitCost);
    return { marginMad, marginPct: price > 0 ? round((marginMad / price) * 100, 1) : null };
  };

  const rows: ClientPriceRow[] = (clients.data ?? []).map((client) => {
    const own = priceByClient.get(client.id);
    const effective = own ? num(own.price_mad) : basePriceMad;
    const history = sold.get(client.id);
    return {
      clientId: client.id, name: client.name, city: client.city,
      priceMad: own ? num(own.price_mad) : null,
      source: own ? (own.source as 'invoice' | 'manual') : null,
      updatedAt: own?.updated_at ?? null,
      effectivePriceMad: effective,
      ...margin(effective),
      deltaToBasePct: basePriceMad > 0 ? round(((effective - basePriceMad) / basePriceMad) * 100, 1) : null,
      soldQty: history?.qty ?? 0,
      avgInvoicedMad: history && history.qty > 0 ? round(history.revenue / history.qty) : null,
    };
  });

  return {
    days,
    clients: rows,
    stats: {
      soldQty: totalQty,
      revenueMad: round(totalRevenue),
      minInvoicedMad: all.length ? round(Math.min(...all)) : null,
      maxInvoicedMad: all.length ? round(Math.max(...all)) : null,
      avgInvoicedMad: totalQty > 0 ? round(totalRevenue / totalQty) : null,
    },
  };
}
