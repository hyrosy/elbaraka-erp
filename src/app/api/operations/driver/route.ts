import { NextRequest, NextResponse } from 'next/server';
import { isRecord, isUuid, readJsonBody } from '@/lib/api/operations';
import { loadOrderProducts } from '@/lib/api/stockAvailability';
import { AuthRequiredError, WorkspaceAccessError, getWorkspaceIdentity } from '@/lib/auth/identity';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';
import { getSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const METHODS = ['cash', 'bank_transfer', 'card', 'cheque', 'other'];

function fail(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function authErrorResponse(error: unknown) {
  if (error instanceof AuthRequiredError) return fail('Sign-in required.', 401);
  if (error instanceof WorkspaceAccessError) return fail('Workspace access is not active.', 403);
  return fail('Driver service is unavailable.', 503);
}

const RPC_MESSAGES: Record<string, string> = {
  insufficient_stock: 'There is not enough stock for this memo.',
  price_required: 'A product has no price. Enter one.',
  invalid_order_lines: 'Check the products, quantities and prices.',
  duplicate_order_item: 'Each product can appear only once. Increase its quantity instead.',
  client_not_found: 'The client was not found.',
  item_not_found: 'A selected product was not found.',
  invalid_price: 'Enter a price in dirhams with at most two decimals.',
  delivery_note_locked: 'This delivery is closed and its prices can no longer change.',
  delivery_note_not_dispatched: 'This delivery is not out for delivery.',
  invalid_shortages: 'Check the missing quantities. They cannot exceed what is on the note.',
  shortage_reason_required: 'Enter why items were not delivered.',
  all_items_short: 'Nothing was delivered. Mark the delivery as failed instead.',
  invalid_payment_amount: 'Enter an amount in dirhams with at most two decimals.',
  invalid_payment_method: 'Choose a valid payment method.',
  payment_exceeds_balance: 'The payment is more than the invoice total.',
  invalid_tax_rate: 'Tax rate must be between 0 and 100.',
  invoice_already_issued: 'This delivery already has an invoice.',
};

function rpcErrorResponse(error: { code?: string; message?: string; details?: string } | null) {
  if (error?.code === '42501') return fail('You do not have permission for this action.', 403);
  if (error?.code === 'P0002') return fail(RPC_MESSAGES[error.message ?? ''] ?? 'The requested record was not found.', 404);
  if (error?.code === '23505') return fail('A record with the same identifier already exists.', 409);
  if (error?.code === 'P0001' || error?.code?.startsWith('22')) {
    const body: { error: string; shortages?: unknown } = { error: RPC_MESSAGES[error.message ?? ''] ?? 'The details are invalid.' };
    if (error.message === 'insufficient_stock' && error.details) {
      try {
        body.shortages = JSON.parse(error.details) as unknown;
      } catch {
        // details are informational only
      }
    }
    return NextResponse.json(body, { status: 400 });
  }
  if (error?.code) console.error('Driver transaction failed', { code: error.code });
  return fail('The transaction could not be completed.', 503);
}

// Catalogue for writing a memo: active clients, sellable products with live stock, and the
// prices this client paid before (latest invoiced or manually set price per product).
export async function GET(request: NextRequest) {
  try {
    const identity = await getWorkspaceIdentity();
    if (identity.role !== 'manager' && identity.role !== 'delivery') return fail('Delivery access required.', 403);
    const clientId = request.nextUrl.searchParams.get('clientId');
    if (clientId !== null && !isUuid(clientId)) return fail('Invalid client.', 400);

    const admin = getSupabaseAdminClient();
    const [clientsResult, productsResult, pricesResult] = await Promise.all([
      admin.from('erp_clients')
        .select('id, name, city, phone, default_driver_id')
        .eq('workspace_id', identity.workspaceId)
        .eq('is_active', true)
        .order('name')
        .limit(1000),
      loadOrderProducts(admin, identity.workspaceId).then((data) => ({ data, error: null })).catch(() => ({ data: [], error: true })),
      clientId
        ? admin.from('erp_client_prices').select('item_id, price_mad, updated_at').eq('workspace_id', identity.workspaceId).eq('client_id', clientId)
        : Promise.resolve({ data: [] as { item_id: string; price_mad: number | string; updated_at: string }[], error: null }),
    ]);
    if (clientsResult.error || productsResult.error || pricesResult.error) return fail('Could not load the memo data.', 503);

    const prices = new Map((pricesResult.data ?? []).map((row) => [row.item_id, Number(row.price_mad)]));
    const products = productsResult.data
      .filter((product) => product.itemId)
      .map((product) => ({
        itemId: product.itemId as string,
        sku: product.sku,
        name: product.name,
        listPriceMad: product.priceMad,
        clientPriceMad: prices.get(product.itemId as string) ?? null,
        available: product.available,
      }));

    return NextResponse.json({
      clients: (clientsResult.data ?? []).map((client) => ({
        id: client.id,
        name: client.name,
        city: client.city,
        phone: client.phone,
        mine: client.default_driver_id === identity.userId,
      })),
      products,
    }, { headers: NO_STORE });
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const identity = await getWorkspaceIdentity();
    if (identity.role !== 'manager' && identity.role !== 'delivery') return fail('Delivery access required.', 403);

    const parsed = await readJsonBody(request);
    if (parsed.error) return fail(parsed.error, parsed.status ?? 400);
    const body = parsed.body;
    if (!isRecord(body) || typeof body.action !== 'string' || !isUuid(body.idempotencyKey)) return fail('Invalid request.', 400);
    const supabase = await getSupabaseServerClient();

    if (body.action === 'memo') {
      const lines = body.lines;
      const valid = isUuid(body.clientId) && Array.isArray(lines) && lines.length >= 1 && lines.length <= 100
        && lines.every((line) => isRecord(line) && isUuid(line.itemId) && Number.isInteger(line.quantity) && (line.quantity as number) > 0
          && (line.unitPriceMad === undefined || line.unitPriceMad === null || (typeof line.unitPriceMad === 'number' && line.unitPriceMad >= 0)));
      if (!valid) return fail('Choose a client and at least one product with a quantity.', 400);
      const { data, error } = await supabase.rpc('erp_create_memo_delivery', {
        p_client_id: body.clientId,
        p_lines: (lines as Record<string, unknown>[]).map((line) => ({ itemId: line.itemId, quantity: line.quantity, unitPriceMad: line.unitPriceMad ?? null })),
        p_idempotency_key: body.idempotencyKey,
      });
      if (error) return rpcErrorResponse(error);
      return NextResponse.json({ deliveryNoteId: data }, { status: 201, headers: NO_STORE });
    }

    if (body.action === 'setPrice') {
      if (!isUuid(body.lineId) || typeof body.priceMad !== 'number') return fail('Invalid price.', 400);
      const { error } = await supabase.rpc('erp_set_delivery_line_price', { p_line_id: body.lineId, p_price_mad: body.priceMad });
      if (error) return rpcErrorResponse(error);
      return NextResponse.json({ ok: true }, { headers: NO_STORE });
    }

    if (body.action === 'finalize') {
      if (!isUuid(body.noteId)) return fail('Invalid delivery.', 400);
      let shortages: { lineId: string; quantity: number }[] | null = null;
      if (Array.isArray(body.shortages) && body.shortages.length > 0) {
        const entries = body.shortages;
        const valid = entries.length <= 100 && entries.every((entry) => isRecord(entry) && isUuid(entry.lineId) && Number.isInteger(entry.quantity) && (entry.quantity as number) > 0);
        if (!valid || typeof body.reason !== 'string' || body.reason.trim() === '') return fail('Check the missing quantities and enter a reason.', 400);
        shortages = (entries as Record<string, unknown>[]).map((entry) => ({ lineId: entry.lineId as string, quantity: entry.quantity as number }));
      }
      const method = typeof body.method === 'string' && METHODS.includes(body.method) ? body.method : 'cash';
      const paid = typeof body.paidAmountMad === 'number' && body.paidAmountMad > 0 ? body.paidAmountMad : null;
      const taxRate = typeof body.taxRatePercent === 'number' ? body.taxRatePercent : null;
      const { data, error } = await supabase.rpc('erp_finalize_delivery', {
        p_note_id: body.noteId,
        p_shortages: shortages,
        p_reason: typeof body.reason === 'string' ? body.reason.slice(0, 300) : null,
        p_tax_rate_percent: taxRate,
        p_paid_amount_mad: paid,
        p_pay_in_full: body.payInFull === true,
        p_method: method,
        p_idempotency_key: body.idempotencyKey,
      });
      if (error) return rpcErrorResponse(error);
      return NextResponse.json(data, { status: 201, headers: NO_STORE });
    }

    return fail('Unknown action.', 400);
  } catch (error) {
    return authErrorResponse(error);
  }
}
