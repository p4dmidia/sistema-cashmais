import { supabase } from '@/react-app/lib/supabase';

export interface OrganoCategory {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  display_order: number;
  is_active: boolean;
  created_at?: string;
}

export interface OrganoProduct {
  id: number;
  category_id: number | null;
  commission_profile_id: number | null;
  category?: OrganoCategory | null;
  name: string;
  slug: string;
  sku: string | null;
  short_description: string | null;
  description: string | null;
  main_image_url: string | null;
  gallery_urls: string[];
  retail_price: number;
  compare_at_price: number | null;
  member_price: number;
  installments_count: number;
  stock_quantity: number;
  weight_grams: number;
  width_cm: number;
  height_cm: number;
  length_cm: number;
  is_active: boolean;
  is_featured: boolean;
  is_launch: boolean;
  is_bestseller: boolean;
  is_starter_kit_eligible: boolean;
  commission_enabled: boolean;
  display_order: number;
  created_at?: string;
  updated_at?: string;
}

export interface OrganoBanner {
  id: number;
  title: string;
  subtitle: string | null;
  image_desktop_url: string;
  image_mobile_url: string | null;
  link_url: string | null;
  button_text: string | null;
  display_order: number;
  is_active: boolean;
  created_at?: string;
}

export interface ProductFilters {
  search?: string;
  categorySlug?: string;
  featured?: boolean;
  launch?: boolean;
  bestseller?: boolean;
  starterKitOnly?: boolean;
  minPrice?: number;
  maxPrice?: number;
  sort?: 'featured' | 'newest' | 'price_asc' | 'price_desc' | 'bestseller';
  limit?: number;
}

function normalizeProduct(row: any): OrganoProduct {
  return {
    id: Number(row.id),
    category_id: row.category_id ? Number(row.category_id) : null,
    commission_profile_id: row.commission_profile_id ? Number(row.commission_profile_id) : null,
    category: row.organo_categories || row.category || null,
    name: String(row.name || ''),
    slug: String(row.slug || ''),
    sku: row.sku || null,
    short_description: row.short_description || null,
    description: row.description || null,
    main_image_url: row.main_image_url || null,
    gallery_urls: Array.isArray(row.gallery_urls) ? row.gallery_urls : [],
    retail_price: Number(row.retail_price ?? 0),
    compare_at_price:
      row.compare_at_price !== null && row.compare_at_price !== undefined
        ? Number(row.compare_at_price)
        : null,
    member_price: Number(row.member_price ?? 65),
    installments_count: Number(row.installments_count ?? 9),
    stock_quantity: Number(row.stock_quantity ?? 0),
    weight_grams: Number(row.weight_grams ?? 500),
    width_cm: Number(row.width_cm ?? 10),
    height_cm: Number(row.height_cm ?? 20),
    length_cm: Number(row.length_cm ?? 10),
    is_active: Boolean(row.is_active),
    is_featured: Boolean(row.is_featured),
    is_launch: Boolean(row.is_launch),
    is_bestseller: Boolean(row.is_bestseller),
    is_starter_kit_eligible: Boolean(row.is_starter_kit_eligible),
    commission_enabled: Boolean(row.commission_enabled),
    display_order: Number(row.display_order ?? 0),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function getDiscountPercentage(retailPrice: number, compareAtPrice: number | null): number | null {
  if (!compareAtPrice || compareAtPrice <= retailPrice || retailPrice <= 0) return null;
  return Math.round(((compareAtPrice - retailPrice) / compareAtPrice) * 100);
}

export function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number(value || 0));
}

// ======================= LIGHTWEIGHT STOREFRONT CACHE =======================
const BANNERS_CACHE_KEY = 'organo_public_banners_v1';
const PRODUCTS_CACHE_KEY = 'organo_public_products_v1';

let memoryBannersCache: OrganoBanner[] | null = null;
let memoryProductsCache: OrganoProduct[] | null = null;

export function getCachedPublicBanners(): OrganoBanner[] {
  if (memoryBannersCache) return memoryBannersCache;
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(BANNERS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      memoryBannersCache = parsed as OrganoBanner[];
      return memoryBannersCache;
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

function setCachedPublicBanners(banners: OrganoBanner[]): void {
  memoryBannersCache = banners;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BANNERS_CACHE_KEY, JSON.stringify(banners));
  } catch {
    // ignore quota errors
  }
}

export function getCachedPublicProducts(): OrganoProduct[] {
  if (memoryProductsCache) return memoryProductsCache;
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PRODUCTS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      memoryProductsCache = parsed as OrganoProduct[];
      return memoryProductsCache;
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

function setCachedPublicProducts(products: OrganoProduct[]): void {
  memoryProductsCache = products;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify(products));
  } catch {
    // ignore quota errors
  }
}

// ======================= PUBLIC STOREFRONT QUERIES =======================

export async function fetchPublicCategories(): Promise<OrganoCategory[]> {
  const { data, error } = await supabase
    .from('organo_categories')
    .select('*')
    .eq('is_active', true)
    .order('display_order', { ascending: true })
    .order('name', { ascending: true });

  if (error) throw new Error(error.message);
  return (data || []) as OrganoCategory[];
}

export async function fetchPublicBanners(): Promise<OrganoBanner[]> {
  const { data, error } = await supabase
    .from('organo_banners')
    .select('*')
    .eq('is_active', true)
    .order('display_order', { ascending: true })
    .order('id', { ascending: true });

  if (error) throw new Error(error.message);
  const list = (data || []) as OrganoBanner[];
  setCachedPublicBanners(list);
  return list;
}

export async function fetchPublicProducts(filters: ProductFilters = {}): Promise<OrganoProduct[]> {
  let query = supabase
    .from('organo_products')
    .select('*, organo_categories(id, name, slug, display_order, is_active)')
    .eq('is_active', true);

  if (filters.featured) query = query.eq('is_featured', true);
  if (filters.launch) query = query.eq('is_launch', true);
  if (filters.bestseller) query = query.eq('is_bestseller', true);
  if (filters.starterKitOnly) query = query.eq('is_starter_kit_eligible', true);

  if (filters.search && filters.search.trim()) {
    const q = filters.search.trim();
    query = query.or(`name.ilike.%${q}%,short_description.ilike.%${q}%,description.ilike.%${q}%`);
  }

  if (filters.minPrice !== undefined) query = query.gte('retail_price', filters.minPrice);
  if (filters.maxPrice !== undefined) query = query.lte('retail_price', filters.maxPrice);

  switch (filters.sort) {
    case 'price_asc':
      query = query.order('retail_price', { ascending: true });
      break;
    case 'price_desc':
      query = query.order('retail_price', { ascending: false });
      break;
    case 'newest':
      query = query.order('created_at', { ascending: false });
      break;
    case 'bestseller':
      query = query.order('is_bestseller', { ascending: false }).order('display_order', { ascending: true });
      break;
    default:
      query = query.order('display_order', { ascending: true }).order('id', { ascending: false });
  }

  if (filters.limit) query = query.limit(filters.limit);

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  let items = (data || []).map(normalizeProduct);
  if (filters.categorySlug) {
    items = items.filter((p) => p.category?.slug === filters.categorySlug);
  }
  const isUnfiltered = Object.keys(filters).length === 0;
  if (isUnfiltered) {
    setCachedPublicProducts(items);
  }
  return items;
}

export async function fetchProductBySlug(slug: string): Promise<OrganoProduct | null> {
  const { data, error } = await supabase
    .from('organo_products')
    .select('*, organo_categories(id, name, slug, display_order, is_active)')
    .eq('slug', slug)
    .eq('is_active', true)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data ? normalizeProduct(data) : null;
}

// ======================= ADMIN QUERIES & MUTATIONS =======================

function getAdminToken(): string {
  const token = localStorage.getItem('admin_token') || '';
  if (!token) throw new Error('Sessão administrativa ausente. Faça login novamente.');
  return token;
}

export async function fetchAdminCategories(): Promise<OrganoCategory[]> {
  const { data, error } = await supabase
    .from('organo_categories')
    .select('*')
    .order('display_order', { ascending: true })
    .order('name', { ascending: true });
  if (error) throw new Error(error.message);
  return (data || []) as OrganoCategory[];
}

export async function saveAdminCategory(payload: Partial<OrganoCategory>): Promise<OrganoCategory> {
  const { data, error } = await supabase.rpc('organo_admin_upsert_category', {
    p_session_token: getAdminToken(),
    p_data: payload,
  });
  if (error) throw new Error(error.message);
  return data as OrganoCategory;
}

export async function deleteAdminCategory(id: number): Promise<void> {
  const { error } = await supabase.rpc('organo_admin_delete_category', {
    p_session_token: getAdminToken(),
    p_id: id,
  });
  if (error) throw new Error(error.message);
}

export async function fetchAdminProducts(): Promise<OrganoProduct[]> {
  const { data, error } = await supabase
    .from('organo_products')
    .select('*, organo_categories(id, name, slug, display_order, is_active)')
    .order('display_order', { ascending: true })
    .order('id', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []).map(normalizeProduct);
}

export async function saveAdminProduct(payload: Partial<OrganoProduct>): Promise<OrganoProduct> {
  const { data, error } = await supabase.rpc('organo_admin_upsert_product', {
    p_session_token: getAdminToken(),
    p_data: payload,
  });
  if (error) throw new Error(error.message);
  return normalizeProduct(data);
}

export async function toggleAdminProduct(id: number, isActive: boolean): Promise<OrganoProduct> {
  const { data, error } = await supabase.rpc('organo_admin_toggle_product', {
    p_session_token: getAdminToken(),
    p_id: id,
    p_is_active: isActive,
  });
  if (error) throw new Error(error.message);
  return normalizeProduct(data);
}

export async function deleteAdminProduct(id: number): Promise<void> {
  const { error } = await supabase.rpc('organo_admin_delete_product', {
    p_session_token: getAdminToken(),
    p_id: id,
  });
  if (error) throw new Error(error.message);
}

export async function fetchAdminBanners(): Promise<OrganoBanner[]> {
  const { data, error } = await supabase
    .from('organo_banners')
    .select('*')
    .order('display_order', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw new Error(error.message);
  return (data || []) as OrganoBanner[];
}

export async function saveAdminBanner(payload: Partial<OrganoBanner>): Promise<OrganoBanner> {
  const { data, error } = await supabase.rpc('organo_admin_upsert_banner', {
    p_session_token: getAdminToken(),
    p_data: payload,
  });
  if (error) throw new Error(error.message);
  return data as OrganoBanner;
}

export async function deleteAdminBanner(id: number): Promise<void> {
  const { error } = await supabase.rpc('organo_admin_delete_banner', {
    p_session_token: getAdminToken(),
    p_id: id,
  });
  if (error) throw new Error(error.message);
}

/**
 * Faz upload real de imagem (produto ou banner) no Supabase Storage (bucket organo-media).
 */
export async function uploadOrganoImage(
  file: File,
  folder: 'products' | 'banners'
): Promise<string> {
  const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '');
  const safeName = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from('organo-media')
    .upload(safeName, file, {
      cacheControl: '31536000',
      upsert: false,
      contentType: file.type || undefined,
    });

  if (uploadError) {
    throw new Error('Erro no upload da imagem: ' + uploadError.message);
  }

  const { data } = supabase.storage.from('organo-media').getPublicUrl(safeName);
  return data.publicUrl;
}
