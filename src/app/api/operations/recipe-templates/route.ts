import { NextRequest, NextResponse } from 'next/server';
import { isRecord, isUuid, readJsonBody } from '@/lib/api/operations';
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
  return fail('Recipe directory is unavailable.', 503);
}

const RPC_MESSAGES: Record<string, string> = {
  invalid_template: 'Check the formula name, notes and unit.',
  invalid_output_quantity: 'Enter a quantity above zero with at most three decimals.',
  invalid_recipe_components: 'Add at least one component with a quantity, each only once.',
  component_item_not_found: 'A component is not an active ingredient, packaging item, label or blend.',
  template_name_taken: 'A formula with this name already exists.',
  template_not_found: 'The formula was not found.',
  output_item_not_found: 'Choose an active blend or finished product.',
  template_unit_mismatch: 'This formula is in a different unit than the chosen item (grams vs each).',
  draft_already_exists: 'This item already has a draft recipe. Edit or delete it first.',
};

function rpcErrorResponse(error: { code?: string; message?: string } | null) {
  if (error?.code === '42501') return fail('You do not have permission for this action.', 403);
  if (error?.code === 'P0002') return fail(RPC_MESSAGES[error.message ?? ''] ?? 'The requested record was not found.', 404);
  if (error?.code === 'P0001') return fail(RPC_MESSAGES[error.message ?? ''] ?? 'The formula details are invalid.', 400);
  if (error?.code) console.error('Recipe directory transaction failed', { code: error.code });
  return fail('The formula could not be saved.', 503);
}

export async function GET() {
  try {
    const identity = await getWorkspaceIdentity();
    if (identity.role !== 'manager' && identity.role !== 'purchasing') return fail('Recipe access required.', 403);
    const supabase = await getSupabaseServerClient();
    const { data, error } = await supabase
      .from('erp_recipe_templates')
      .select('id, name, notes, output_quantity, output_unit, updated_at, erp_recipe_template_components(input_item_id, quantity)')
      .eq('workspace_id', identity.workspaceId)
      .order('name')
      .limit(500);
    if (error) return fail('Could not load the recipe directory.', 503);
    const templates = (data ?? []).map((row) => ({
      id: row.id,
      name: row.name,
      notes: row.notes,
      outputQuantity: Number(row.output_quantity),
      outputUnit: row.output_unit as 'g' | 'each',
      components: (row.erp_recipe_template_components ?? []).map((component) => ({ itemId: component.input_item_id, quantity: Number(component.quantity) })),
    }));
    return NextResponse.json({ templates }, { headers: NO_STORE });
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const identity = await getWorkspaceIdentity();
    if (identity.role !== 'manager' && identity.role !== 'purchasing') return fail('Recipe access required.', 403);
    const parsed = await readJsonBody(request);
    if (parsed.error) return fail(parsed.error, parsed.status ?? 400);
    const body = parsed.body;
    if (!isRecord(body) || typeof body.action !== 'string') return fail('Invalid request.', 400);
    const supabase = await getSupabaseServerClient();

    if (body.action === 'save') {
      const components = body.components;
      const valid = typeof body.name === 'string' && body.name.trim().length >= 1 && body.name.trim().length <= 120
        && (body.notes === undefined || (typeof body.notes === 'string' && body.notes.length <= 500))
        && typeof body.outputQuantity === 'number' && (body.outputUnit === 'g' || body.outputUnit === 'each')
        && (body.templateId === null || body.templateId === undefined || isUuid(body.templateId))
        && Array.isArray(components) && components.length >= 1 && components.length <= 50
        && components.every((component) => isRecord(component) && isUuid(component.itemId) && typeof component.quantity === 'number' && component.quantity > 0);
      if (!valid) return fail('Check the formula name, yield and components.', 400);
      const { data, error } = await supabase.rpc('erp_save_recipe_template', {
        p_template_id: body.templateId ?? null,
        p_name: (body.name as string).trim(),
        p_notes: typeof body.notes === 'string' ? body.notes : '',
        p_output_quantity: body.outputQuantity,
        p_output_unit: body.outputUnit,
        p_components: (components as Record<string, unknown>[]).map((component) => ({ itemId: component.itemId, quantity: String(component.quantity) })),
      });
      if (error) return rpcErrorResponse(error);
      return NextResponse.json({ templateId: data }, { status: 201, headers: NO_STORE });
    }

    if (body.action === 'delete') {
      if (!isUuid(body.templateId)) return fail('Invalid formula.', 400);
      const { error } = await supabase.rpc('erp_delete_recipe_template', { p_template_id: body.templateId });
      if (error) return rpcErrorResponse(error);
      return NextResponse.json({ ok: true }, { headers: NO_STORE });
    }

    if (body.action === 'apply') {
      if (!isUuid(body.templateId) || !isUuid(body.outputItemId)) return fail('Choose a formula and an item.', 400);
      const { data, error } = await supabase.rpc('erp_apply_recipe_template', { p_template_id: body.templateId, p_output_item_id: body.outputItemId });
      if (error) return rpcErrorResponse(error);
      return NextResponse.json({ recipeId: data }, { status: 201, headers: NO_STORE });
    }

    return fail('Unknown action.', 400);
  } catch (error) {
    return authErrorResponse(error);
  }
}
