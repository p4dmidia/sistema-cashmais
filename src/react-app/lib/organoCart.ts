import { supabase } from '@/react-app/lib/supabase';

export interface OrganoCartItem {
  item_id: number;
  product_id: number;
  name: string;
  slug: string;
  main_image_url: string | null;
  quantity: number;
  stock_quantity: number;
  retail_price: number;
  member_price: number;
  unit_price: number;
  line_total: number;
  commission_enabled: boolean;
}

export interface OrganoCart {
  cart_id?: number;
  items: OrganoCartItem[];
  total_count: number;
  subtotal: number;
  is_member_pricing: boolean;
}

export interface OrganoOrderItem {
  id: number;
  order_id: number;
  product_id: number | null;
  product_name: string;
  product_image_url: string | null;
  quantity: number;
  unit_price: number;
  line_total: number;
  commission_enabled: boolean;
}

export interface OrganoOrder {
  id: number;
  order_number: string;
  order_type: 'ecommerce' | 'registration_kit';
  affiliate_id: number | null;
  referred_by_code: string | null;
  customer_name: string;
  customer_email: string;
  customer_cpf: string | null;
  customer_phone: string | null;
  shipping_address: {
    mode?: string;
    cep?: string;
    street?: string;
    number?: string;
    complement?: string;
    neighborhood?: string;
    city?: string;
    state?: string;
    shipping_details?: {
      id?: string;
      name?: string;
      company?: string;
      delivery_time?: number;
      delivery_label?: string;
      price?: number;
    };
  };
  shipping_method: string;
  shipping_cost: number;
  subtotal: number;
  discount_amount: number;
  total_amount: number;
  payment_method: string;
  payment_provider: string;
  payment_external_id: string | null;
  payment_status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'refunded';
  status: 'awaiting_payment' | 'paid' | 'preparing' | 'shipped' | 'delivered' | 'cancelled';
  tracking_code: string | null;
  paid_at: string | null;
  commissions_processed: boolean;
  created_at: string;
  items?: OrganoOrderItem[];
}

const CART_EVENT = 'organo-cart-updated';

function getCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : null;
}

function setCookie(name: string, value: string, days = 30) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${days * 86400}; SameSite=Lax`;
}

/**
 * Identificador leve de sessão do carrinho salvo em cookie HTTP (os itens ficam 100% no Supabase).
 */
export function getOrCreateCartToken(): string {
  let token = getCookie('organo_cart_id');
  if (!token) {
    token = 'cart_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 12);
    setCookie('organo_cart_id', token, 60);
  }
  return token;
}

export function getReferralCookie(): string | null {
  return getCookie('organo_ref');
}

function getAffiliateToken(): string | null {
  return localStorage.getItem('affiliate_token') || null;
}

function emitCartUpdate(cart: OrganoCart) {
  window.dispatchEvent(new CustomEvent(CART_EVENT, { detail: cart }));
}

export function subscribeCartUpdates(listener: (cart: OrganoCart) => void): () => void {
  const handler = (e: Event) => {
    const custom = e as CustomEvent<OrganoCart>;
    if (custom.detail) listener(custom.detail);
  };
  window.addEventListener(CART_EVENT, handler);
  return () => window.removeEventListener(CART_EVENT, handler);
}

export async function fetchOrganoCart(): Promise<OrganoCart> {
  const { data, error } = await supabase.rpc('organo_cart_get', {
    p_cart_token: getOrCreateCartToken(),
    p_affiliate_token: getAffiliateToken(),
  });
  if (error) throw new Error(error.message);
  const cart: OrganoCart = {
    cart_id: data?.cart_id,
    items: (data?.items || []).map((i: any) => ({
      ...i,
      quantity: Number(i.quantity),
      stock_quantity: Number(i.stock_quantity),
      retail_price: Number(i.retail_price),
      member_price: Number(i.member_price),
      unit_price: Number(i.unit_price),
      line_total: Number(i.line_total),
    })),
    total_count: Number(data?.total_count || 0),
    subtotal: Number(data?.subtotal || 0),
    is_member_pricing: Boolean(data?.is_member_pricing),
  };
  emitCartUpdate(cart);
  return cart;
}

export async function addToOrganoCart(productId: number, quantity = 1): Promise<OrganoCart> {
  const { data, error } = await supabase.rpc('organo_cart_upsert_item', {
    p_cart_token: getOrCreateCartToken(),
    p_product_id: productId,
    p_quantity: quantity,
    p_mode: 'add',
    p_affiliate_token: getAffiliateToken(),
  });
  if (error) throw new Error(error.message);
  const cart = normalizeCart(data);
  emitCartUpdate(cart);
  return cart;
}

export async function setOrganoCartItemQuantity(productId: number, quantity: number): Promise<OrganoCart> {
  const { data, error } = await supabase.rpc('organo_cart_upsert_item', {
    p_cart_token: getOrCreateCartToken(),
    p_product_id: productId,
    p_quantity: quantity,
    p_mode: 'set',
    p_affiliate_token: getAffiliateToken(),
  });
  if (error) throw new Error(error.message);
  const cart = normalizeCart(data);
  emitCartUpdate(cart);
  return cart;
}

export async function createOrganoOrder(params: {
  customer: { name: string; email: string; cpf?: string; phone?: string };
  shippingAddress: {
    mode?: string;
    cep: string;
    street: string;
    number: string;
    complement?: string;
    neighborhood: string;
    city: string;
    state: string;
    shipping_details?: {
      id?: string;
      name?: string;
      company?: string;
      delivery_time?: number;
      delivery_label?: string;
      price?: number;
    };
  };
  shippingMethod: string;
  shippingCost: number;
  paymentMethod: 'pix' | 'credit_card';
}): Promise<{
  id: number;
  order_number: string;
  subtotal: number;
  shipping_cost: number;
  total_amount: number;
  status: string;
  payment_status: string;
}> {
  const { data, error } = await supabase.rpc('organo_create_order', {
    p_cart_token: getOrCreateCartToken(),
    p_customer: params.customer,
    p_shipping_address: params.shippingAddress,
    p_shipping_method: params.shippingMethod,
    p_shipping_cost: params.shippingCost,
    p_payment_method: params.paymentMethod,
    p_referred_by_code: getReferralCookie(),
    p_affiliate_token: getAffiliateToken(),
  });

  if (error) throw new Error(error.message);

  // Atualiza badge do carrinho para 0
  emitCartUpdate({ items: [], total_count: 0, subtotal: 0, is_member_pricing: Boolean(getAffiliateToken()) });
  return data;
}

export async function fetchMyOrganoOrders(): Promise<OrganoOrder[]> {
  const token = getAffiliateToken();
  if (!token) throw new Error('Faça login para ver seus pedidos.');
  const { data, error } = await supabase.rpc('organo_list_my_orders', {
    p_affiliate_token: token,
  });
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data : [];
}

export async function fetchAdminOrganoOrders(status = 'all', search = ''): Promise<OrganoOrder[]> {
  const adminToken = localStorage.getItem('admin_token') || '';
  if (!adminToken) throw new Error('Sessão administrativa ausente.');
  const { data, error } = await supabase.rpc('organo_admin_list_orders', {
    p_session_token: adminToken,
    p_status: status,
    p_search: search,
  });
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? data : [];
}

export async function updateAdminOrganoOrder(params: {
  orderId: number;
  status?: string;
  paymentStatus?: string;
  trackingCode?: string;
}): Promise<OrganoOrder> {
  const adminToken = localStorage.getItem('admin_token') || '';
  if (!adminToken) throw new Error('Sessão administrativa ausente.');
  const { data, error } = await supabase.rpc('organo_admin_update_order', {
    p_session_token: adminToken,
    p_order_id: params.orderId,
    p_status: params.status || null,
    p_payment_status: params.paymentStatus || null,
    p_tracking_code: params.trackingCode !== undefined ? params.trackingCode : null,
  });
  if (error) throw new Error(error.message);
  return data as OrganoOrder;
}

function normalizeCart(data: any): OrganoCart {
  return {
    cart_id: data?.cart_id,
    items: (data?.items || []).map((i: any) => ({
      ...i,
      quantity: Number(i.quantity),
      stock_quantity: Number(i.stock_quantity),
      retail_price: Number(i.retail_price),
      member_price: Number(i.member_price),
      unit_price: Number(i.unit_price),
      line_total: Number(i.line_total),
    })),
    total_count: Number(data?.total_count || 0),
    subtotal: Number(data?.subtotal || 0),
    is_member_pricing: Boolean(data?.is_member_pricing),
  };
}
