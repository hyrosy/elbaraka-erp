-- Start clean: the original prototype tables (clients, products, order_notes,
-- order_note_items, invoices, invoice_items) were superseded by the erp_* tables and are no
-- longer read by the application. This is destructive; run it only after confirming that no
-- data in these tables is needed (take a backup first).

drop table if exists public.invoice_items cascade;
drop table if exists public.invoices cascade;
drop table if exists public.order_note_items cascade;
drop table if exists public.order_notes cascade;
drop table if exists public.products cascade;
drop table if exists public.clients cascade;
