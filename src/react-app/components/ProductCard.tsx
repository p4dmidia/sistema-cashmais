import { Link } from 'react-router';
import { Image as ImageIcon } from 'lucide-react';
import {
  type OrganoProduct,
  formatBRL,
  getDiscountPercentage,
} from '@/react-app/lib/organoCatalog';

interface ProductCardProps {
  product: OrganoProduct;
  isAffiliate?: boolean;
}

/**
 * Card de produto minimalista fiel ao Print 2 (Grupo Organo):
 * Foto limpa sem borda pesada, título abaixo, preço em negrito + % OFF inline + preço riscado.
 */
export default function ProductCard({ product, isAffiliate = false }: ProductCardProps) {
  const displayPrice = isAffiliate ? product.member_price : product.retail_price;
  const discount = !isAffiliate
    ? getDiscountPercentage(product.retail_price, product.compare_at_price)
    : null;

  return (
    <Link
      to={`/produto/${product.slug}`}
      className="group block text-left"
    >
      <div className="aspect-[4/5] w-full bg-[#FAF9F6] overflow-hidden relative">
        {product.main_image_url ? (
          <img
            src={product.main_image_url}
            alt={product.name}
            loading="lazy"
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[#C8C8C8]">
            <ImageIcon className="w-10 h-10 stroke-[1.2]" />
          </div>
        )}

        {product.stock_quantity <= 0 && (
          <span className="absolute top-2.5 left-2.5 bg-white/90 text-[#555555] text-[10px] uppercase tracking-wider px-2.5 py-1 font-medium">
            Esgotado
          </span>
        )}
      </div>

      <div className="pt-3 space-y-1">
        <h3 className="text-[13px] font-normal text-[#333333] group-hover:text-[#1F361D] transition-colors leading-snug line-clamp-2">
          {product.name}
        </h3>

        <div className="flex items-baseline gap-1.5 flex-wrap">
          <span className="text-[14px] font-semibold text-[#1A1A1A]">
            {formatBRL(displayPrice)}
          </span>
          {discount && (
            <span className="text-[11px] font-normal text-[#767676]">
              -{discount}% OFF
            </span>
          )}
          {isAffiliate && (
            <span className="text-[10px] font-medium text-[#1F361D] bg-[#1F361D]/10 px-1.5 py-0.5">
              Participante
            </span>
          )}
        </div>

        {!isAffiliate &&
          product.compare_at_price &&
          product.compare_at_price > product.retail_price && (
            <p className="text-[12px] text-[#9A9A9A] line-through leading-none">
              {formatBRL(product.compare_at_price)}
            </p>
          )}
      </div>
    </Link>
  );
}
