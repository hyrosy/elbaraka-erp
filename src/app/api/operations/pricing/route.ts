import { NextRequest, NextResponse } from 'next/server';
import { isRecord, isUuid, readJsonBody } from '@/lib/api/operations';
import { costItems, loadItems, loadRecipes, loadTicks } from '@/lib/api/marketplace';
import { costBreakdown, loadClientPricing } from '@/lib/api/pricing';
import { AuthRequiredError, WorkspaceAccessError, getWorkspaceIdentity } from '@/lib/auth/identity';
import { getSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'private, no-store' };

function fail(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function authErrorResponse(error: unknown) {
  if (error instanceof AuthRequiredError) return fail('Sign-in required.', 401);
  if (error instanceof WorkspaceAccessError) return fail('Workspace access is not active.', 403);
  return fail('Pricing service is unavailable.', 503);
}

// Margin analysis for one product: cost breakdown from its recipe and, per client, the price
// they pay, what they were invoiced recently and the margin that leaves.
export async function GET(request: NextRequest) {
  try {
    const identity = await getWorkspaceIdentity();
    if (identity.role !== 'manager') return fail('Manager access required.', 403);
    const itemId = request.nextUrl.searchParams.get('itemId');
    if (!isUuid(itemId)) return fail('Choose a product.', 400);

    const supabase = await getSupabaseServerClient();
    const [items, ticks, recipes, size] = await Promise.all([
      loadItems(supabase, identity.workspaceId),
      loadTicks(supabase, identity.workspaceId),
      loadRecipes(supabase, identity.workspaceId),
      supabase.from('erp_product_sizes').select('sale_price_mad').eq('workspace_id', identity.workspaceId).eq('inventory_item_id', itemId).eq('is_active', true).limit(1).maybeSingle(),
    ]);
    if (size.error) return fail('Could not load the product price.', 503);
    const item = items.find((entry) => entry.id === itemId);
    if (!item) return fail('The product was not found.', 404);

    const itemCost = costItems(items, ticks, recipes);
    const cost = itemCost(itemId);
    const basePriceMad = Number(size.data?.sale_price_mad ?? 0);
    const breakdown = costBreakdown(itemId, items, recipes, itemCost);
    const pricing = await loadClientPricing(supabase, identity.workspaceId, itemId, basePriceMad, cost.unitCost);

    return NextResponse.json({
      item: { id: item.id, sku: item.sku, name: item.name },
      basePriceMad,
      costMad: cost.unitCost === null ? null : Math.round(cost.unitCost * 10_000) / 10_000,
      missing: cost.missing,
      components: breakdown.components,
      ...pricing,
    }, { headers: NO_STORE });
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const identity = await getWorkspaceIdentity();
    if (identity.role !== 'manager') return fail('Manager access required.', 403);
    const parsed = await readJsonBody(request);
    if (parsed.error) return fail(parsed.error, parsed.status ?? 400);
    const body = parsed.body;
    if (!isRecord(body) || body.action !== 'setClientPrice' || !isUuid(body.clientId) || !isUuid(body.itemId)
      || !(body.priceMad === null || (typeof body.priceMad === 'number' && Number.isFinite(body.priceMad) && body.priceMad >= 0))) {
      return fail('Invalid price update.', 400);
    }
    const supabase = await getSupabaseServerClient();
    const { error } = await supabase.rpc('erp_set_client_price', {
      p_client_id: body.clientId,
      p_item_id: body.itemId,
      p_price_mad: body.priceMad === null ? null : Math.round(body.priceMad * 100) / 100,
    });
    if (error) {
      if (error.code === '42501') return fail('You do not have permission for this action.', 403);
      if (error.code === 'P0002') return fail('The client or product was not found.', 404);
      if (error.code === 'P0001') return fail('Enter a price in dirhams with at most two decimals.', 400);
      return fail('The price could not be saved.', 503);
    }
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    return authErrorResponse(error);
  }
}
