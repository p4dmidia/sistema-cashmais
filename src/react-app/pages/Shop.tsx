import { useEffect, useState, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import StoreLayout from '@/react-app/components/StoreLayout';
import ProductCard from '@/react-app/components/ProductCard';
import { useAuth } from '@/react-app/hooks/useAuth';
import {
  type OrganoCategory,
  type OrganoProduct,
  type ProductFilters,
  fetchPublicCategories,
  fetchPublicProducts,
} from '@/react-app/lib/organoCatalog';

export default function Shop() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const isAffiliate = user?.profile?.role === 'affiliate';

  const [categories, setCategories] = useState<OrganoCategory[]>([]);
  const [products, setProducts] = useState<OrganoProduct[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchText, setSearchText] = useState(searchParams.get('q') || '');
  const [selectedCategory, setSelectedCategory] = useState(searchParams.get('categoria') || '');
  const [sort, setSort] = useState<ProductFilters['sort']>(
    (searchParams.get('ordem') as ProductFilters['sort']) || 'featured'
  );
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [showFiltersMobile, setShowFiltersMobile] = useState(false);

  useEffect(() => {
    setSearchText(searchParams.get('q') || '');
    setSelectedCategory(searchParams.get('categoria') || '');
    const ord = searchParams.get('ordem') as ProductFilters['sort'];
    if (ord) setSort(ord);
  }, [searchParams]);

  useEffect(() => {
    fetchPublicCategories().then(setCategories).catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);

    fetchPublicProducts({
      search: searchText || undefined,
      categorySlug: selectedCategory || undefined,
      sort,
      minPrice: minPrice ? parseFloat(minPrice) : undefined,
      maxPrice: maxPrice ? parseFloat(maxPrice) : undefined,
    })
      .then((items) => {
        if (active) setProducts(items);
      })
      .catch((err) => console.error('[Shop] Erro ao carregar produtos:', err))
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [searchText, selectedCategory, sort, minPrice, maxPrice]);

  const clearFilters = () => {
    setSearchText('');
    setSelectedCategory('');
    setSort('featured');
    setMinPrice('');
    setMaxPrice('');
    setSearchParams({});
  };

  const hasActiveFilters = useMemo(
    () => Boolean(searchText || selectedCategory || minPrice || maxPrice || sort !== 'featured'),
    [searchText, selectedCategory, minPrice, maxPrice, sort]
  );

  return (
    <StoreLayout>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        {/* Cabeçalho */}
        <div className="text-center mb-10 space-y-2">
          <h1 className="text-2xl sm:text-3xl font-medium text-[#1A1A1A]">Produtos</h1>
          <p className="text-xs text-[#767676]">
            {products.length} {products.length === 1 ? 'produto encontrado' : 'produtos encontrados'}
          </p>
        </div>

        {/* Barra de Filtros e Ordenação */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 mb-8 border-b border-[#EFEFEF]">
          {/* Categorias em pills minimalistas */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setSelectedCategory('')}
              className={`px-3.5 py-2 text-xs transition-colors border ${
                selectedCategory === ''
                  ? 'bg-[#1F361D] text-white border-[#1F361D]'
                  : 'bg-white text-[#4A4A4A] border-[#E5E5E5] hover:border-[#1A1A1A]'
              }`}
            >
              Todos
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.slug)}
                className={`px-3.5 py-2 text-xs transition-colors border ${
                  selectedCategory === cat.slug
                    ? 'bg-[#1F361D] text-white border-[#1F361D]'
                    : 'bg-white text-[#4A4A4A] border-[#E5E5E5] hover:border-[#1A1A1A]'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          {/* Controles direita */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => setShowFiltersMobile((v) => !v)}
              className="organo-btn-outline px-3 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filtrar preço</span>
            </button>

            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as ProductFilters['sort'])}
              className="organo-input w-auto py-2 text-xs"
            >
              <option value="featured">Ordenar: Destaques</option>
              <option value="newest">Mais recentes</option>
              <option value="bestseller">Mais vendidos</option>
              <option value="price_asc">Menor preço</option>
              <option value="price_desc">Maior preço</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="text-xs text-[#767676] hover:text-[#1A1A1A] inline-flex items-center gap-1 underline"
              >
                <X className="w-3.5 h-3.5" />
                <span>Limpar</span>
              </button>
            )}
          </div>
        </div>

        {/* Painel expansível de busca + faixa de preço */}
        {showFiltersMobile && (
          <div className="mb-8 p-5 bg-[#FAF9F6] border border-[#E5E5E5] grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-[11px] uppercase tracking-wider text-[#767676] mb-1">
                Buscar por nome
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#767676] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Ex: Amargol"
                  className="organo-input pl-8 py-2 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] uppercase tracking-wider text-[#767676] mb-1">
                Preço mínimo (R$)
              </label>
              <input
                type="number"
                min={0}
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
                placeholder="0,00"
                className="organo-input py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] uppercase tracking-wider text-[#767676] mb-1">
                Preço máximo (R$)
              </label>
              <input
                type="number"
                min={0}
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="500,00"
                className="organo-input py-2 text-xs"
              />
            </div>
          </div>
        )}

        {/* Grade de Produtos */}
        {loading ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="animate-pulse space-y-3">
                <div className="aspect-[4/5] bg-[#F2F2F0]" />
                <div className="h-3.5 bg-[#F2F2F0] w-3/4" />
                <div className="h-4 bg-[#F2F2F0] w-1/2" />
              </div>
            ))}
          </div>
        ) : products.length === 0 ? (
          <div className="py-20 text-center border border-[#EFEFEF] bg-[#FAF9F6] space-y-3">
            <p className="text-sm font-medium text-[#1A1A1A]">
              Nenhum produto encontrado com os filtros atuais.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="organo-btn-primary px-5 py-2.5 text-xs uppercase tracking-wider"
              >
                Ver todos os produtos
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-x-5 gap-y-10">
            {products.map((product) => (
              <ProductCard key={product.id} product={product} isAffiliate={isAffiliate} />
            ))}
          </div>
        )}
      </div>
    </StoreLayout>
  );
}
