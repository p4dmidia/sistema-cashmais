import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  Image as ImageIcon,
  Plus,
  Edit3,
  Trash2,
  Upload,
  X,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import AdminLayout from '@/react-app/components/AdminLayout';
import WithAdminAuth from './withAdminAuth';
import AdminPagination, { usePagination } from '@/react-app/components/admin/AdminPagination';
import {
  type OrganoBanner,
  fetchAdminBanners,
  saveAdminBanner,
  deleteAdminBanner,
  uploadOrganoImage,
} from '@/react-app/lib/organoCatalog';

const EMPTY_BANNER: Partial<OrganoBanner> = {
  title: '',
  subtitle: '',
  image_desktop_url: '',
  image_mobile_url: '',
  link_url: '/produtos',
  button_text: '',
  display_order: 1,
  is_active: true,
};

function BannersManagementContent() {
  const [banners, setBanners] = useState<OrganoBanner[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<Partial<OrganoBanner>>(EMPTY_BANNER);
  const [saving, setSaving] = useState(false);
  const [uploadingDesktop, setUploadingDesktop] = useState(false);
  const [uploadingMobile, setUploadingMobile] = useState(false);

  const bannersPagination = usePagination(banners, 10);

  useEffect(() => {
    loadBanners();
  }, []);

  const loadBanners = async () => {
    setLoading(true);
    try {
      const data = await fetchAdminBanners();
      setBanners(data);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao carregar banners.');
    } finally {
      setLoading(false);
    }
  };

  const openNew = () => {
    setForm({ ...EMPTY_BANNER, display_order: banners.length + 1 });
    setModalOpen(true);
  };

  const openEdit = (b: OrganoBanner) => {
    setForm({ ...b });
    setModalOpen(true);
  };

  const handleUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'image_desktop_url' | 'image_mobile_url'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const setBusy = field === 'image_desktop_url' ? setUploadingDesktop : setUploadingMobile;
    setBusy(true);
    try {
      const url = await uploadOrganoImage(file, 'banners');
      setForm((prev) => ({ ...prev, [field]: url }));
      toast.success('Banner enviado ao Supabase Storage!');
    } catch (err: any) {
      toast.error(err?.message || 'Erro no upload.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title?.trim() || !form.image_desktop_url?.trim()) {
      toast.error('Título e Imagem Desktop são obrigatórios.');
      return;
    }
    setSaving(true);
    try {
      await saveAdminBanner(form);
      toast.success('Banner salvo no Supabase!');
      setModalOpen(false);
      await loadBanners();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar banner.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (b: OrganoBanner) => {
    if (!confirm(`Remover o banner "${b.title}"?`)) return;
    try {
      await deleteAdminBanner(b.id);
      toast.success('Banner excluído.');
      await loadBanners();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao excluir banner.');
    }
  };

  return (
    <AdminLayout theme="organo">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[#E5E5E5] pb-5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold mb-1">
              Vitrine Principal
            </p>
            <h1 className="text-2xl font-semibold text-[#1A1A1A]">
              Banners do Carrossel Home
            </h1>
            <p className="text-sm text-[#767676] mt-1">
              Gerencie os slides automáticos exibidos no topo da loja virtual Organo Conecta.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={loadBanners}
              disabled={loading}
              className="organo-btn-outline px-3 py-2.5 text-xs inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
            <button
              type="button"
              onClick={openNew}
              className="organo-btn-primary px-4 py-2.5 text-xs uppercase tracking-wider inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Novo Banner</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="bg-white border border-[#E5E5E5] p-16 flex justify-center">
            <div className="w-7 h-7 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : banners.length === 0 ? (
          <div className="bg-white border border-[#E5E5E5] p-12 text-center space-y-3">
            <ImageIcon className="w-10 h-10 text-[#BDBDBD] mx-auto" />
            <p className="text-sm font-medium text-[#1A1A1A]">Nenhum banner cadastrado</p>
            <p className="text-xs text-[#767676]">
              Suba as imagens de destaque da Organo para aparecerem no carrossel automático da Home.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {bannersPagination.paginatedItems.map((b) => (
              <div
                key={b.id}
                className="bg-white border border-[#E5E5E5] p-4 flex flex-col md:flex-row gap-4 items-start md:items-center"
              >
                <div className="w-full md:w-64 h-32 bg-[#FAF9F6] border border-[#E5E5E5] overflow-hidden shrink-0">
                  <img
                    src={b.image_desktop_url}
                    alt={b.title}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] px-2 py-0.5 bg-[#FAF9F6] border border-[#E5E5E5] font-medium">
                      Slide #{b.display_order}
                    </span>
                    <span
                      className={`text-[11px] px-2 py-0.5 font-medium ${
                        b.is_active
                          ? 'bg-[#1F361D]/10 text-[#1F361D]'
                          : 'bg-[#F0F0F0] text-[#767676]'
                      }`}
                    >
                      {b.is_active ? 'Ativo' : 'Inativo'}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-[#1A1A1A] truncate">{b.title}</h3>
                  {b.subtitle && <p className="text-xs text-[#767676] truncate">{b.subtitle}</p>}
                  {b.link_url && (
                    <p className="text-[11px] text-[#6F8241] inline-flex items-center gap-1">
                      <ExternalLink className="w-3 h-3" />
                      <span>{b.link_url}</span>
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEdit(b)}
                    className="p-2 text-[#4A4A4A] hover:text-[#1F361D] border border-[#E5E5E5]"
                    title="Editar"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(b)}
                    className="p-2 text-[#767676] hover:text-red-600 border border-[#E5E5E5]"
                    title="Excluir"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
            <AdminPagination
              page={bannersPagination.page}
              totalPages={bannersPagination.totalPages}
              totalItems={bannersPagination.totalItems}
              pageSize={bannersPagination.pageSize}
              onPageChange={bannersPagination.setPage}
              itemLabel="banners"
            />
          </div>
        )}
      </div>

      {/* MODAL BANNER */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-[#E5E5E5] w-full max-w-xl">
            <div className="border-b border-[#E5E5E5] px-6 py-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#1A1A1A]">
                {form.id ? 'Editar Banner' : 'Novo Banner'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="w-5 h-5 text-[#767676]" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Título *</label>
                <input
                  type="text"
                  required
                  value={form.title || ''}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="Natural é cuidar do que importa"
                  className="organo-input"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#1A1A1A] mb-1">
                  Imagem Desktop (1920x1080 / 16:9 recomendado) *
                </label>
                <div className="flex gap-2">
                  <label className="organo-btn-outline px-3 py-2 text-xs inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingDesktop ? 'Enviando...' : 'Upload'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleUpload(e, 'image_desktop_url')}
                      disabled={uploadingDesktop}
                      className="hidden"
                    />
                  </label>
                  <input
                    type="url"
                    required
                    value={form.image_desktop_url || ''}
                    onChange={(e) => setForm((p) => ({ ...p, image_desktop_url: e.target.value }))}
                    placeholder="https://..."
                    className="organo-input text-xs"
                  />
                </div>
                {form.image_desktop_url && (
                  <img
                    src={form.image_desktop_url}
                    alt="Prévia desktop"
                    className="mt-2 w-full h-32 object-cover border border-[#E5E5E5]"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#1A1A1A] mb-1">
                  Imagem Mobile (opcional)
                </label>
                <div className="flex gap-2">
                  <label className="organo-btn-outline px-3 py-2 text-xs inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingMobile ? 'Enviando...' : 'Upload'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleUpload(e, 'image_mobile_url')}
                      disabled={uploadingMobile}
                      className="hidden"
                    />
                  </label>
                  <input
                    type="url"
                    value={form.image_mobile_url || ''}
                    onChange={(e) => setForm((p) => ({ ...p, image_mobile_url: e.target.value }))}
                    placeholder="Opcional — usa a desktop se vazio"
                    className="organo-input text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#1A1A1A] mb-1">
                    Link ao clicar
                  </label>
                  <input
                    type="text"
                    value={form.link_url || ''}
                    onChange={(e) => setForm((p) => ({ ...p, link_url: e.target.value }))}
                    placeholder="/produtos"
                    className="organo-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#1A1A1A] mb-1">
                    Ordem de exibição
                  </label>
                  <input
                    type="number"
                    value={form.display_order ?? 1}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, display_order: parseInt(e.target.value, 10) || 0 }))
                    }
                    className="organo-input"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.is_active)}
                  onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
                  className="accent-[#1F361D]"
                />
                <span>Banner Ativo na Home</span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E5E5]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="organo-btn-outline px-4 py-2 text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || uploadingDesktop || uploadingMobile}
                  className="organo-btn-primary px-6 py-2 text-xs uppercase tracking-wider"
                >
                  {saving ? 'Salvando...' : 'Salvar Banner'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}

export default function BannersManagement() {
  return (
    <WithAdminAuth>
      <BannersManagementContent />
    </WithAdminAuth>
  );
}
