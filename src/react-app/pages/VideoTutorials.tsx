import { useEffect, useState } from 'react';
import { Play, Search, Film, X } from 'lucide-react';
import Layout from '@/react-app/components/Layout';
import StoreLayout from '@/react-app/components/StoreLayout';
import { useAuth } from '@/react-app/hooks/useAuth';
import { supabase } from '@/react-app/lib/supabase';

interface VideoTutorial {
  id: string;
  title: string;
  description: string | null;
  video_url: string;
  thumbnail_url: string | null;
  order_index: number;
  created_at: string;
}

const TUTORIALS_CACHE_KEY = 'organo_video_tutorials_v1';
let memoryTutorialsCache: VideoTutorial[] | null = null;

function getCachedTutorials(): VideoTutorial[] {
  if (memoryTutorialsCache) return memoryTutorialsCache;
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TUTORIALS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      memoryTutorialsCache = parsed as VideoTutorial[];
      return memoryTutorialsCache;
    }
  } catch {}
  return [];
}

function saveCachedTutorials(list: VideoTutorial[]) {
  memoryTutorialsCache = list;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TUTORIALS_CACHE_KEY, JSON.stringify(list));
  } catch {}
}

export default function VideoTutorials() {
  const { user } = useAuth();
  const isAffiliate = user?.profile?.role === 'affiliate';

  const initialTutorials = getCachedTutorials();
  const [tutorials, setTutorials] = useState<VideoTutorial[]>(initialTutorials);
  const [loading, setLoading] = useState(initialTutorials.length === 0);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedVideo, setSelectedVideo] = useState<VideoTutorial | null>(null);

  useEffect(() => {
    fetchTutorials();
  }, []);

  const applyTutorials = (list: VideoTutorial[]) => {
    setTutorials(list);
    saveCachedTutorials(list);

    const queryParams = new URLSearchParams(window.location.search);
    const videoId = queryParams.get('v');
    if (videoId) {
      const found = list.find((t: VideoTutorial) => String(t.id) === String(videoId));
      if (found) {
        setSelectedVideo(found);
      }
    }
  };

  const fetchTutorials = async () => {
    try {
      // Caminho rápido: RPC direta no Supabase (~30ms)
      const { data: rpcData, error: rpcError } = await supabase.rpc('organo_get_video_tutorials');
      if (!rpcError && rpcData && Array.isArray((rpcData as any).tutorials)) {
        applyTutorials((rpcData as any).tutorials);
        return;
      }

      // Fallback automático para rota legada caso a RPC ainda não tenha sido aplicada
      const response = await fetch('/api/video-tutorials');
      if (response.ok) {
        const data = await response.json();
        applyTutorials(data.tutorials || []);
      }
    } catch (error) {
      console.error('Error fetching tutorials:', error);
    } finally {
      setLoading(false);
    }
  };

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

  const getThumbnail = (tutorial: VideoTutorial): string => {
    if (tutorial.thumbnail_url) return tutorial.thumbnail_url;
    const url = tutorial.video_url;
    const ytMatch = url.match(/^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/);
    if (ytMatch && ytMatch[2].length === 11) {
      return `https://img.youtube.com/vi/${ytMatch[2]}/hqdefault.jpg`;
    }
    return '';
  };

  const filteredTutorials = tutorials.filter(
    (t) =>
      t.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (t.description && t.description.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const content = (
    <div className={isAffiliate ? 'space-y-8' : 'max-w-7xl mx-auto py-10 px-4 sm:px-6 lg:px-8 space-y-8'}>
      {/* Cabeçalho Organo */}
      <div className="text-center max-w-2xl mx-auto space-y-2.5">
        <p className="text-[11px] uppercase tracking-[0.22em] text-[#6F8241] font-semibold">
          Conteúdo &amp; Treinamento
        </p>
        <h1 className="text-3xl sm:text-4xl font-medium text-[#1A1A1A] tracking-tight">
          Central de <span className="text-[#1F361D] font-semibold">Tutoriais</span>
        </h1>
        <p className="text-sm text-[#767676] leading-relaxed">
          Aprenda a utilizar todos os recursos da plataforma <strong className="text-[#1A1A1A]">Grupo Organo</strong> com nossos guias em vídeo passo a passo.
        </p>
      </div>

      {/* Barra de Busca */}
      <div className="max-w-md mx-auto">
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8A8A8A] w-4 h-4" />
          <input
            type="text"
            placeholder="Buscar tutorial..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="organo-input pl-10 bg-white"
          />
        </div>
      </div>

      {/* Lista de Vídeos */}
      {loading ? (
        <div className="flex justify-center items-center py-20">
          <div className="w-8 h-8 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
        </div>
      ) : filteredTutorials.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredTutorials.map((tutorial) => {
            const thumb = getThumbnail(tutorial);
            return (
              <div
                key={tutorial.id}
                onClick={() => setSelectedVideo(tutorial)}
                className="group bg-white border border-[#E5E5E5] hover:border-[#1F361D]/50 transition-all duration-200 flex flex-col cursor-pointer"
              >
                {/* Thumbnail */}
                <div className="relative aspect-video bg-[#1F361D]/10 overflow-hidden flex items-center justify-center">
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={tutorial.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  ) : (
                    <Film className="w-10 h-10 text-[#6F8241]/60" />
                  )}
                  <div className="absolute inset-0 bg-black/25 group-hover:bg-black/40 transition-colors flex items-center justify-center">
                    <div className="w-12 h-12 rounded-full bg-[#1F361D] text-white flex items-center justify-center shadow-md group-hover:scale-110 transition-transform">
                      <Play className="w-5 h-5 fill-white ml-0.5" />
                    </div>
                  </div>
                </div>

                {/* Conteúdo */}
                <div className="p-5 flex-1 flex flex-col">
                  <h3 className="text-base font-semibold text-[#1A1A1A] group-hover:text-[#1F361D] transition-colors line-clamp-2">
                    {tutorial.title}
                  </h3>
                  <p className="text-xs text-[#767676] leading-relaxed mt-2 line-clamp-3">
                    {tutorial.description ||
                      'Assista a este vídeo tutorial para aprender mais sobre este recurso.'}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="text-center py-16 bg-white border border-[#E5E5E5] max-w-lg mx-auto px-6 space-y-2">
          <Film className="w-10 h-10 text-[#BDBDBD] mx-auto" />
          <h3 className="text-base font-semibold text-[#1A1A1A]">Nenhum tutorial encontrado</h3>
          <p className="text-xs text-[#767676]">
            Tente redefinir sua busca ou volte mais tarde para novos vídeos do Grupo Organo.
          </p>
        </div>
      )}

      {/* Modal Player de Vídeo (Padrão Organo) */}
      {selectedVideo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/70 backdrop-blur-[2px]"
            onClick={() => setSelectedVideo(null)}
          />
          <div className="relative w-full max-w-4xl bg-white border border-[#E5E5E5] overflow-hidden shadow-2xl z-10">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E5E5E5]">
              <div className="min-w-0 pr-4">
                <p className="text-[10px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
                  Grupo Organo • Tutorial
                </p>
                <h3 className="text-base font-semibold text-[#1A1A1A] truncate">
                  {selectedVideo.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedVideo(null)}
                className="p-1.5 text-[#767676] hover:text-[#1A1A1A] transition-colors"
                aria-label="Fechar vídeo"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative aspect-video bg-black">
              {isDirectVideo(selectedVideo.video_url) ? (
                <video
                  src={selectedVideo.video_url}
                  controls
                  autoPlay
                  className="absolute inset-0 w-full h-full object-contain"
                />
              ) : (
                <iframe
                  src={getEmbedUrl(selectedVideo.video_url)}
                  title={selectedVideo.title}
                  frameBorder="0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  className="absolute inset-0 w-full h-full"
                />
              )}
            </div>

            {selectedVideo.description && (
              <div className="p-5 bg-[#FAF9F6] border-t border-[#E5E5E5] max-h-40 overflow-y-auto">
                <p className="text-xs text-[#4A4A4A] leading-relaxed whitespace-pre-line">
                  {selectedVideo.description}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  return isAffiliate ? <Layout>{content}</Layout> : <StoreLayout>{content}</StoreLayout>;
}
