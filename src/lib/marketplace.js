import { supabase, supabaseConfig } from './supabaseClient';

const requireSupabase = () => {
  if (!supabase) {
    throw new Error(`Supabase is not configured. Set ${supabaseConfig.missingVariables.join(', ')}.`);
  }
  return supabase;
};

export const fetchCatalog = async ({ categoryId, limit = 100 } = {}) => {
  const client = requireSupabase();
  let query = client
    .from('products')
    .select('id, category_id, slug, name, description, image_url, categories(id, name, slug), product_variants!inner(id, sku, name, price, currency, image_url, sort_order)')
    .eq('is_published', true)
    .eq('product_variants.is_active', true)
    .order('sort_order', { referencedTable: 'product_variants' })
    .order('name')
    .limit(Math.min(Math.max(Number(limit) || 100, 1), 100));

  if (categoryId) query = query.eq('category_id', categoryId);

  const { data, error } = await query;
  if (error) throw error;
  return data;
};

export const fetchProductBySlug = async slug => {
  if (typeof slug !== 'string' || !slug.trim()) throw new TypeError('A product slug is required.');

  const client = requireSupabase();
  const { data, error } = await client
    .from('products')
    .select('id, category_id, slug, name, description, image_url, categories(id, name, slug), product_variants!inner(id, sku, name, price, currency, image_url, sort_order)')
    .eq('slug', slug.trim())
    .eq('is_published', true)
    .eq('product_variants.is_active', true)
    .order('sort_order', { referencedTable: 'product_variants' })
    .maybeSingle();

  if (error) throw error;
  return data;
};

export const fetchFavoriteIds = async userId => {
  const { data, error } = await requireSupabase().from('favorites').select('product_id').eq('user_id', userId);
  if (error) throw error;
  return data.map(favorite => favorite.product_id);
};

export const setFavorite = async (userId, productId, favorite) => {
  const table = requireSupabase().from('favorites');
  const { error } = favorite
    ? await table.upsert({ user_id: userId, product_id: productId }, { onConflict: 'user_id,product_id', ignoreDuplicates: true })
    : await table.delete().eq('user_id', userId).eq('product_id', productId);
  if (error) throw error;
};

// Filtered by user because administrators can read every order.
export const fetchLastShipping = async userId => {
  const { data, error } = await requireSupabase()
    .from('orders')
    .select('recipient_name, contact_email, shipping_address, shipping_city, shipping_department, shipping_phone')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
};

export const fetchIsAdmin = async userId => {
  const { data, error } = await requireSupabase().from('profiles').select('role').eq('id', userId).maybeSingle();
  if (error) throw error;
  return data?.role === 'admin';
};

// Row-level security only returns other customers' orders to administrators.
export const fetchPaidOrders = async () => {
  const { data, error } = await requireSupabase()
    .from('orders')
    .select('id, tracking_code, status, total_amount, created_at, recipient_name, contact_email, shipping_address, shipping_city, shipping_department, shipping_phone, shipping_reference, order_items(id, quantity, products(name), product_variants(name))')
    .in('status', ['paid', 'processing', 'shipped', 'completed'])
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return data;
};

export const setOrderStatus = async (orderId, status, shippingReference) => {
  const { error } = await requireSupabase().rpc('admin_set_order_status', {
    p_order_id: orderId,
    p_status: status,
    p_shipping_reference: shippingReference || null
  });
  if (error) throw error;
};

export const fetchOrderById = async orderId => {
  if (typeof orderId !== 'string' || !orderId.trim()) throw new TypeError('An order id is required.');

  const client = requireSupabase();
  const { data, error } = await client
    .from('orders')
    .select('id, tracking_code, status, currency, total_amount, shipping_amount, recipient_name, shipping_address, shipping_city, shipping_department, shipping_phone, contact_email, created_at, order_items(id, product_id, variant_id, quantity, unit_price, subtotal, products(name), product_variants(name)), payments(id, provider, status, amount)')
    .eq('id', orderId.trim())
    .maybeSingle();

  if (error) throw error;
  return data;
};

export const fetchOrderByTrackingCode = async trackingCode => {
  if (typeof trackingCode !== 'string' || !trackingCode.trim()) {
    throw new TypeError('A tracking code is required.');
  }

  const client = requireSupabase();
  const { data, error } = await client.rpc('lookup_order_by_tracking_code', {
    p_tracking_code: trackingCode.trim()
  });
  if (error) throw error;
  return Array.isArray(data) ? data[0] ?? null : data;
};
