import { createClient } from '@supabase/supabase-js';
import { isCheckoutProviderEnabled } from '../../supabase/functions/create-preference/provider-policy.mjs';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

const isValidUrl = value => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  } catch {
    return false;
  }
};

export const supabaseConfig = Object.freeze({
  configured: Boolean(supabaseUrl && supabaseAnonKey && isValidUrl(supabaseUrl)),
  missingVariables: [
    ...(!supabaseUrl ? ['VITE_SUPABASE_URL'] : []),
    ...(!supabaseAnonKey ? ['VITE_SUPABASE_ANON_KEY'] : []),
    ...(supabaseUrl && !isValidUrl(supabaseUrl) ? ['VITE_SUPABASE_URL (must be a valid HTTPS URL)'] : [])
  ]
});

export const supabase = supabaseConfig.configured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

export const checkoutEnabled = import.meta.env.VITE_CHECKOUT_ENABLED === 'true';

const configuredProviders = (import.meta.env.VITE_PAYMENT_PROVIDERS ?? 'mercado_pago')
  .split(',')
  .map(provider => provider.trim())
  .filter(isCheckoutProviderEnabled);

export const paymentProviders = Object.freeze({
  configured: [...new Set(['mercado_pago', ...configuredProviders])],
  mercadoPago: true,
  stripe: configuredProviders.includes('stripe')
});
