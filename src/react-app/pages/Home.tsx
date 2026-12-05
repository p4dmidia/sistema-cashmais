import { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router';
import { ChevronLeft, ChevronRight, ArrowRight } from 'lucide-react';
import StoreLayout from '@/react-app/components/StoreLayout';
import ProductCard from '@/react-app/components/ProductCard';
import OrganoLogo from '@/react-app/components/OrganoLogo';
import { useAuth } from '@/react-app/hooks/useAuth';
import {
  type OrganoBanner,
  type OrganoProduct,
  fetchPublicBanners,
  fetchPublicProducts,
  getCachedPublicBanners,
  getCachedPublicProducts,
} from '@/react-app/lib/organoCatalog';

export default function Home() {
  const { user } = useAuth();
  const isAffiliate = user?.profile?.role === 'affiliate';

  const [banners, setBanners] = useState<OrganoBanner[]>(() => getCachedPublicBanners());
  const [products, setProducts] = useState<OrganoProduct[]>(() => getCachedPublicProducts());
  const [loadingBanners, setLoadingBanners] = useState(() => getCachedPublicBanners().length === 0);
  const [loadingProducts, setLoadingProducts] = useState(() => getCachedPublicProducts().length === 0);
  const [currentSlide, setCurrentSlide] = useState(0);

  useEffect(() => {
    let active = true;

    fetchPublicBanners()
      .then((b) => {
        if (!active) return;
        setBanners(b);
        setCurrentSlide((prev) => (b.length > 0 && prev >= b.length ? 0 : prev));
      })
      .catch((err) => console.error('[Home] Erro ao carregar banners:', err))
      .finally(() => {
        if (active) setLoadingBanners(false);
      });

    fetchPublicProducts()
      .then((p) => {
        if (!active) return;
        setProducts(p);
      })
      .catch((err) => console.error('[Home] Erro ao carregar produtos:', err))
      .finally(() => {
        if (active) setLoadingProducts(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Carrossel automático de banners (a cada 5 segundos)
  useEffect(() => {
    if (banners.length <= 1) return;
    const timer = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % banners.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [banners.length]);

  const featuredProducts = useMemo(() => {
    const flagged = products.filter((p) => p.is_featured);
    return flagged.length > 0 ? flagged.slice(0, 8) : products.slice(0, 8);
  }, [products]);

  const launchProducts = useMemo(
    () => products.filter((p) => p.is_launch).slice(0, 8),
    [products]
  );

  const bestsellerProducts = useMemo(
    () => products.filter((p) => p.is_bestseller).slice(0, 8),
    [products]
  );

  const prevSlide = () =>
    setCurrentSlide((prev) => (prev - 1 + banners.length) % banners.length);
  const nextSlide = () =>
    setCurrentSlide((prev) => (prev + 1) % banners.length);

  return (
    <StoreLayout>
      {/* CARROSSEL HERO AUTOMÁTICO (LARGURA TOTAL — FIEL AO PRINT 1) */}
      <section className="relative w-full overflow-hidden bg-[#F5F2EB]">
        {banners.length > 0 ? (
          <div className="relative w-full">
            <div className="relative w-full aspect-video overflow-hidden">
              {banners.map((banner, idx) => {
                const isActive = idx === currentSlide;
                const content = (
                  <picture className="block w-full h-full">
                    {banner.image_mobile_url && (
                      <source media="(max-width: 640px)" srcSet={banner.image_mobile_url} />
                    )}
                    <img
                      src={banner.image_desktop_url}
                      alt={banner.title}
                      loading={idx === 0 ? 'eager' : 'lazy'}
                      decoding={idx === 0 ? 'sync' : 'async'}
                      fetchPriority={idx === 0 ? 'high' : 'low'}
                      className="w-full h-full object-cover"
                    />
                  </picture>
                );

                return (
                  <div
                    key={banner.id}
                    className={`absolute inset-0 transition-opacity duration-700 ${
                      isActive ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
                    }`}
                  >
                    {banner.link_url ? (
                      <Link to={banner.link_url} className="block w-full h-full">
                        {content}
                      </Link>
                    ) : (
                      content
                    )}
                  </div>
                );
              })}
            </div>

            {banners.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={prevSlide}
                  aria-label="Banner anterior"
                  className="absolute left-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 bg-white/80 hover:bg-white text-[#1A1A1A] flex items-center justify-center transition-colors"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={nextSlide}
                  aria-label="Próximo banner"
                  className="absolute right-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 bg-white/80 hover:bg-white text-[#1A1A1A] flex items-center justify-center transition-colors"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2">
                  {banners.map((b, idx) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setCurrentSlide(idx)}
                      aria-label={`Ir para slide ${idx + 1}`}
                      className={`h-2 rounded-full transition-all ${
                        idx === currentSlide
                          ? 'w-7 bg-[#1F361D]'
                          : 'w-2 bg-white/80 hover:bg-white'
                      }`}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        ) : loadingBanners ? (
          /* Skeleton proporcional (aspect-video) enquanto busca os banners no primeiro acesso — evita flash da tela estática */
          <div className="relative w-full aspect-video bg-[#EFECE4] animate-pulse" />
        ) : (
          /* Hero editorial padrão somente se não houver nenhum banner ativo cadastrado no Admin */
          <div className="w-full bg-gradient-to-r from-[#EFE6D5] via-[#F5EFE3] to-[#E6DFCE] border-b border-[#EAE5D9]">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-24 flex flex-col items-center text-center">
              <OrganoLogo variant="full" className="mb-5" />
              <div className="w-24 h-px bg-[#6F8241]/60 my-2" />
              <p className="text-sm sm:text-base tracking-[0.22em] uppercase text-[#5C6B3B] font-normal mt-2">
                Natural é cuidar do que importa
              </p>
              <p className="organo-editorial text-sm sm:text-base text-[#4A4A4A] max-w-xl mt-4">
                Conheça a linha de produtos naturais do Grupo Organo e descubra como participar da Organo Conecta.
              </p>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <Link
                  to="/produtos"
                  className="organo-btn-primary px-8 py-3 text-xs uppercase tracking-[0.14em]"
                >
                  Ver Produtos
                </Link>
                {!user && (
                  <Link
                    to="/cadastro"
                    className="organo-btn-outline px-8 py-3 text-xs uppercase tracking-[0.14em]"
                  >
                    Seja um Participante
                  </Link>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* SEÇÃO: DESTAQUES (FIEL AO PRINT 2) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-14 pb-8">
        <h2 className="text-xl sm:text-2xl font-medium text-[#1A1A1A] text-center mb-10">
          Destaques
        </h2>

        {loadingProducts ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="animate-pulse space-y-3">
                <div className="aspect-[4/5] bg-[#F2F2F0]" />
                <div className="h-3.5 bg-[#F2F2F0] w-3/4" />
                <div className="h-4 bg-[#F2F2F0] w-1/2" />
              </div>
            ))}
          </div>
        ) : featuredProducts.length === 0 ? (
          <div className="text-center py-12 border border-[#EFEFEF] bg-[#FAF9F6]">
            <p className="text-sm text-[#555555]">
              Nenhum produto publicado ainda. Cadastre os produtos no Painel Administrativo.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-x-5 gap-y-9">
            {featuredProducts.map((product) => (
              <ProductCard key={product.id} product={product} isAffiliate={isAffiliate} />
            ))}
          </div>
        )}
      </section>

      {/* SEÇÃO: LANÇAMENTOS */}
      {launchProducts.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 border-t border-[#F2F2F2]">
          <div className="flex items-center justify-center relative mb-10">
            <h2 className="text-xl sm:text-2xl font-medium text-[#1A1A1A] text-center">
              Lançamentos
            </h2>
            <Link
              to="/produtos?ordem=newest"
              className="hidden sm:inline-flex items-center gap-1 text-xs text-[#767676] hover:text-[#1F361D] absolute right-0"
            >
              <span>Ver todos</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-x-5 gap-y-9">
            {launchProducts.map((product) => (
              <ProductCard key={product.id} product={product} isAffiliate={isAffiliate} />
            ))}
          </div>
        </section>
      )}

      {/* SEÇÃO: MAIS VENDIDOS */}
      {bestsellerProducts.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 border-t border-[#F2F2F2]">
          <div className="flex items-center justify-center relative mb-10">
            <h2 className="text-xl sm:text-2xl font-medium text-[#1A1A1A] text-center">
              Mais Vendidos
            </h2>
            <Link
              to="/produtos?ordem=bestseller"
              className="hidden sm:inline-flex items-center gap-1 text-xs text-[#767676] hover:text-[#1F361D] absolute right-0"
            >
              <span>Ver todos</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-x-5 gap-y-9">
            {bestsellerProducts.map((product) => (
              <ProductCard key={product.id} product={product} isAffiliate={isAffiliate} />
            ))}
          </div>
        </section>
      )}
    </StoreLayout>
  );
}
