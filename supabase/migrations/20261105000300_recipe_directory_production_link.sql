-- Recipe directory (reusable formulas), production planned for customer orders.
--
--  1. erp_recipe_templates: a directory of formulas that are not tied to an item yet.
--     A template can be applied to a blend or finished product, which creates a normal
--     draft recipe (versioning, approval and immutability stay with inventory_recipes).
--  2. erp_production_orders.for_order_ids: the sales orders a production batch was planned for.

-- ---------------------------------------------------------------- 1. recipe directory

create table if not exists public.erp_recipe_templates (
	id uuid primary key default gen_random_uuid(),
	workspace_id uuid not null references public.erp_workspaces(id) on delete restrict,
	name text not null check (char_length(btrim(name)) between 1 and 120),
	notes text not null default '' check (char_length(notes) <= 500),
	output_quantity numeric(18, 3) not null check (output_quantity > 0),
	output_unit text not null check (output_unit in ('g', 'each')),
	created_by uuid references auth.users(id) on delete set null,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now()
);
create unique index if not exists erp_recipe_templates_name_idx
	on public.erp_recipe_templates (workspace_id, lower(btrim(name)));

create table if not exists public.erp_recipe_template_components (
	template_id uuid not null references public.erp_recipe_templates(id) on delete cascade,
	input_item_id uuid not null references public.inventory_items(id) on delete restrict,
	workspace_id uuid not null references public.erp_workspaces(id) on delete restrict,
	quantity numeric(18, 3) not null check (quantity > 0),
	primary key (template_id, input_item_id)
);

do $$
declare
	table_name text;
begin
	foreach table_name in array array['erp_recipe_templates', 'erp_recipe_template_components'] loop
		execute format('alter table public.%I enable row level security', table_name);
		execute format('revoke all privileges on table public.%I from anon, authenticated', table_name);
		execute format('grant select on table public.%I to authenticated', table_name);
		execute format('drop policy if exists "staff read" on public.%I', table_name);
		execute format(
			'create policy "staff read" on public.%I for select to authenticated using (workspace_id in (select m.workspace_id from public.erp_workspace_memberships m where m.user_id = (select auth.uid()) and m.is_active and m.role_code in (''manager'', ''purchasing'')))',
			table_name
		);
	end loop;
end;
$$;

create or replace function public.erp_save_recipe_template(
	p_template_id uuid,
	p_name text,
	p_notes text,
	p_output_quantity numeric,
	p_output_unit text,
	p_components jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_workspace_id uuid;
	v_user_id uuid;
	v_id uuid;
	v_component jsonb;
	v_input uuid;
	v_qty numeric;
	v_seen uuid[] := array[]::uuid[];
begin
	select r.workspace_id, r.user_id into v_workspace_id, v_user_id
	from erp_private.erp_require_workspace_role(array['manager', 'purchasing']) r;

	if char_length(btrim(coalesce(p_name, ''))) not between 1 and 120 or char_length(coalesce(p_notes, '')) > 500 then
		raise exception 'invalid_template' using errcode = 'P0001';
	end if;
	if p_output_quantity is null or p_output_quantity <= 0 or p_output_quantity > 1000000 or p_output_quantity <> round(p_output_quantity, 3) then
		raise exception 'invalid_output_quantity' using errcode = 'P0001';
	end if;
	if p_output_unit is null or p_output_unit not in ('g', 'each') then
		raise exception 'invalid_template' using errcode = 'P0001';
	end if;
	if p_components is null or jsonb_typeof(p_components) <> 'array' or jsonb_array_length(p_components) not between 1 and 50 then
		raise exception 'invalid_recipe_components' using errcode = 'P0001';
	end if;

	if p_template_id is null then
		v_id := gen_random_uuid();
		begin
			insert into public.erp_recipe_templates (id, workspace_id, name, notes, output_quantity, output_unit, created_by)
			values (v_id, v_workspace_id, btrim(p_name), coalesce(p_notes, ''), p_output_quantity, p_output_unit, v_user_id);
		exception when unique_violation then
			raise exception 'template_name_taken' using errcode = 'P0001';
		end;
	else
		v_id := p_template_id;
		begin
			update public.erp_recipe_templates
			set name = btrim(p_name), notes = coalesce(p_notes, ''), output_quantity = p_output_quantity,
				output_unit = p_output_unit, updated_at = now()
			where id = v_id and workspace_id = v_workspace_id;
		exception when unique_violation then
			raise exception 'template_name_taken' using errcode = 'P0001';
		end;
		if not found then
			raise exception 'template_not_found' using errcode = 'P0002';
		end if;
		delete from public.erp_recipe_template_components where template_id = v_id;
	end if;

	for v_component in select * from jsonb_array_elements(p_components) loop
		if jsonb_typeof(v_component) <> 'object'
			or (v_component->>'itemId') is null
			or (v_component->>'itemId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
			or (v_component->>'quantity') is null
			or (v_component->>'quantity') !~ '^[0-9]{1,9}(\.[0-9]{1,3})?$' then
			raise exception 'invalid_recipe_components' using errcode = 'P0001';
		end if;
		v_input := (v_component->>'itemId')::uuid;
		v_qty := (v_component->>'quantity')::numeric;
		if v_qty <= 0 or v_input = any(v_seen) then
			raise exception 'invalid_recipe_components' using errcode = 'P0001';
		end if;
		if not exists (
			select 1 from public.inventory_items i
			where i.id = v_input and i.workspace_id = v_workspace_id and i.is_active
				and i.item_type in ('raw_material', 'packaging', 'label', 'blend')
		) then
			raise exception 'component_item_not_found' using errcode = 'P0002';
		end if;
		v_seen := v_seen || v_input;
		insert into public.erp_recipe_template_components (template_id, input_item_id, workspace_id, quantity)
		values (v_id, v_input, v_workspace_id, v_qty);
	end loop;

	return v_id;
end;
$$;

create or replace function public.erp_delete_recipe_template(p_template_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_workspace_id uuid;
begin
	select r.workspace_id into v_workspace_id
	from erp_private.erp_require_workspace_role(array['manager', 'purchasing']) r;
	delete from public.erp_recipe_templates where id = p_template_id and workspace_id = v_workspace_id;
	if not found then
		raise exception 'template_not_found' using errcode = 'P0002';
	end if;
end;
$$;

-- Turns a directory formula into a draft recipe for a blend or finished product.
create or replace function public.erp_apply_recipe_template(p_template_id uuid, p_output_item_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_workspace_id uuid;
	v_template record;
	v_unit text;
	v_components jsonb;
begin
	select r.workspace_id into v_workspace_id
	from erp_private.erp_require_workspace_role(array['manager', 'purchasing']) r;

	select t.output_quantity, t.output_unit into v_template
	from public.erp_recipe_templates t where t.id = p_template_id and t.workspace_id = v_workspace_id;
	if not found then
		raise exception 'template_not_found' using errcode = 'P0002';
	end if;

	select i.base_unit into v_unit from public.inventory_items i
	where i.id = p_output_item_id and i.workspace_id = v_workspace_id and i.is_active
		and i.item_type in ('blend', 'finished_good');
	if not found then
		raise exception 'output_item_not_found' using errcode = 'P0002';
	end if;
	if v_unit <> v_template.output_unit then
		raise exception 'template_unit_mismatch' using errcode = 'P0001';
	end if;

	select jsonb_agg(jsonb_build_object('itemId', c.input_item_id, 'quantity', c.quantity::text))
	into v_components
	from public.erp_recipe_template_components c where c.template_id = p_template_id;

	return public.erp_save_recipe_draft(null, p_output_item_id, v_template.output_quantity, v_components);
end;
$$;

-- ---------------------------------------------------------------- 2. production planned for orders

alter table public.erp_production_orders
	add column if not exists for_order_ids uuid[] not null default '{}';

create or replace function public.erp_plan_production_for_orders(
	p_output_item_id uuid,
	p_target_quantity numeric,
	p_order_ids uuid[],
	p_idempotency_key uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_workspace_id uuid;
	v_id uuid;
	v_orders uuid[];
begin
	select r.workspace_id into v_workspace_id
	from erp_private.erp_require_workspace_role(array['manager', 'purchasing']) r;

	v_id := public.erp_create_production_order(p_output_item_id, p_target_quantity, p_idempotency_key);

	select coalesce(array_agg(o.id), '{}') into v_orders
	from public.erp_sales_orders o
	where o.workspace_id = v_workspace_id and o.id = any (coalesce(p_order_ids, '{}'));

	update public.erp_production_orders set for_order_ids = v_orders where id = v_id and workspace_id = v_workspace_id;
	return v_id;
end;
$$;

revoke all on function public.erp_save_recipe_template(uuid, text, text, numeric, text, jsonb) from public, anon, authenticated;
revoke all on function public.erp_delete_recipe_template(uuid) from public, anon, authenticated;
revoke all on function public.erp_apply_recipe_template(uuid, uuid) from public, anon, authenticated;
revoke all on function public.erp_plan_production_for_orders(uuid, numeric, uuid[], uuid) from public, anon, authenticated;
grant execute on function public.erp_save_recipe_template(uuid, text, text, numeric, text, jsonb) to authenticated;
grant execute on function public.erp_delete_recipe_template(uuid) to authenticated;
grant execute on function public.erp_apply_recipe_template(uuid, uuid) to authenticated;
grant execute on function public.erp_plan_production_for_orders(uuid, numeric, uuid[], uuid) to authenticated;
