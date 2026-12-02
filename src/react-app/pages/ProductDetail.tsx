import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router';
import toast from 'react-hot-toast';
import {
  CreditCard,
  Truck,
  Plus,
  Minus,
  Image as ImageIcon,
  Sparkles,
} from 'lucide-react';
import StoreLayout from '@/react-app/components/StoreLayout';
import ProductCard from '@/react-app/components/ProductCard';
import { useAuth } from '@/react-app/hooks/useAuth';
import {
  type OrganoProduct,
  fetchProductBySlug,
  fetchPublicProducts,
  formatBRL,
  getDiscountPercentage,
} from '@/react-app/lib/organoCatalog';
import { addToOrganoCart } from '@/react-app/lib/organoCart';
import { calculateOrganoShipping, STORE_PICKUP_OPTION } from '@/react-app/lib/organoShipping';

interface ShippingOption {
  name: string;
  price: number;
  days: string;
}

/**
 * Página de Produto fiel ao Print 3 (Grupo Organo):
 * Foto grande à esquerda, Breadcrumb + Título + Preço/%OFF/Riscado + Parcelamento +
 * Seletor [- 1 +] colado no botão Comprar (#8C8356) + Accordion Meios de envio + Descrição Serifada.
 */
export default function ProductDetail() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAffiliate = user?.profile?.role === 'affiliate';

  const [product, setProduct] = useState<OrganoProduct | null>(null);
  const [related, setRelated] = useState<OrganoProduct[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeImage, setActiveImage] = useState<string>('');
  const [quantity, setQuantity] = useState(1);
  const [showInstallments, setShowInstallments] = useState(false);
  const [showShipping, setShowShipping] = useState(false);

  // Calculadora de CEP real (ViaCEP)
  const [cep, setCep] = useState('');
  const [cepLoading, setCepLoading] = useState(false);
  const [cepLocation, setCepLocation] = useState<string | null>(null);
  const [shippingOptions, setShippingOptions] = useState<ShippingOption[]>([]);

  useEffect(() => {
    if (!slug) return;
    let active = true;
    setLoading(true);

    Promise.all([
      fetchProductBySlug(slug),
      fetchPublicProducts({ limit: 5 }),
    ])
      .then(([prod, allProds]) => {
        if (!active) return;
        setProduct(prod);
        if (prod) {
          setActiveImage(prod.main_image_url || prod.gallery_urls[0] || '');
          setRelated(allProds.filter((p) => p.id !== prod.id).slice(0, 4));
        }
      })
      .catch((err) => console.error('[ProductDetail] Erro:', err))
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug]);

  const handleCalculateShipping = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = cep.replace(/\D/g, '');
    if (digits.length !== 8) {
      toast.error('Digite um CEP válido com 8 dígitos.');
      return;
    }
    setCepLoading(true);
    try {
      const [viaCepRes, meRes] = await Promise.all([
        fetch(`https://viacep.com.br/ws/${digits}/json/`)
          .then((r) => r.json())
          .catch(() => ({ erro: true })),
        calculateOrganoShipping(digits, [
          {
            id: product?.id || 'prod',
            weight_grams: product?.weight_grams || 500,
            width_cm: product?.width_cm || 12,
            height_cm: product?.height_cm || 18,
            length_cm: product?.length_cm || 16,
            quantity,
            price: product ? (isAffiliate ? product.member_price : product.retail_price) : 59,
          },
        ]),
      ]);

      if (!viaCepRes.erro && viaCepRes.localidade) {
        setCepLocation(`${viaCepRes.localidade} - ${viaCepRes.uf}`);
      } else {
        setCepLocation(`CEP ${digits.slice(0, 5)}-${digits.slice(5)}`);
      }

      const opts: ShippingOption[] = [
        ...meRes.options.map((o) => ({
          name: o.name,
          price: o.price,
          days: o.delivery_label,
        })),
        {
          name: STORE_PICKUP_OPTION.name,
          price: 0,
          days: STORE_PICKUP_OPTION.delivery_label,
        },
      ];
      setShippingOptions(opts);
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível calcular o frete no momento.');
      setShippingOptions([]);
    } finally {
      setCepLoading(false);
    }
  };

  const [addingToCart, setAddingToCart] = useState(false);

  const handleBuyClick = async () => {
    if (!product) return;
    if (product.stock_quantity <= 0) {
      toast.error('Produto temporariamente esgotado.');
      return;
    }
    setAddingToCart(true);
    try {
      await addToOrganoCart(product.id, quantity);
      toast.success(`${quantity}x ${product.name} adicionado ao carrinho!`);
      navigate('/carrinho');
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao adicionar ao carrinho.');
    } finally {
      setAddingToCart(false);
    }
  };

  if (loading) {
    return (
      <StoreLayout>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 lg:grid-cols-2 gap-12 animate-pulse">
          <div className="aspect-[4/5] bg-[#F2F2F0]" />
          <div className="space-y-4">
            <div className="h-3 bg-[#F2F2F0] w-1/3" />
            <div className="h-8 bg-[#F2F2F0] w-3/4" />
            <div className="h-6 bg-[#F2F2F0] w-1/4" />
            <div className="h-12 bg-[#F2F2F0] w-full mt-6" />
          </div>
        </div>
      </StoreLayout>
    );
  }

  if (!product) {
    return (
      <StoreLayout>
        <div className="max-w-2xl mx-auto px-4 py-24 text-center space-y-4">
          <h1 className="text-2xl font-medium text-[#1A1A1A]">Produto não encontrado</h1>
          <p className="text-sm text-[#767676]">
            Este item pode ter sido removido ou está temporariamente indisponível.
          </p>
          <Link to="/produtos" className="organo-btn-primary inline-block px-6 py-3 text-xs uppercase tracking-wider">
            Ver todos os produtos
          </Link>
        </div>
      </StoreLayout>
    );
  }

  const allImages = [
    ...(product.main_image_url ? [product.main_image_url] : []),
    ...product.gallery_urls.filter((u) => u && u !== product.main_image_url),
  ];

  const unitPrice = isAffiliate ? product.member_price : product.retail_price;
  const discount = !isAffiliate
    ? getDiscountPercentage(product.retail_price, product.compare_at_price)
    : null;
  const installmentVal = unitPrice / Math.max(1, product.installments_count);

  return (
    <StoreLayout>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-14 items-start">
          {/* COLUNA ESQUERDA: GALERIA DO PRODUTO */}
          <div className="space-y-3">
            <div className="aspect-[4/5] w-full bg-[#FAF9F6] overflow-hidden flex items-center justify-center">
              {activeImage ? (
                <img
                  src={activeImage}
                  alt={product.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <ImageIcon className="w-16 h-16 text-[#CCCCCC] stroke-[1.2]" />
              )}
            </div>

            {allImages.length > 1 && (
              <div className="grid grid-cols-5 gap-2.5">
                {allImages.map((imgUrl, idx) => (
                  <button
                    key={imgUrl + idx}
                    type="button"
                    onClick={() => setActiveImage(imgUrl)}
                    className={`aspect-square overflow-hidden border transition-colors ${
                      activeImage === imgUrl
                        ? 'border-[#1F361D]'
                        : 'border-[#E5E5E5] hover:border-[#999999]'
                    }`}
                  >
                    <img src={imgUrl} alt="" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* COLUNA DIREITA: INFORMAÇÕES E COMPRA (EXATAMENTE IGUAL AO PRINT 3) */}
          <div>
            {/* Breadcrumb */}
            <nav className="text-[11px] text-[#767676] mb-3 flex flex-wrap items-center gap-1.5">
              <Link to="/" className="hover:text-[#1A1A1A]">Início</Link>
              <span>·</span>
              <Link to="/produtos" className="hover:text-[#1A1A1A] uppercase">
                {product.category?.name || 'ORGANO'}
              </Link>
              <span>·</span>
              <span className="text-[#4A4A4A]">{product.name}</span>
            </nav>

            {/* Título */}
            <h1 className="text-2xl sm:text-[28px] font-normal text-[#1A1A1A] leading-snug">
              {product.name}
            </h1>

            {/* Preço + % OFF + Preço Riscado */}
            <div className="mt-4">
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <span className="text-2xl font-semibold text-[#1A1A1A]">
                  {formatBRL(unitPrice)}
                </span>
                {discount && (
                  <span className="text-xs text-[#767676] font-normal">
                    -{discount}% OFF
                  </span>
                )}
              </div>

              {!isAffiliate &&
                product.compare_at_price &&
                product.compare_at_price > product.retail_price && (
                  <p className="text-sm text-[#9A9A9A] line-through mt-0.5">
                    {formatBRL(product.compare_at_price)}
                  </p>
                )}

              {/* Benefício dinâmico do Participante MMN (lido do Supabase) */}
              {isAffiliate && product.commission_enabled && (
                <div className="mt-3 p-3 bg-[#FAF9F6] border border-[#1F361D]/20 text-xs text-[#1F361D] flex items-start gap-2">
                  <Sparkles className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">
                      Preço Participante Organo Conecta
                    </p>
                    <p className="text-[#4A4A4A] mt-0.5">
                      Você está comprando com valor exclusivo de participante — válido para sua ativação mensal.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Parcelamento + Ver mais detalhes */}
            <div className="mt-3 space-y-1">
              <p className="text-xs text-[#333333]">
                {product.installments_count} x de {formatBRL(installmentVal)}
              </p>
              <button
                type="button"
                onClick={() => setShowInstallments((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs text-[#4A4A4A] hover:text-[#1A1A1A]"
              >
                <CreditCard className="w-3.5 h-3.5 stroke-[1.5]" />
                <span className="underline">Ver mais detalhes</span>
              </button>

              {showInstallments && (
                <div className="mt-2 p-3 bg-[#FAF9F6] border border-[#E5E5E5] text-xs space-y-1">
                  <p className="font-medium text-[#1A1A1A] mb-1.5">Opções de pagamento (Mercado Pago)</p>
                  <p className="text-[#4A4A4A]">• PIX: {formatBRL(unitPrice * quantity)} (aprovação imediata)</p>
                  {Array.from({ length: Math.min(product.installments_count, 6) }).map((_, i) => {
                    const n = i + 1;
                    return (
                      <p key={n} className="text-[#767676]">
                        • {n}x de {formatBRL((unitPrice * quantity) / n)} no cartão
                      </p>
                    );
                  })}
                </div>
              )}
            </div>

            {/* SELETOR DE QUANTIDADE [- 1 +] + BOTÃO COMPRAR (#8C8356) */}
            <div className="mt-6 flex items-stretch gap-3">
              <div className="border border-[#DCDCDC] h-12 w-28 flex items-center justify-between px-3 select-none">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="text-[#4A4A4A] hover:text-[#1A1A1A] p-1"
                  aria-label="Diminuir quantidade"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="text-sm font-medium text-[#1A1A1A]">{quantity}</span>
                <button
                  type="button"
                  onClick={() =>
                    setQuantity((q) => Math.min(Math.max(1, product.stock_quantity), q + 1))
                  }
                  className="text-[#4A4A4A] hover:text-[#1A1A1A] p-1"
                  aria-label="Aumentar quantidade"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleBuyClick}
                disabled={product.stock_quantity <= 0 || addingToCart}
                className="flex-1 h-12 organo-btn-primary text-sm font-normal tracking-wide"
              >
                {addingToCart
                  ? 'Adicionando...'
                  : product.stock_quantity > 0
                    ? 'Comprar'
                    : 'Produto Esgotado'}
              </button>
            </div>

            {/* ACCORDION: MEIOS DE ENVIO + */}
            <div className="mt-7 border-t border-b border-[#EFEFEF]">
              <button
                type="button"
                onClick={() => setShowShipping((v) => !v)}
                className="w-full py-4 flex items-center justify-between text-xs text-[#1A1A1A] hover:text-[#1F361D]"
              >
                <span className="inline-flex items-center gap-2 font-normal">
                  <Truck className="w-4 h-4 stroke-[1.5]" />
                  <span>Meios de envio</span>
                </span>
                {showShipping ? <Minus className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              </button>

              {showShipping && (
                <div className="pb-4 space-y-3">
                  <form onSubmit={handleCalculateShipping} className="flex gap-2">
                    <input
                      type="text"
                      value={cep}
                      onChange={(e) => setCep(e.target.value)}
                      placeholder="Digite seu CEP (ex: 01310-100)"
                      maxLength={9}
                      className="organo-input text-xs py-2"
                    />
                    <button
                      type="submit"
                      disabled={cepLoading}
                      className="organo-btn-outline px-4 py-2 text-xs shrink-0"
                    >
                      {cepLoading ? 'Calculando...' : 'Calcular'}
                    </button>
                  </form>

                  {cepLocation && (
                    <div className="text-xs space-y-2 pt-1">
                      <p className="text-[#767676]">
                        Entrega para <strong className="text-[#1A1A1A]">{cepLocation}</strong>:
                      </p>
                      {shippingOptions.map((opt) => (
                        <div
                          key={opt.name}
                          className="flex items-center justify-between py-2 px-3 bg-[#FAF9F6] border border-[#EFEFEF]"
                        >
                          <div>
                            <p className="font-medium text-[#1A1A1A]">{opt.name}</p>
                            <p className="text-[11px] text-[#767676]">{opt.days}</p>
                          </div>
                          <span className="font-semibold text-[#1A1A1A]">{formatBRL(opt.price)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* DESCRIÇÃO EM FONTE EDITORIAL SERIFADA (IGUAL AO PRINT 3) */}
            {(product.description || product.short_description) && (
              <div className="mt-7 space-y-3">
                <h2 className="text-xs font-normal text-[#4A4A4A]">Descrição</h2>
                <div className="organo-editorial text-[15px] leading-[1.75] text-[#222222] whitespace-pre-line">
                  {product.description || product.short_description}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* PRODUTOS RELACIONADOS */}
        {related.length > 0 && (
          <section className="mt-20 pt-12 border-t border-[#EFEFEF]">
            <h2 className="text-xl font-medium text-[#1A1A1A] text-center mb-10">
              Você também pode gostar
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-x-5 gap-y-9">
              {related.map((item) => (
                <ProductCard key={item.id} product={item} isAffiliate={isAffiliate} />
              ))}
            </div>
          </section>
        )}
      </div>
    </StoreLayout>
  );
}
