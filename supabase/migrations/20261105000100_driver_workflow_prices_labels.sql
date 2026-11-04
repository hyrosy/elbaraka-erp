-- Driver workflow, per-client prices, label materials and EAN codes.
--
--  1. 'label' material type (stocked "each", usable in recipes next to packaging).
--  2. EAN/GTIN on sellable pack sizes.
--  3. Per-client price list that learns from every issued invoice and is used as the
--     default price on new orders (staff and customer portal).
--  4. Drivers can: write a memo (on-the-spot order + delivery note), edit line prices,
--     deliver + invoice + collect payment in one step, create further delivery notes
--     for their own orders, and add payments, credits and returns on their own invoices.
--  5. Workspace default tax rate used by the driver invoice flow.
--
-- Existing functions are extended in place with erp_private.erp_patch_function so their
-- current bodies stay the single source of truth; the patch fails loudly if the text to
-- replace is not found.

create or replace function erp_private.erp_patch_function(
	p_signature text,
	p_pattern text,
	p_replacement text
)
returns void
language plpgsql
set search_path = ''
as $$
declare
	v_def text := pg_catalog.pg_get_functiondef(p_signature::regprocedure);
	v_new text := pg_catalog.regexp_replace(v_def, p_pattern, p_replacement);
begin
	if v_new = v_def then
		raise exception 'patch_not_applied: % / %', p_signature, p_pattern;
	end if;
	execute v_new;
end;
$$;

revoke all on function erp_private.erp_patch_function(text, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- 1. label material type

alter table public.inventory_items
	drop constraint if exists inventory_items_item_type_check,
	drop constraint if exists inventory_items_type_unit_check;

alter table public.inventory_items
	add constraint inventory_items_item_type_check
		check (item_type in ('raw_material', 'packaging', 'label', 'blend', 'finished_good')),
	add constraint inventory_items_type_unit_check check (
		(item_type in ('raw_material', 'blend') and base_unit = 'g' and net_weight_g is null)
		or (item_type in ('packaging', 'label') and base_unit = 'each' and net_weight_g is null)
		or (item_type = 'finished_good' and base_unit = 'each' and net_weight_g > 0)
	);

select erp_private.erp_patch_function(
	'public.erp_create_inventory_item(text,text,text,text,boolean,numeric,numeric)',
	'''raw_material'', ''packaging'', ''blend'', ''finished_good''\)',
	'''raw_material'', ''packaging'', ''label'', ''blend'', ''finished_good'')'
);
select erp_private.erp_patch_function(
	'public.erp_create_inventory_item(text,text,text,text,boolean,numeric,numeric)',
	'p_item_type in \(''packaging'', ''finished_good''\)',
	'p_item_type in (''packaging'', ''label'', ''finished_good'')'
);
select erp_private.erp_patch_function(
	'public.erp_save_recipe_draft(uuid,uuid,numeric,jsonb)',
	'i\.item_type in \(''raw_material'', ''packaging'', ''blend''\)',
	'i.item_type in (''raw_material'', ''packaging'', ''label'', ''blend'')'
);

-- ---------------------------------------------------------------- 2. EAN on pack sizes

alter table public.erp_product_sizes
	add column if not exists ean text
		check (ean is null or ean ~ '^([0-9]{8}|[0-9]{12,14})$');

create unique index if not exists erp_product_sizes_workspace_ean_idx
	on public.erp_product_sizes (workspace_id, ean) where ean is not null;

-- ---------------------------------------------------------------- 3. per-client prices

create table if not exists public.erp_client_prices (
	workspace_id uuid not null references public.erp_workspaces(id) on delete restrict,
	client_id uuid not null references public.erp_clients(id) on delete restrict,
	item_id uuid not null references public.inventory_items(id) on delete restrict,
	price_mad numeric(14, 2) not null check (price_mad >= 0),
	source text not null default 'invoice' check (source in ('invoice', 'manual')),
	updated_at timestamptz not null default now(),
	updated_by uuid references auth.users(id) on delete restrict,
	primary key (client_id, item_id)
);
create index if not exists erp_client_prices_workspace_idx on public.erp_client_prices (workspace_id);

alter table public.erp_client_prices enable row level security;
revoke all privileges on table public.erp_client_prices from anon, authenticated;
grant select on table public.erp_client_prices to authenticated;
drop policy if exists "manager read" on public.erp_client_prices;
create policy "manager read" on public.erp_client_prices for select to authenticated
	using (workspace_id in (
		select m.workspace_id from public.erp_workspace_memberships m
		where m.user_id = (select auth.uid()) and m.is_active and m.role_code = 'manager'
	));

-- Every issued invoice teaches the price list: the latest invoiced price per client and item.
create or replace function erp_private.erp_remember_client_prices()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	insert into public.erp_client_prices as cp (workspace_id, client_id, item_id, price_mad, source, updated_at, updated_by)
	select new.workspace_id, new.client_id, l.item_id, l.unit_price_mad, 'invoice', now(), new.created_by
	from public.erp_delivery_note_lines l
	where l.delivery_note_id = new.delivery_note_id and l.unit_price_mad > 0
	on conflict (client_id, item_id) do update
	set price_mad = excluded.price_mad, source = 'invoice', updated_at = now(), updated_by = excluded.updated_by;
	return new;
end;
$$;
revoke all on function erp_private.erp_remember_client_prices() from public, anon, authenticated;

drop trigger if exists erp_invoices_remember_client_prices on public.erp_invoices;
create trigger erp_invoices_remember_client_prices
	after insert on public.erp_invoices
	for each row execute function erp_private.erp_remember_client_prices();

-- Managers can set a client's price by hand; a null price removes it (list price applies again).
create or replace function public.erp_set_client_price(p_client_id uuid, p_item_id uuid, p_price_mad numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_workspace_id uuid;
	v_user_id uuid;
begin
	select r.workspace_id, r.user_id into v_workspace_id, v_user_id
	from erp_private.erp_require_workspace_role(array['manager']) r;

	if not exists (select 1 from public.erp_clients c where c.id = p_client_id and c.workspace_id = v_workspace_id) then
		raise exception 'client_not_found' using errcode = 'P0002';
	end if;
	if not exists (
		select 1 from public.inventory_items i
		where i.id = p_item_id and i.workspace_id = v_workspace_id and i.item_type = 'finished_good'
	) then
		raise exception 'item_not_found' using errcode = 'P0002';
	end if;

	if p_price_mad is null then
		delete from public.erp_client_prices where client_id = p_client_id and item_id = p_item_id and workspace_id = v_workspace_id;
		return;
	end if;
	if p_price_mad < 0 or p_price_mad > 1000000 or p_price_mad <> round(p_price_mad, 2) then
		raise exception 'invalid_price' using errcode = 'P0001';
	end if;

	insert into public.erp_client_prices as cp (workspace_id, client_id, item_id, price_mad, source, updated_by)
	values (v_workspace_id, p_client_id, p_item_id, p_price_mad, 'manual', v_user_id)
	on conflict (client_id, item_id) do update
	set price_mad = excluded.price_mad, source = 'manual', updated_at = now(), updated_by = excluded.updated_by;
end;
$$;

-- New staff orders and customer-portal orders use the client's own price when one exists.
select erp_private.erp_patch_function(
	'public.erp_create_sales_order(uuid,jsonb,date,text,text,uuid)',
	'if v_price is null then\s+select s\.sale_price_mad into v_price',
	E'if v_price is null then\n\t\t\tselect cp.price_mad into v_price from public.erp_client_prices cp\n\t\t\twhere cp.workspace_id = v_workspace_id and cp.client_id = p_client_id and cp.item_id = v_item_id;\n\t\tend if;\n\t\tif v_price is null then\n\t\t\tselect s.sale_price_mad into v_price'
);
select erp_private.erp_patch_function(
	'public.erp_submit_customer_order(uuid,uuid,uuid,uuid,jsonb)',
	'(raise exception ''A selected product is no longer available\.'';\s+end if;)',
	E'\\1\n\n\t\tv_price := coalesce((\n\t\t\tselect cp.price_mad from public.erp_client_prices cp\n\t\t\twhere cp.workspace_id = p_workspace_id and cp.client_id = p_client_id and cp.item_id = v_item_id\n\t\t), v_price);'
);

-- ---------------------------------------------------------------- 4. driver scope + permissions

alter table public.erp_workspaces
	add column if not exists default_tax_rate_percent numeric(5, 2) not null default 0
		check (default_tax_rate_percent >= 0 and default_tax_rate_percent <= 100);

create or replace function erp_private.erp_assert_order_scope(p_workspace_id uuid, p_user_id uuid, p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_role text;
begin
	select m.role_code into v_role from public.erp_workspace_memberships m
	where m.workspace_id = p_workspace_id and m.user_id = p_user_id and m.is_active;
	if v_role = 'manager' then return; end if;
	if v_role = 'delivery' and exists (
		select 1 from public.erp_sales_orders o
		where o.id = p_order_id and o.workspace_id = p_workspace_id and o.assigned_driver_id = p_user_id
	) then return; end if;
	raise exception 'workspace_access_denied' using errcode = '42501';
end;
$$;

create or replace function erp_private.erp_assert_note_scope(p_workspace_id uuid, p_user_id uuid, p_note_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_order_id uuid;
begin
	select n.order_id into v_order_id from public.erp_delivery_notes n
	where n.id = p_note_id and n.workspace_id = p_workspace_id;
	if not found then
		raise exception 'delivery_note_not_found' using errcode = 'P0002';
	end if;
	perform erp_private.erp_assert_order_scope(p_workspace_id, p_user_id, v_order_id);
end;
$$;

create or replace function erp_private.erp_assert_invoice_scope(p_workspace_id uuid, p_user_id uuid, p_invoice_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_note_id uuid;
begin
	select i.delivery_note_id into v_note_id from public.erp_invoices i
	where i.id = p_invoice_id and i.workspace_id = p_workspace_id;
	if not found then
		raise exception 'invoice_not_found' using errcode = 'P0002';
	end if;
	perform erp_private.erp_assert_note_scope(p_workspace_id, p_user_id, v_note_id);
end;
$$;

revoke all on function erp_private.erp_assert_order_scope(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function erp_private.erp_assert_note_scope(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function erp_private.erp_assert_invoice_scope(uuid, uuid, uuid) from public, anon, authenticated;

-- Drivers: further delivery notes for their own orders (e.g. items forgotten earlier).
select erp_private.erp_patch_function(
	'public.erp_create_delivery_note(uuid,jsonb,uuid)',
	'(from erp_private\.erp_require_workspace_role\(array\[)''manager''(\]\) r;)',
	E'\\1''manager'', ''delivery''\\2\n\tperform erp_private.erp_assert_order_scope(v_workspace_id, v_user_id, p_order_id);'
);

-- Drivers: invoice, payment, credit and return on their own deliveries.
select erp_private.erp_patch_function(
	'public.erp_issue_invoice(uuid,numeric,date,uuid)',
	'(from erp_private\.erp_require_workspace_role\(array\[)''manager''(\]\) r;)',
	E'\\1''manager'', ''delivery''\\2\n\tperform erp_private.erp_assert_note_scope(v_workspace_id, v_user_id, p_note_id);'
);
select erp_private.erp_patch_function(
	'public.erp_record_payment(uuid,numeric,text,timestamptz,text,uuid)',
	'(from erp_private\.erp_require_workspace_role\(array\[)''manager''(\]\) r;)',
	E'\\1''manager'', ''delivery''\\2\n\tperform erp_private.erp_assert_invoice_scope(v_workspace_id, v_user_id, p_invoice_id);'
);
select erp_private.erp_patch_function(
	'public.erp_add_invoice_adjustment(uuid,text,numeric,text,uuid)',
	'(from erp_private\.erp_require_workspace_role\(array\[)''manager''(\]\) r;)',
	E'\\1''manager'', ''delivery''\\2\n\tperform erp_private.erp_assert_invoice_scope(v_workspace_id, v_user_id, p_invoice_id);'
);
select erp_private.erp_patch_function(
	'public.erp_record_external_return(uuid,uuid,text,integer,numeric,boolean,uuid)',
	'(from erp_private\.erp_require_workspace_role\(array\[)''manager''(\]\) r;)',
	E'\\1''manager'', ''delivery''\\2\n\tperform erp_private.erp_assert_invoice_scope(v_workspace_id, v_user_id, p_invoice_id);'
);

-- Memo: an on-the-spot sale. Creates a confirmed order assigned to the caller, reserves the
-- stock, writes the delivery note and dispatches it, so the rest of the flow is unchanged.
create or replace function public.erp_create_memo_delivery(
	p_client_id uuid,
	p_lines jsonb,
	p_idempotency_key uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_workspace_id uuid;
	v_user_id uuid;
	v_note_id uuid;
	v_order_id uuid;
	v_client_name text;
	v_line jsonb;
	v_item_id uuid;
	v_qty integer;
	v_price numeric;
	v_sku text;
	v_name text;
	v_order_line_id uuid;
	v_short jsonb;
begin
	select r.workspace_id, r.user_id into v_workspace_id, v_user_id
	from erp_private.erp_require_workspace_role(array['manager', 'delivery']) r;

	if p_idempotency_key is null then
		raise exception 'idempotency_key_required' using errcode = 'P0001';
	end if;
	if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 100 then
		raise exception 'invalid_order_lines' using errcode = 'P0001';
	end if;

	select n.id into v_note_id from public.erp_delivery_notes n
	where n.workspace_id = v_workspace_id and n.idempotency_key = p_idempotency_key;
	if found then
		return v_note_id;
	end if;

	select c.name into v_client_name from public.erp_clients c
	where c.id = p_client_id and c.workspace_id = v_workspace_id and c.is_active;
	if not found then
		raise exception 'client_not_found' using errcode = 'P0002';
	end if;

	v_order_id := gen_random_uuid();
	v_note_id := gen_random_uuid();

	insert into public.erp_sales_orders (
		id, workspace_id, document_number, client_id, client_name_snapshot, status,
		created_by, idempotency_key, assigned_driver_id, notes, confirmed_at, confirmed_by
	) values (
		v_order_id, v_workspace_id,
		'SO-' || to_char(now() at time zone 'Africa/Casablanca', 'YYYYMMDD') || '-' || upper(substr(replace(v_order_id::text, '-', ''), 1, 8)),
		p_client_id, v_client_name, 'confirmed', v_user_id, p_idempotency_key, v_user_id, 'Memo', now(), v_user_id
	);

	for v_line in select * from jsonb_array_elements(p_lines) loop
		if jsonb_typeof(v_line) <> 'object' or (v_line->>'itemId') is null or (v_line->>'quantity') is null then
			raise exception 'invalid_order_lines' using errcode = 'P0001';
		end if;
		begin
			v_item_id := (v_line->>'itemId')::uuid;
			v_qty := (v_line->>'quantity')::integer;
			v_price := (v_line->>'unitPriceMad')::numeric;
		exception when others then
			raise exception 'invalid_order_lines' using errcode = 'P0001';
		end;
		if v_qty < 1 or v_qty > 10000 or (v_price is not null and (v_price < 0 or v_price <> round(v_price, 2))) then
			raise exception 'invalid_order_lines' using errcode = 'P0001';
		end if;

		select i.sku, i.name into v_sku, v_name from public.inventory_items i
		where i.id = v_item_id and i.workspace_id = v_workspace_id and i.item_type = 'finished_good' and i.is_active;
		if not found then
			raise exception 'item_not_found' using errcode = 'P0002';
		end if;

		if v_price is null then
			select cp.price_mad into v_price from public.erp_client_prices cp
			where cp.workspace_id = v_workspace_id and cp.client_id = p_client_id and cp.item_id = v_item_id;
		end if;
		if v_price is null then
			select s.sale_price_mad into v_price from public.erp_product_sizes s
			where s.workspace_id = v_workspace_id and s.inventory_item_id = v_item_id and s.is_active
			limit 1;
		end if;
		if v_price is null then
			raise exception 'price_required' using errcode = 'P0001';
		end if;

		begin
			insert into public.erp_sales_order_lines (
				id, workspace_id, order_id, item_id, sku_snapshot, name_snapshot, quantity, unit_price_mad
			) values (
				gen_random_uuid(), v_workspace_id, v_order_id, v_item_id, v_sku, v_name, v_qty, v_price
			);
		exception when unique_violation then
			raise exception 'duplicate_order_item' using errcode = 'P0001';
		end;
	end loop;

	v_short := erp_private.erp_reserve_order_stock(v_workspace_id, v_user_id, v_order_id);
	if jsonb_array_length(v_short) > 0 then
		raise exception 'insufficient_stock' using errcode = 'P0001', detail = v_short::text;
	end if;

	insert into public.erp_delivery_notes (
		id, workspace_id, document_number, order_id, client_id, client_name_snapshot,
		status, created_by, idempotency_key
	) values (
		v_note_id, v_workspace_id,
		'DN-' || to_char(now() at time zone 'Africa/Casablanca', 'YYYYMMDD') || '-' || upper(substr(replace(v_note_id::text, '-', ''), 1, 8)),
		v_order_id, p_client_id, v_client_name, 'ready', v_user_id, p_idempotency_key
	);
	insert into public.erp_delivery_note_lines (
		id, workspace_id, delivery_note_id, order_line_id, item_id, sku_snapshot, name_snapshot, quantity, unit_price_mad
	)
	select gen_random_uuid(), l.workspace_id, v_note_id, l.id, l.item_id, l.sku_snapshot, l.name_snapshot, l.quantity, l.unit_price_mad
	from public.erp_sales_order_lines l where l.order_id = v_order_id;

	insert into public.erp_sales_order_events (workspace_id, order_id, event_type, actor_id, detail)
	values
		(v_workspace_id, v_order_id, 'created', v_user_id, jsonb_build_object('memo', true, 'lines', jsonb_array_length(p_lines))),
		(v_workspace_id, v_order_id, 'confirmed', v_user_id, jsonb_build_object('memo', true)),
		(v_workspace_id, v_order_id, 'delivery_created', v_user_id, jsonb_build_object('deliveryNoteId', v_note_id));

	perform public.erp_dispatch_delivery_note(v_note_id);
	return v_note_id;
end;
$$;

-- Edit a line's price while the note is still with the driver (before delivery).
create or replace function public.erp_set_delivery_line_price(p_line_id uuid, p_price_mad numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_note_id uuid;
	v_status text;
	v_workspace_id uuid;
begin
	select r.workspace_id into v_workspace_id
	from erp_private.erp_require_workspace_role(array['manager', 'delivery']) r;

	select dl.delivery_note_id into v_note_id from public.erp_delivery_note_lines dl
	where dl.id = p_line_id and dl.workspace_id = v_workspace_id;
	if not found then
		raise exception 'delivery_note_not_found' using errcode = 'P0002';
	end if;

	select a.status into v_status from erp_private.erp_delivery_actor(v_note_id) a;
	if v_status not in ('ready', 'dispatched') then
		raise exception 'delivery_note_locked' using errcode = 'P0001';
	end if;
	if p_price_mad is null or p_price_mad < 0 or p_price_mad > 1000000 or p_price_mad <> round(p_price_mad, 2) then
		raise exception 'invalid_price' using errcode = 'P0001';
	end if;

	update public.erp_delivery_note_lines set unit_price_mad = p_price_mad where id = p_line_id;
end;
$$;

-- Deliver, invoice and (optionally) take payment in one transaction.
-- Items missing at the door go back to the order (existing shortage logic) and are not invoiced.
create or replace function public.erp_finalize_delivery(
	p_note_id uuid,
	p_shortages jsonb,
	p_reason text,
	p_tax_rate_percent numeric,
	p_paid_amount_mad numeric,
	p_pay_in_full boolean,
	p_method text,
	p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_workspace_id uuid;
	v_user_id uuid;
	v_status text;
	v_invoice_id uuid;
	v_payment_id uuid;
	v_total numeric;
	v_amount numeric := p_paid_amount_mad;
	v_tax numeric := p_tax_rate_percent;
begin
	select a.workspace_id, a.user_id, a.status into v_workspace_id, v_user_id, v_status
	from erp_private.erp_delivery_actor(p_note_id) a;

	if p_idempotency_key is null then
		raise exception 'idempotency_key_required' using errcode = 'P0001';
	end if;

	select i.id into v_invoice_id from public.erp_invoices i
	where i.workspace_id = v_workspace_id and i.idempotency_key = p_idempotency_key;
	if found then
		return jsonb_build_object('invoiceId', v_invoice_id, 'paymentId', null, 'duplicate', true);
	end if;

	if v_status = 'dispatched' then
		if p_shortages is not null and jsonb_typeof(p_shortages) = 'array' and jsonb_array_length(p_shortages) > 0 then
			perform public.erp_deliver_delivery_note_with_shortages(p_note_id, p_shortages, p_reason);
		else
			perform public.erp_deliver_delivery_note(p_note_id);
		end if;
	elsif v_status <> 'delivered' then
		raise exception 'delivery_note_not_dispatched' using errcode = 'P0001';
	end if;

	if v_tax is null then
		select w.default_tax_rate_percent into v_tax from public.erp_workspaces w where w.id = v_workspace_id;
	end if;
	v_invoice_id := public.erp_issue_invoice(p_note_id, coalesce(v_tax, 0), null, p_idempotency_key);

	if coalesce(p_pay_in_full, false) then
		select i.total_mad into v_total from public.erp_invoices i where i.id = v_invoice_id;
		v_amount := v_total;
	end if;
	if v_amount is not null and v_amount > 0 then
		v_payment_id := public.erp_record_payment(
			v_invoice_id, v_amount, coalesce(p_method, 'cash'), now(), '',
			md5(p_idempotency_key::text || ':payment')::uuid
		);
	end if;

	return jsonb_build_object('invoiceId', v_invoice_id, 'paymentId', v_payment_id, 'duplicate', false);
end;
$$;

revoke all on function public.erp_set_client_price(uuid, uuid, numeric) from public, anon, authenticated;
revoke all on function public.erp_create_memo_delivery(uuid, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.erp_set_delivery_line_price(uuid, numeric) from public, anon, authenticated;
revoke all on function public.erp_finalize_delivery(uuid, jsonb, text, numeric, numeric, boolean, text, uuid) from public, anon, authenticated;
grant execute on function public.erp_set_client_price(uuid, uuid, numeric) to authenticated;
grant execute on function public.erp_create_memo_delivery(uuid, jsonb, uuid) to authenticated;
grant execute on function public.erp_set_delivery_line_price(uuid, numeric) to authenticated;
grant execute on function public.erp_finalize_delivery(uuid, jsonb, text, numeric, numeric, boolean, text, uuid) to authenticated;

drop function erp_private.erp_patch_function(text, text, text);
