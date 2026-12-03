import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export function usePagination<T>(items: T[], pageSize = 10) {
  const [page, setPage] = useState(1);
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

  useEffect(() => {
    if (page > totalPages) {
      setPage(1);
    }
  }, [page, totalPages]);

  const safePage = Math.min(page, totalPages);

  const paginatedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, safePage, pageSize]);

  return {
    page: safePage,
    setPage,
    totalPages,
    totalItems,
    pageSize,
    paginatedItems,
  };
}

interface AdminPaginationProps {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize?: number;
  onPageChange: (nextPage: number) => void;
  itemLabel?: string;
}

export default function AdminPagination({
  page,
  totalPages,
  totalItems,
  pageSize = 10,
  onPageChange,
  itemLabel = 'registros',
}: AdminPaginationProps) {
  if (totalItems === 0) return null;

  const safeTotalPages = Math.max(1, totalPages);
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, totalItems);

  const goTo = (target: number) => {
    const clamped = Math.max(1, Math.min(safeTotalPages, target));
    if (clamped === page) return;
    onPageChange(clamped);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Monta lista compacta de páginas (ex: 1 ... 4 5 6 ... 12)
  const getPageNumbers = (): (number | 'ellipsis')[] => {
    if (safeTotalPages <= 7) {
      return Array.from({ length: safeTotalPages }, (_, i) => i + 1);
    }
    const pages: (number | 'ellipsis')[] = [1];
    if (page > 3) pages.push('ellipsis');
    const rangeStart = Math.max(2, page - 1);
    const rangeEnd = Math.min(safeTotalPages - 1, page + 1);
    for (let i = rangeStart; i <= rangeEnd; i++) pages.push(i);
    if (page < safeTotalPages - 2) pages.push('ellipsis');
    pages.push(safeTotalPages);
    return pages;
  };

  return (
    <div className="bg-white border border-[#E5E5E5] px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3">
      <p className="text-xs text-[#767676]">
        Mostrando <strong className="text-[#1A1A1A]">{start}–{end}</strong> de{' '}
        <strong className="text-[#1A1A1A]">{totalItems}</strong> {itemLabel}
      </p>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => goTo(page - 1)}
          disabled={page <= 1}
          className="px-2.5 py-1.5 text-xs border border-[#E5E5E5] text-[#4A4A4A] hover:bg-[#FAF9F6] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 transition-colors"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Anterior</span>
        </button>

        <div className="hidden sm:flex items-center gap-1">
          {getPageNumbers().map((p, idx) =>
            p === 'ellipsis' ? (
              <span key={`el-${idx}`} className="px-1.5 text-xs text-[#8A8A8A]">
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                onClick={() => goTo(p)}
                className={`min-w-[30px] h-[30px] px-2 text-xs border transition-colors ${
                  p === page
                    ? 'bg-[#1F361D] text-white border-[#1F361D] font-semibold'
                    : 'bg-white text-[#4A4A4A] border-[#E5E5E5] hover:bg-[#FAF9F6]'
                }`}
              >
                {p}
              </button>
            )
          )}
        </div>

        <span className="sm:hidden text-xs text-[#555555] px-2">
          {page} / {safeTotalPages}
        </span>

        <button
          type="button"
          onClick={() => goTo(page + 1)}
          disabled={page >= safeTotalPages}
          className="px-2.5 py-1.5 text-xs border border-[#E5E5E5] text-[#4A4A4A] hover:bg-[#FAF9F6] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 transition-colors"
        >
          <span>Próxima</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
