import { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router';
import toast from 'react-hot-toast';
import {
  Package,
  Plus,
  Search,
  Edit3,
  Trash2,
  Upload,
  X,
  CheckCircle2,
  EyeOff,
  Tag,
  Sparkles,
  Image as ImageIcon,
  RefreshCw,
  Layers,
} from 'lucide-react';
import AdminLayout from '@/react-app/components/AdminLayout';
import WithAdminAuth from './withAdminAuth';
import AdminPagination, { usePagination } from '@/react-app/components/admin/AdminPagination';
import {
  type OrganoCommissionProfile,
  fetchAdminCommissionProfiles,
} from '@/react-app/lib/organoRules';
import {
  type OrganoProduct,
  type OrganoCategory,
  fetchAdminProducts,
  saveAdminProduct,
  toggleAdminProduct,
  deleteAdminProduct,
  fetchAdminCategories,
  saveAdminCategory,
  deleteAdminCategory,
  uploadOrganoImage,
  formatBRL,
  getDiscountPercentage,
} from '@/react-app/lib/organoCatalog';

type Tab = 'products' | 'categories';

const EMPTY_PRODUCT: Partial<OrganoProduct> = {
  name: '',
  slug: '',
  sku: '',
  category_id: null,
  commission_profile_id: null,
  short_description: '',
  description: '',
  main_image_url: '',
  gallery_urls: [],
  retail_price: 37.9,
  compare_at_price: 45.9,
  member_price: 65.0,
  installments_count: 9,
  stock_quantity: 100,
  weight_grams: 500,
  width_cm: 10,
  height_cm: 20,
  length_cm: 10,
  is_active: true,
  is_featured: true,
  is_launch: false,
  is_bestseller: false,
  is_starter_kit_eligible: true,
  commission_enabled: true,
  display_order: 0,
};

function ProductsManagementContent() {
  const [activeTab, setActiveTab] = useState<Tab>('products');
  const [products, setProducts] = useState<OrganoProduct[]>([]);
  const [categories, setCategories] = useState<OrganoCategory[]>([]);
  const [commissionProfiles, setCommissionProfiles] = useState<OrganoCommissionProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterKit, setFilterKit] = useState<'all' | 'kit' | 'active' | 'inactive'>('all');

  // Product modal
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<Partial<OrganoProduct>>(EMPTY_PRODUCT);
  const [saving, setSaving] = useState(false);
  const [uploadingMain, setUploadingMain] = useState(false);
  const [uploadingGallery, setUploadingGallery] = useState(false);

  // Category modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [catForm, setCatForm] = useState<Partial<OrganoCategory>>({
    name: '',
    slug: '',
    description: '',
    display_order: 0,
    is_active: true,
  });
  const [savingCat, setSavingCat] = useState(false);

  useEffect(() => {
    loadAll();
  }, []);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [prods, cats, profs] = await Promise.all([
        fetchAdminProducts(),
        fetchAdminCategories(),
        fetchAdminCommissionProfiles().catch(() => []),
      ]);
      setProducts(prods);
      setCategories(cats);
      setCommissionProfiles(profs);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao carregar catálogo do Supabase.');
    } finally {
      setLoading(false);
    }
  };

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (filterKit === 'kit' && !p.is_starter_kit_eligible) return false;
      if (filterKit === 'active' && !p.is_active) return false;
      if (filterKit === 'inactive' && p.is_active) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          (p.sku || '').toLowerCase().includes(q) ||
          (p.category?.name || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [products, search, filterKit]);

  const starterKitCount = useMemo(
    () => products.filter((p) => p.is_active && p.is_starter_kit_eligible).length,
    [products]
  );

  const openNewProduct = () => {
    setForm({
      ...EMPTY_PRODUCT,
      category_id: categories[0]?.id || null,
      display_order: products.length + 1,
    });
    setModalOpen(true);
  };

  const openEditProduct = (product: OrganoProduct) => {
    setForm({ ...product });
    setModalOpen(true);
  };

  const handleMainImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingMain(true);
    try {
      const url = await uploadOrganoImage(file, 'products');
      setForm((prev) => ({ ...prev, main_image_url: url }));
      toast.success('Imagem principal enviada ao Supabase Storage!');
    } catch (err: any) {
      toast.error(err?.message || 'Erro no upload da imagem.');
    } finally {
      setUploadingMain(false);
      e.target.value = '';
    }
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setUploadingGallery(true);
    try {
      const uploaded: string[] = [];
      for (const f of files) {
        const url = await uploadOrganoImage(f, 'products');
        uploaded.push(url);
      }
      setForm((prev) => ({
        ...prev,
        gallery_urls: [...(prev.gallery_urls || []), ...uploaded],
      }));
      toast.success(`${uploaded.length} imagem(ns) adicionada(s) à galeria!`);
    } catch (err: any) {
      toast.error(err?.message || 'Erro no upload da galeria.');
    } finally {
      setUploadingGallery(false);
      e.target.value = '';
    }
  };

  const removeGalleryImage = (idx: number) => {
    setForm((prev) => ({
      ...prev,
      gallery_urls: (prev.gallery_urls || []).filter((_, i) => i !== idx),
    }));
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name?.trim()) {
      toast.error('Informe o nome do produto.');
      return;
    }
    setSaving(true);
    try {
      await saveAdminProduct(form);
      toast.success(form.id ? 'Produto atualizado no Supabase!' : 'Produto criado no Supabase!');
      setModalOpen(false);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar produto.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (product: OrganoProduct) => {
    try {
      await toggleAdminProduct(product.id, !product.is_active);
      toast.success(product.is_active ? 'Produto desativado.' : 'Produto ativado.');
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao alterar status.');
    }
  };

  const handleDeleteProduct = async (product: OrganoProduct) => {
    if (!confirm(`Excluir permanentemente o produto "${product.name}"?`)) return;
    try {
      await deleteAdminProduct(product.id);
      toast.success('Produto removido do Supabase.');
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao excluir produto.');
    }
  };

  // Categorias
  const openNewCategory = () => {
    setCatForm({ name: '', slug: '', description: '', display_order: categories.length + 1, is_active: true });
    setCatModalOpen(true);
  };

  const openEditCategory = (cat: OrganoCategory) => {
    setCatForm({ ...cat });
    setCatModalOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catForm.name?.trim()) {
      toast.error('Informe o nome da categoria.');
      return;
    }
    setSavingCat(true);
    try {
      await saveAdminCategory(catForm);
      toast.success('Categoria salva no Supabase!');
      setCatModalOpen(false);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar categoria.');
    } finally {
      setSavingCat(false);
    }
  };

  const handleDeleteCategory = async (cat: OrganoCategory) => {
    if (!confirm(`Excluir a categoria "${cat.name}"? Os produtos vinculados ficarão sem categoria.`)) return;
    try {
      await deleteAdminCategory(cat.id);
      toast.success('Categoria removida.');
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao excluir categoria.');
    }
  };

  const liveDiscount = getDiscountPercentage(
    Number(form.retail_price || 0),
    form.compare_at_price ? Number(form.compare_at_price) : null
  );

  const productsPagination = usePagination(filteredProducts, 10);
  const categoriesPagination = usePagination(categories, 10);

  return (
    <AdminLayout theme="organo">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[#E5E5E5] pb-5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold mb-1">
              E-commerce Organo Conecta
            </p>
            <h1 className="text-2xl font-semibold text-[#1A1A1A]">
              Gestão de Produtos e Categorias
            </h1>
            <p className="text-sm text-[#767676] mt-1">
              Cadastre os produtos da loja, defina preços de varejo e participante, vitrines e as opções do kit de cadastro.
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={loadAll}
              disabled={loading}
              className="organo-btn-outline px-3 py-2.5 text-xs inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
            {activeTab === 'products' ? (
              <button
                type="button"
                onClick={openNewProduct}
                className="organo-btn-primary px-4 py-2.5 text-xs uppercase tracking-wider inline-flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                <span>Novo Produto</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={openNewCategory}
                className="organo-btn-primary px-4 py-2.5 text-xs uppercase tracking-wider inline-flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                <span>Nova Categoria</span>
              </button>
            )}
          </div>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-[#E5E5E5] p-4">
            <p className="text-[11px] uppercase tracking-wider text-[#767676]">Total de Produtos</p>
            <p className="text-2xl font-semibold text-[#1A1A1A] mt-1">{products.length}</p>
          </div>
          <div className="bg-white border border-[#E5E5E5] p-4">
            <p className="text-[11px] uppercase tracking-wider text-[#767676]">Ativos na Loja</p>
            <p className="text-2xl font-semibold text-[#1F361D] mt-1">
              {products.filter((p) => p.is_active).length}
            </p>
          </div>
          <div className="bg-white border border-[#E5E5E5] p-4">
            <p className="text-[11px] uppercase tracking-wider text-[#767676]">Kit Cadastro (Meta: 6)</p>
            <p className="text-2xl font-semibold text-[#8C8356] mt-1">{starterKitCount}</p>
          </div>
          <div className="bg-white border border-[#E5E5E5] p-4">
            <p className="text-[11px] uppercase tracking-wider text-[#767676]">Categorias</p>
            <p className="text-2xl font-semibold text-[#1A1A1A] mt-1">{categories.length}</p>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 border-b border-[#E5E5E5]">
          <button
            type="button"
            onClick={() => setActiveTab('products')}
            className={`px-4 py-2.5 text-xs font-medium inline-flex items-center gap-2 border-b-2 transition-colors ${
              activeTab === 'products'
                ? 'border-[#1F361D] text-[#1F361D] bg-white'
                : 'border-transparent text-[#767676] hover:text-[#1A1A1A]'
            }`}
          >
            <Package className="w-4 h-4" />
            <span>Produtos ({products.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('categories')}
            className={`px-4 py-2.5 text-xs font-medium inline-flex items-center gap-2 border-b-2 transition-colors ${
              activeTab === 'categories'
                ? 'border-[#1F361D] text-[#1F361D] bg-white'
                : 'border-transparent text-[#767676] hover:text-[#1A1A1A]'
            }`}
          >
            <Tag className="w-4 h-4" />
            <span>Categorias ({categories.length})</span>
          </button>
        </div>

        {loading ? (
          <div className="bg-white border border-[#E5E5E5] p-16 flex justify-center">
            <div className="w-7 h-7 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : activeTab === 'products' ? (
          <div className="space-y-4">
            {/* Search & filters */}
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#767676] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por nome, SKU ou categoria..."
                  className="organo-input pl-9"
                />
              </div>
              <div className="flex gap-1.5 flex-wrap">
                {(
                  [
                    { id: 'all', label: 'Todos' },
                    { id: 'kit', label: 'Kit Cadastro' },
                    { id: 'active', label: 'Ativos' },
                    { id: 'inactive', label: 'Inativos' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilterKit(f.id)}
                    className={`px-3 py-2 text-xs border transition-colors ${
                      filterKit === f.id
                        ? 'bg-[#1F361D] text-white border-[#1F361D]'
                        : 'bg-white text-[#4A4A4A] border-[#E5E5E5] hover:border-[#1A1A1A]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Table */}
            {filteredProducts.length === 0 ? (
              <div className="bg-white border border-[#E5E5E5] p-12 text-center space-y-3">
                <Package className="w-10 h-10 text-[#BDBDBD] mx-auto" />
                <p className="text-sm font-medium text-[#1A1A1A]">Nenhum produto cadastrado</p>
                <p className="text-xs text-[#767676]">
                  Clique em <strong>Novo Produto</strong> para cadastrar os produtos do Grupo Organo.
                </p>
              </div>
            ) : (
              <div className="bg-white border border-[#E5E5E5] overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E5E5E5] text-[11px] uppercase tracking-wider text-[#767676] bg-[#FAF9F6]">
                      <th className="py-3 px-4">Produto</th>
                      <th className="py-3 px-3">Varejo</th>
                      <th className="py-3 px-3">Participante</th>
                      <th className="py-3 px-3">Estoque</th>
                      <th className="py-3 px-3">Vitrines / Kit</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F0F0] text-xs">
                    {productsPagination.paginatedItems.map((p) => {
                      const off = getDiscountPercentage(p.retail_price, p.compare_at_price);
                      return (
                        <tr key={p.id} className="hover:bg-[#FAF9F6]/60">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3">
                              <div className="w-12 h-12 bg-[#FAF9F6] border border-[#E5E5E5] shrink-0 overflow-hidden flex items-center justify-center">
                                {p.main_image_url ? (
                                  <img
                                    src={p.main_image_url}
                                    alt={p.name}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <ImageIcon className="w-5 h-5 text-[#BDBDBD]" />
                                )}
                              </div>
                              <div>
                                <p className="font-medium text-[#1A1A1A]">{p.name}</p>
                                <p className="text-[11px] text-[#767676]">
                                  {p.category?.name || 'Sem categoria'}
                                  {p.sku ? ` • SKU: ${p.sku}` : ''}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <p className="font-semibold text-[#1A1A1A]">{formatBRL(p.retail_price)}</p>
                            {p.compare_at_price && p.compare_at_price > p.retail_price && (
                              <p className="text-[11px] text-[#767676]">
                                <span className="line-through">{formatBRL(p.compare_at_price)}</span>
                                {off ? <span className="ml-1 text-[#1F361D] font-medium">-{off}%</span> : null}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <p className="font-semibold text-[#1F361D]">{formatBRL(p.member_price)}</p>
                            <p className="text-[10px] text-[#767676]">
                              {!p.commission_enabled
                                ? 'Sem comissão'
                                : p.commission_profile_id
                                  ? commissionProfiles.find((cp) => cp.id === p.commission_profile_id)?.name || 'Grupo personalizado'
                                  : 'Regra Padrão'}
                            </p>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap font-medium text-[#1A1A1A]">
                            {p.stock_quantity} un
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex flex-wrap gap-1">
                              {p.is_starter_kit_eligible && (
                                <span className="px-2 py-0.5 text-[10px] bg-[#1F361D] text-white font-medium">
                                  Kit R$200
                                </span>
                              )}
                              {p.is_featured && (
                                <span className="px-2 py-0.5 text-[10px] bg-[#8C8356]/15 text-[#787046] font-medium">
                                  Destaque
                                </span>
                              )}
                              {p.is_launch && (
                                <span className="px-2 py-0.5 text-[10px] bg-[#6F8241]/15 text-[#1F361D] font-medium">
                                  Lançamento
                                </span>
                              )}
                              {p.is_bestseller && (
                                <span className="px-2 py-0.5 text-[10px] bg-amber-100 text-amber-800 font-medium">
                                  Mais Vendido
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleToggleStatus(p)}
                              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border ${
                                p.is_active
                                  ? 'border-[#1F361D]/30 bg-[#1F361D]/5 text-[#1F361D]'
                                  : 'border-[#E5E5E5] bg-[#F5F5F5] text-[#767676]'
                              }`}
                            >
                              {p.is_active ? (
                                <>
                                  <CheckCircle2 className="w-3 h-3" />
                                  Ativo
                                </>
                              ) : (
                                <>
                                  <EyeOff className="w-3 h-3" />
                                  Inativo
                                </>
                              )}
                            </button>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openEditProduct(p)}
                                className="p-1.5 text-[#4A4A4A] hover:text-[#1F361D] border border-[#E5E5E5] hover:border-[#1F361D]"
                                title="Editar"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteProduct(p)}
                                className="p-1.5 text-[#767676] hover:text-red-600 border border-[#E5E5E5] hover:border-red-300"
                                title="Excluir"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <AdminPagination
              page={productsPagination.page}
              totalPages={productsPagination.totalPages}
              totalItems={productsPagination.totalItems}
              pageSize={productsPagination.pageSize}
              onPageChange={productsPagination.setPage}
              itemLabel="produtos"
            />
          </div>
        ) : (
          /* ABA CATEGORIAS */
          <div className="space-y-4">
          <div className="bg-white border border-[#E5E5E5] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E5E5] text-[11px] uppercase tracking-wider text-[#767676] bg-[#FAF9F6]">
                  <th className="py-3 px-4">Ordem</th>
                  <th className="py-3 px-4">Nome</th>
                  <th className="py-3 px-4">Slug</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F0F0] text-xs">
                {categoriesPagination.paginatedItems.map((c) => (
                  <tr key={c.id} className="hover:bg-[#FAF9F6]/60">
                    <td className="py-3 px-4">{c.display_order}</td>
                    <td className="py-3 px-4 font-medium text-[#1A1A1A]">{c.name}</td>
                    <td className="py-3 px-4 font-mono text-[#767676]">{c.slug}</td>
                    <td className="py-3 px-4">
                      {c.is_active ? (
                        <span className="text-[#1F361D] font-medium">Ativa</span>
                      ) : (
                        <span className="text-[#767676]">Inativa</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditCategory(c)}
                          className="p-1.5 text-[#4A4A4A] hover:text-[#1F361D] border border-[#E5E5E5]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCategory(c)}
                          className="p-1.5 text-[#767676] hover:text-red-600 border border-[#E5E5E5]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <AdminPagination
            page={categoriesPagination.page}
            totalPages={categoriesPagination.totalPages}
            totalItems={categoriesPagination.totalItems}
            pageSize={categoriesPagination.pageSize}
            onPageChange={categoriesPagination.setPage}
            itemLabel="categorias"
          />
          </div>
        )}
      </div>

      {/* MODAL PRODUTO */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-[#E5E5E5] w-full max-w-3xl max-h-[92vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b border-[#E5E5E5] px-6 py-4 flex items-center justify-between z-10">
              <h2 className="text-base font-semibold text-[#1A1A1A]">
                {form.id ? 'Editar Produto' : 'Novo Produto Organo'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-[#767676] hover:text-[#1A1A1A]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="p-6 space-y-6">
              {/* Dados básicos */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                    Nome do Produto *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.name || ''}
                    onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="Ex: Amargol Q12 – 500 ml | Grupo Organo"
                    className="organo-input"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                    Categoria
                  </label>
                  <select
                    value={form.category_id || ''}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        category_id: e.target.value ? Number(e.target.value) : null,
                      }))
                    }
                    className="organo-input"
                  >
                    <option value="">Sem categoria</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                    SKU / Código
                  </label>
                  <input
                    type="text"
                    value={form.sku || ''}
                    onChange={(e) => setForm((prev) => ({ ...prev, sku: e.target.value }))}
                    placeholder="ORG-Q12-500"
                    className="organo-input"
                  />
                </div>
              </div>

              {/* Preços */}
              <div className="bg-[#FAF9F6] border border-[#E5E5E5] p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#1F361D]">
                    Precificação (Varejo + Participante MMN)
                  </h3>
                  {liveDiscount ? (
                    <span className="text-xs font-semibold text-[#1F361D]">
                      Desconto exibido na vitrine: -{liveDiscount}% OFF
                    </span>
                  ) : null}
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1">
                      Preço Varejo (R$) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      required
                      value={form.retail_price ?? 0}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, retail_price: parseFloat(e.target.value) || 0 }))
                      }
                      className="organo-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1">
                      Preço "De" Riscado (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={form.compare_at_price ?? ''}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          compare_at_price: e.target.value ? parseFloat(e.target.value) : null,
                        }))
                      }
                      placeholder="45.90"
                      className="organo-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#1F361D] mb-1">
                      Preço Participante (R$) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      required
                      value={form.member_price ?? 65}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, member_price: parseFloat(e.target.value) || 0 }))
                      }
                      className="organo-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1">
                      Parcelas (ex: 9x)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      value={form.installments_count ?? 9}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          installments_count: Math.max(1, parseInt(e.target.value, 10) || 1),
                        }))
                      }
                      className="organo-input"
                    />
                  </div>
                </div>
              </div>

              {/* Imagens (Supabase Storage) */}
              <div className="space-y-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#1A1A1A]">
                  Imagens do Produto (Supabase Storage)
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                      Foto Principal
                    </label>
                    <div className="flex gap-2">
                      <label className="organo-btn-outline px-3.5 py-2 text-xs inline-flex items-center gap-2 cursor-pointer shrink-0">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{uploadingMain ? 'Enviando...' : 'Upload Foto'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleMainImageUpload}
                          disabled={uploadingMain}
                          className="hidden"
                        />
                      </label>
                      <input
                        type="url"
                        value={form.main_image_url || ''}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, main_image_url: e.target.value }))
                        }
                        placeholder="Ou cole a URL da imagem..."
                        className="organo-input text-xs"
                      />
                    </div>
                    {form.main_image_url && (
                      <img
                        src={form.main_image_url}
                        alt="Prévia"
                        className="mt-2 h-28 w-28 object-cover border border-[#E5E5E5]"
                      />
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                      Galeria Adicional
                    </label>
                    <label className="organo-btn-outline px-3.5 py-2 text-xs inline-flex items-center gap-2 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingGallery ? 'Enviando...' : 'Adicionar Fotos à Galeria'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handleGalleryUpload}
                        disabled={uploadingGallery}
                        className="hidden"
                      />
                    </label>
                    {(form.gallery_urls || []).length > 0 && (
                      <div className="flex flex-wrap gap-2 mt-2">
                        {(form.gallery_urls || []).map((url, idx) => (
                          <div key={url + idx} className="relative w-16 h-16 border border-[#E5E5E5]">
                            <img src={url} alt="" className="w-full h-full object-cover" />
                            <button
                              type="button"
                              onClick={() => removeGalleryImage(idx)}
                              className="absolute -top-1.5 -right-1.5 bg-red-600 text-white rounded-full p-0.5"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Estoque & Dimensões */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Estoque *</label>
                  <input
                    type="number"
                    min={0}
                    value={form.stock_quantity ?? 0}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        stock_quantity: Math.max(0, parseInt(e.target.value, 10) || 0),
                      }))
                    }
                    className="organo-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Peso (g)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.weight_grams ?? 500}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        weight_grams: Math.max(0, parseInt(e.target.value, 10) || 0),
                      }))
                    }
                    className="organo-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Largura (cm)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.width_cm ?? 10}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, width_cm: parseFloat(e.target.value) || 0 }))
                    }
                    className="organo-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Altura (cm)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.height_cm ?? 20}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, height_cm: parseFloat(e.target.value) || 0 }))
                    }
                    className="organo-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Ordem</label>
                  <input
                    type="number"
                    value={form.display_order ?? 0}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, display_order: parseInt(e.target.value, 10) || 0 }))
                    }
                    className="organo-input"
                  />
                </div>
              </div>

              {/* Vitrines e MMN */}
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3 bg-[#FAF9F6] border border-[#E5E5E5] p-4 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.is_active)}
                    onChange={(e) => setForm((prev) => ({ ...prev, is_active: e.target.checked }))}
                    className="accent-[#1F361D]"
                  />
                  <span>Produto Ativo</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.is_starter_kit_eligible)}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, is_starter_kit_eligible: e.target.checked }))
                    }
                    className="accent-[#1F361D]"
                  />
                  <span className="font-medium text-[#1F361D] inline-flex items-center gap-1">
                    <Sparkles className="w-3 h-3" /> Elegível Kit Cadastro
                  </span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.commission_enabled)}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, commission_enabled: e.target.checked }))
                    }
                    className="accent-[#1F361D]"
                  />
                  <span>Gera Comissões MMN</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.is_featured)}
                    onChange={(e) => setForm((prev) => ({ ...prev, is_featured: e.target.checked }))}
                    className="accent-[#1F361D]"
                  />
                  <span>Exibir em Destaques</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.is_launch)}
                    onChange={(e) => setForm((prev) => ({ ...prev, is_launch: e.target.checked }))}
                    className="accent-[#1F361D]"
                  />
                  <span>Exibir em Lançamentos</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.is_bestseller)}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, is_bestseller: e.target.checked }))
                    }
                    className="accent-[#1F361D]"
                  />
                  <span>Exibir em Mais Vendidos</span>
                </label>
              </div>

              {/* Grupo / Regra de Comissão Personalizada */}
              {form.commission_enabled && (
                <div className="p-4 bg-[#FAF9F6] border border-[#E5E5E5] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#1A1A1A] inline-flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-[#1F361D]" />
                      <span>Grupo / Regra de Comissão</span>
                    </label>
                    <Link
                      to="/admin/settings"
                      className="text-[11px] text-[#1F361D] hover:underline font-medium"
                    >
                      Gerenciar grupos →
                    </Link>
                  </div>

                  <select
                    value={form.commission_profile_id || ''}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        commission_profile_id: e.target.value ? Number(e.target.value) : null,
                      }))
                    }
                    className="organo-input bg-white text-xs"
                  >
                    <option value="">Usar Regra Padrão do Site (Global)</option>
                    {commissionProfiles.map((cp) => (
                      <option key={cp.id} value={cp.id}>
                        {cp.name}
                        {!cp.is_active ? ' (Inativo)' : ''}
                      </option>
                    ))}
                  </select>

                  {(() => {
                    const selectedProfile = commissionProfiles.find(
                      (cp) => cp.id === form.commission_profile_id
                    );
                    if (!selectedProfile) {
                      return (
                        <p className="text-[11px] text-[#767676]">
                          Seguindo a tabela global configurada em <strong>Regras &amp; Configs → Matriz &amp; Comissões</strong>.
                        </p>
                      );
                    }
                    const totalPct = selectedProfile.levels.reduce(
                      (s, l) => s + Number(l.reference_percentage || 0),
                      0
                    );
                    const totalFixed = selectedProfile.levels.reduce(
                      (s, l) => s + Number(l.fixed_amount || 0),
                      0
                    );
                    const memberPrice = Number(form.member_price || 0);
                    const estimatedBRL =
                      selectedProfile.commission_mode === 'percentage'
                        ? (memberPrice * totalPct) / 100
                        : totalFixed;
                    const activeLvls = selectedProfile.levels.filter((l) =>
                      selectedProfile.commission_mode === 'percentage'
                        ? l.reference_percentage > 0
                        : l.fixed_amount > 0
                    ).length;

                    return (
                      <p className="text-[11px] text-[#1F361D] bg-white border border-[#1F361D]/20 px-3 py-2">
                        <strong>Prévia ({selectedProfile.name}):</strong> distribui{' '}
                        <strong>
                          {selectedProfile.commission_mode === 'percentage'
                            ? `${totalPct.toFixed(2)}% (${formatBRL(estimatedBRL)})`
                            : formatBRL(estimatedBRL)}
                        </strong>{' '}
                        em <strong>{activeLvls} nível(is)</strong> sobre o preço participante de{' '}
                        <strong>{formatBRL(memberPrice)}</strong>.
                      </p>
                    );
                  })()}
                </div>
              )}

              {/* Descrições */}
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-[#1A1A1A] mb-1">
                    Resumo Curto
                  </label>
                  <input
                    type="text"
                    value={form.short_description || ''}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, short_description: e.target.value }))
                    }
                    placeholder="Bebida natural de ervas selecionadas - 500ml"
                    className="organo-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#1A1A1A] mb-1">
                    Descrição Completa (exibida em fonte editorial na página do produto)
                  </label>
                  <textarea
                    rows={5}
                    value={form.description || ''}
                    onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                    placeholder="O Amargol Q12 é uma bebida à base de ingredientes de origem vegetal..."
                    className="organo-input organo-editorial"
                  />
                </div>
              </div>

              {/* Footer buttons */}
              <div className="flex justify-end gap-3 pt-4 border-t border-[#E5E5E5]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="organo-btn-outline px-4 py-2.5 text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || uploadingMain || uploadingGallery}
                  className="organo-btn-primary px-6 py-2.5 text-xs uppercase tracking-wider"
                >
                  {saving ? 'Salvando...' : form.id ? 'Salvar Alterações' : 'Cadastrar Produto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL CATEGORIA */}
      {catModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E5E5] w-full max-w-md">
            <div className="border-b border-[#E5E5E5] px-5 py-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#1A1A1A]">
                {catForm.id ? 'Editar Categoria' : 'Nova Categoria'}
              </h2>
              <button type="button" onClick={() => setCatModalOpen(false)}>
                <X className="w-4 h-4 text-[#767676]" />
              </button>
            </div>
            <form onSubmit={handleSaveCategory} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Nome *</label>
                <input
                  type="text"
                  required
                  value={catForm.name || ''}
                  onChange={(e) => setCatForm((p) => ({ ...p, name: e.target.value }))}
                  className="organo-input"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Ordem</label>
                <input
                  type="number"
                  value={catForm.display_order ?? 0}
                  onChange={(e) =>
                    setCatForm((p) => ({ ...p, display_order: parseInt(e.target.value, 10) || 0 }))
                  }
                  className="organo-input"
                />
              </div>
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(catForm.is_active)}
                  onChange={(e) => setCatForm((p) => ({ ...p, is_active: e.target.checked }))}
                  className="accent-[#1F361D]"
                />
                <span>Categoria Ativa</span>
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E5E5]">
                <button
                  type="button"
                  onClick={() => setCatModalOpen(false)}
                  className="organo-btn-outline px-4 py-2 text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingCat}
                  className="organo-btn-primary px-5 py-2 text-xs uppercase tracking-wider"
                >
                  {savingCat ? 'Salvando...' : 'Salvar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}

export default function ProductsManagement() {
  return (
    <WithAdminAuth>
      <ProductsManagementContent />
    </WithAdminAuth>
  );
}
