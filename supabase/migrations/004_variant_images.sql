alter table public.product_variants
  add column if not exists image_url text,
  add column if not exists sort_order integer not null default 0;
