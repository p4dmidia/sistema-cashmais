import React, { useEffect, useState, useRef } from 'react';
import {
  Plus,
  Edit2,
  Trash2,
  Video,
  Info,
  Play,
  Camera,
  UploadCloud,
  X,
  RefreshCw,
} from 'lucide-react';
import toast from 'react-hot-toast';
import AdminLayout from '@/react-app/components/AdminLayout';
import WithAdminAuth from './withAdminAuth';
import AdminPagination, { usePagination } from '@/react-app/components/admin/AdminPagination';
import { supabase } from '@/react-app/lib/supabase';

interface VideoTutorial {
  id: string;
  title: string;
  description: string | null;
  video_url: string;
  thumbnail_url: string | null;
  order_index: number;
  is_active: boolean;
  created_at: string;
}

function TutorialsManagementContent() {
  const [tutorials, setTutorials] = useState<VideoTutorial[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingTutorial, setEditingTutorial] = useState<VideoTutorial | null>(null);
  const [selectedPreviewVideo, setSelectedPreviewVideo] = useState<VideoTutorial | null>(null);

  const tutorialsPagination = usePagination(tutorials, 10);

  const isDirectVideo = (url: string): boolean => {
    if (!url) return false;
    const lowerUrl = url.toLowerCase();
    const hasVideoExtension =
      lowerUrl.endsWith('.mp4') ||
      lowerUrl.endsWith('.webm') ||
      lowerUrl.endsWith('.ogg') ||
      lowerUrl.endsWith('.mov');
    const isSupabaseStorage = lowerUrl.includes('/storage/v1/object/');
    return hasVideoExtension || isSupabaseStorage;
  };

  const getEmbedUrl = (url: string): string => {
    if (!url) return '';
    const ytMatch = url.match(/^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/);
    if (ytMatch && ytMatch[2].length === 11) {
      return `https://www.youtube.com/embed/${ytMatch[2]}?autoplay=1`;
    }
    const vimeoMatch = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (vimeoMatch && vimeoMatch[1]) {
      return `https://player.vimeo.com/video/${vimeoMatch[1]}?autoplay=1`;
    }
    if (url.includes('youtube.com/embed/')) {
      return url.includes('?') ? `${url}&autoplay=1` : `${url}?autoplay=1`;
    }
    return url;
  };

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    video_url: '',
    thumbnail_url: '',
    order_index: 0,
    is_active: true,
  });

  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadingThumb, setUploadingThumb] = useState(false);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const thumbInputRef = useRef<HTMLInputElement>(null);

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const MAX_VIDEO_SIZE = 50 * 1024 * 1024;
    if (file.size > MAX_VIDEO_SIZE) {
      toast.error(
        'O arquivo de vídeo excede 50MB. Comprima o vídeo ou cole um link do YouTube/Vimeo.'
      );
      return;
    }

    setUploadingVideo(true);
    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `${Math.random().toString(36).substring(2)}_${Date.now()}.${fileExt}`;
      const filePath = `tutorials/videos/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('organo-media')
        .upload(filePath, file);

      if (uploadError) {
        throw new Error(`Falha ao enviar vídeo: ${uploadError.message}`);
      }

      const {
        data: { publicUrl },
      } = supabase.storage.from('organo-media').getPublicUrl(filePath);

      setFormData((prev) => ({ ...prev, video_url: publicUrl }));
      toast.success('Vídeo enviado com sucesso!');
    } catch (err: any) {
      toast.error(err.message || 'Erro ao enviar vídeo.');
    } finally {
      setUploadingVideo(false);
    }
  };

  const handleThumbUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const MAX_THUMB_SIZE = 5 * 1024 * 1024;
    if (file.size > MAX_THUMB_SIZE) {
      toast.error('A imagem da thumbnail excede o limite máximo de 5MB.');
      return;
    }

    setUploadingThumb(true);
    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `${Math.random().toString(36).substring(2)}_${Date.now()}.${fileExt}`;
      const filePath = `tutorials/thumbnails/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('organo-media')
        .upload(filePath, file);

      if (uploadError) {
        throw new Error(`Falha ao enviar thumbnail: ${uploadError.message}`);
      }

      const {
        data: { publicUrl },
      } = supabase.storage.from('organo-media').getPublicUrl(filePath);

      setFormData((prev) => ({ ...prev, thumbnail_url: publicUrl }));
      toast.success('Thumbnail enviada com sucesso!');
    } catch (err: any) {
      toast.error(err.message || 'Erro ao enviar thumbnail.');
    } finally {
      setUploadingThumb(false);
    }
  };

  useEffect(() => {
    fetchTutorials();
  }, []);

  const fetchTutorials = async () => {
    try {
      setLoading(true);
      const response = await fetch('/api/admin/video-tutorials');
      if (response.ok) {
        const data = await response.json();
        setTutorials(data.tutorials || []);
      } else {
        toast.error('Erro ao carregar tutoriais');
      }
    } catch {
      toast.error('Erro de conexão ao carregar tutoriais');
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setFormData({
      title: '',
      description: '',
      video_url: '',
      thumbnail_url: '',
      order_index: 0,
      is_active: true,
    });
    setEditingTutorial(null);
  };

  const handleEdit = (tutorial: VideoTutorial) => {
    setEditingTutorial(tutorial);
    setFormData({
      title: tutorial.title,
      description: tutorial.description || '',
      video_url: tutorial.video_url,
      thumbnail_url: tutorial.thumbnail_url || '',
      order_index: tutorial.order_index,
      is_active: tutorial.is_active,
    });
    setShowModal(true);
  };

  const handleToggleActive = async (tutorial: VideoTutorial) => {
    try {
      const updated = {
        title: tutorial.title,
        description: tutorial.description,
        video_url: tutorial.video_url,
        thumbnail_url: tutorial.thumbnail_url,
        order_index: tutorial.order_index,
        is_active: !tutorial.is_active,
      };
      const response = await fetch(`/api/admin/video-tutorials/${tutorial.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });

      if (response.ok) {
        toast.success(`Tutorial ${!tutorial.is_active ? 'ativado' : 'desativado'} com sucesso!`);
        fetchTutorials();
      } else {
        toast.error('Erro ao atualizar status do tutorial');
      }
    } catch {
      toast.error('Erro de conexão');
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Deseja realmente excluir este tutorial em vídeo?')) return;
    try {
      const response = await fetch(`/api/admin/video-tutorials/${id}`, {
        method: 'DELETE',
      });
      if (response.ok) {
        toast.success('Tutorial excluído com sucesso!');
        fetchTutorials();
      } else {
        toast.error('Erro ao excluir tutorial');
      }
    } catch {
      toast.error('Erro de conexão');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim() || !formData.video_url.trim()) {
      toast.error('Título e URL do vídeo são obrigatórios');
      return;
    }

    try {
      const url = editingTutorial
        ? `/api/admin/video-tutorials/${editingTutorial.id}`
        : '/api/admin/video-tutorials';
      const method = editingTutorial ? 'PUT' : 'POST';

      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });

      if (response.ok) {
        toast.success(editingTutorial ? 'Tutorial atualizado!' : 'Tutorial adicionado!');
        setShowModal(false);
        resetForm();
        fetchTutorials();
      } else {
        const errorData = await response.json();
        toast.error(errorData.error || 'Erro ao salvar tutorial');
      }
    } catch {
      toast.error('Erro de conexão com o servidor');
    }
  };

  const getThumbnailPreview = (url: string, customThumb: string): string => {
    if (customThumb) return customThumb;
    const ytMatch = url.match(/^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/);
    if (ytMatch && ytMatch[2].length === 11) {
      return `https://img.youtube.com/vi/${ytMatch[2]}/hqdefault.jpg`;
    }
    return '';
  };

  return (
    <AdminLayout theme="organo">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Cabeçalho */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E5E5E5] pb-5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
              Conteúdo &amp; Treinamento
            </p>
            <h1 className="text-2xl font-semibold text-[#1A1A1A] mt-1">
              Gestão de Vídeos Tutoriais
            </h1>
            <p className="text-sm text-[#767676] mt-1">
              Gerencie os vídeos instrutivos exibidos para participantes e visitantes.
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={fetchTutorials}
              disabled={loading}
              className="organo-btn-outline px-3.5 py-2.5 text-xs inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
            <button
              type="button"
              onClick={() => {
                resetForm();
                setShowModal(true);
              }}
              className="organo-btn-forest px-5 py-2.5 text-xs uppercase tracking-wider inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Adicionar Tutorial</span>
            </button>
          </div>
        </div>

        {/* Tabela de Tutoriais */}
        <div className="bg-white border border-[#E5E5E5] overflow-hidden">
          {loading ? (
            <div className="p-16 flex justify-center">
              <div className="w-7 h-7 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
            </div>
          ) : tutorials.length === 0 ? (
            <div className="p-14 text-center space-y-2.5">
              <Video className="w-10 h-10 text-[#BDBDBD] mx-auto" />
              <p className="text-sm font-medium text-[#1A1A1A]">Nenhum tutorial cadastrado</p>
              <p className="text-xs text-[#767676]">
                Clique em <strong>Adicionar Tutorial</strong> para publicar seu primeiro vídeo instrutivo.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E5E5E5] bg-[#FAF9F6] text-[11px] uppercase tracking-wider text-[#767676]">
                    <th className="py-3 px-4">Thumbnail</th>
                    <th className="py-3 px-4">Título</th>
                    <th className="py-3 px-4">Ordem</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F0F0]">
                  {tutorialsPagination.paginatedItems.map((tutorial) => {
                    const thumb = getThumbnailPreview(
                      tutorial.video_url,
                      tutorial.thumbnail_url || ''
                    );
                    return (
                      <tr key={tutorial.id} className="hover:bg-[#FAF9F6]/70 transition-colors">
                        <td className="py-3.5 px-4">
                          <button
                            type="button"
                            onClick={() => setSelectedPreviewVideo(tutorial)}
                            className="w-24 aspect-video bg-[#1F361D]/10 relative flex items-center justify-center border border-[#E5E5E5] overflow-hidden group"
                            title="Visualizar Vídeo"
                          >
                            {thumb ? (
                              <img
                                src={thumb}
                                alt={tutorial.title}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              />
                            ) : (
                              <Video className="w-5 h-5 text-[#6F8241]" />
                            )}
                            <span className="absolute inset-0 bg-black/25 flex items-center justify-center">
                              <Play className="w-4 h-4 text-white fill-white" />
                            </span>
                          </button>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-medium text-[#1A1A1A] line-clamp-1">
                            {tutorial.title}
                          </div>
                          <a
                            href={`/tutoriais?v=${tutorial.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] text-[#6F8241] hover:underline block mt-0.5 truncate max-w-md"
                            title="Abrir página pública do tutorial"
                          >
                            {window.location.host}/tutoriais?v={tutorial.id}
                          </a>
                        </td>
                        <td className="py-3.5 px-4 font-medium text-[#1A1A1A]">
                          {tutorial.order_index}
                        </td>
                        <td className="py-3.5 px-4">
                          <button
                            type="button"
                            onClick={() => handleToggleActive(tutorial)}
                            className={`px-2.5 py-1 text-[10px] font-semibold uppercase border transition-colors ${
                              tutorial.is_active
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                                : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                            }`}
                          >
                            {tutorial.is_active ? 'Ativo' : 'Inativo'}
                          </button>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedPreviewVideo(tutorial)}
                              className="p-2 border border-[#E5E5E5] text-[#1F361D] hover:bg-[#FAF9F6] transition-colors"
                              title="Visualizar Vídeo"
                            >
                              <Play className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEdit(tutorial)}
                              className="p-2 border border-[#E5E5E5] text-[#4A4A4A] hover:text-[#1A1A1A] hover:bg-[#FAF9F6] transition-colors"
                              title="Editar"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(tutorial.id)}
                              className="p-2 border border-[#E5E5E5] text-red-600 hover:bg-red-50 transition-colors"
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
        </div>
        <AdminPagination
          page={tutorialsPagination.page}
          totalPages={tutorialsPagination.totalPages}
          totalItems={tutorialsPagination.totalItems}
          pageSize={tutorialsPagination.pageSize}
          onPageChange={tutorialsPagination.setPage}
          itemLabel="tutoriais"
        />
      </div>

      {/* Modal Adicionar / Editar */}
      {showModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
            onClick={() => {
              setShowModal(false);
              resetForm();
            }}
          />
          <div className="relative bg-white border border-[#E5E5E5] p-6 sm:p-8 w-full max-w-lg shadow-xl z-10 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E5E5E5] pb-4 mb-5">
              <div>
                <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
                  Vídeo Tutorial
                </p>
                <h2 className="text-lg font-semibold text-[#1A1A1A]">
                  {editingTutorial ? 'Editar Tutorial' : 'Adicionar Tutorial'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowModal(false);
                  resetForm();
                }}
                className="p-1.5 text-[#767676] hover:text-[#1A1A1A]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                  Título do Vídeo *
                </label>
                <input
                  type="text"
                  required
                  className="organo-input"
                  placeholder="Ex: Como indicar amigos, Como solicitar saques..."
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                  Descrição / Instruções (Opcional)
                </label>
                <textarea
                  className="organo-input h-24 resize-none"
                  placeholder="Instruções breves sobre o conteúdo do vídeo..."
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                  URL do Vídeo *
                </label>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <input
                    type="text"
                    required
                    className="organo-input flex-1"
                    placeholder="https://www.youtube.com/watch?v=..."
                    value={formData.video_url}
                    onChange={(e) => setFormData({ ...formData, video_url: e.target.value })}
                  />
                  <input
                    type="file"
                    ref={videoInputRef}
                    onChange={handleVideoUpload}
                    accept="video/*"
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => videoInputRef.current?.click()}
                    disabled={uploadingVideo}
                    className="organo-btn-outline px-4 py-2.5 text-xs inline-flex items-center justify-center gap-1.5 shrink-0"
                  >
                    <UploadCloud className="w-4 h-4" />
                    <span>{uploadingVideo ? 'Enviando...' : 'Enviar Vídeo'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-[#767676] flex items-center gap-1 mt-1">
                  <Info className="w-3 h-3 shrink-0" /> Cole um link do YouTube/Vimeo ou envie um vídeo direto (até 50MB).
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                  URL da Thumbnail Personalizada (Opcional)
                </label>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <input
                    type="text"
                    className="organo-input flex-1"
                    placeholder="https://..."
                    value={formData.thumbnail_url}
                    onChange={(e) => setFormData({ ...formData, thumbnail_url: e.target.value })}
                  />
                  <input
                    type="file"
                    ref={thumbInputRef}
                    onChange={handleThumbUpload}
                    accept="image/*"
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => thumbInputRef.current?.click()}
                    disabled={uploadingThumb}
                    className="organo-btn-outline px-4 py-2.5 text-xs inline-flex items-center justify-center gap-1.5 shrink-0"
                  >
                    <Camera className="w-4 h-4" />
                    <span>{uploadingThumb ? 'Enviando...' : 'Enviar Imagem'}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 pt-1">
                <div>
                  <label className="block text-xs font-medium text-[#1A1A1A] mb-1.5">
                    Ordem de Exibição
                  </label>
                  <input
                    type="number"
                    className="organo-input"
                    value={formData.order_index}
                    onChange={(e) =>
                      setFormData({ ...formData, order_index: parseInt(e.target.value, 10) || 0 })
                    }
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-[#1A1A1A] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.is_active}
                      onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                      className="w-4 h-4 accent-[#1F361D]"
                    />
                    Tutorial Ativo
                  </label>
                </div>
              </div>

              <div className="flex gap-3 pt-4 border-t border-[#E5E5E5]">
                <button
                  type="button"
                  onClick={() => {
                    setShowModal(false);
                    resetForm();
                  }}
                  className="flex-1 organo-btn-outline py-2.5 text-xs uppercase tracking-wider"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 organo-btn-forest py-2.5 text-xs uppercase tracking-wider"
                >
                  Salvar Tutorial
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Preview de Vídeo */}
      {selectedPreviewVideo && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => setSelectedPreviewVideo(null)}
          />
          <div className="relative w-full max-w-4xl bg-white border border-[#E5E5E5] overflow-hidden shadow-2xl z-10">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E5E5E5]">
              <h3 className="text-base font-semibold text-[#1A1A1A] truncate pr-6">
                Visualizar: {selectedPreviewVideo.title}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedPreviewVideo(null)}
                className="p-1.5 text-[#767676] hover:text-[#1A1A1A]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative aspect-video bg-black">
              {isDirectVideo(selectedPreviewVideo.video_url) ? (
                <video
                  src={selectedPreviewVideo.video_url}
                  controls
                  autoPlay
                  className="absolute inset-0 w-full h-full object-contain"
                />
              ) : (
                <iframe
                  src={getEmbedUrl(selectedPreviewVideo.video_url)}
                  title={selectedPreviewVideo.title}
                  frameBorder="0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  className="absolute inset-0 w-full h-full"
                />
              )}
            </div>

            {selectedPreviewVideo.description && (
              <div className="p-5 bg-[#FAF9F6] border-t border-[#E5E5E5] max-h-40 overflow-y-auto">
                <p className="text-[#4A4A4A] text-xs leading-relaxed whitespace-pre-line">
                  {selectedPreviewVideo.description}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </AdminLayout>
  );
}

export default function TutorialsManagement() {
  return (
    <WithAdminAuth>
      <TutorialsManagementContent />
    </WithAdminAuth>
  );
}
