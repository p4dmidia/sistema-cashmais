import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import toast from 'react-hot-toast';
import { Save, User, CreditCard } from 'lucide-react';
import Layout from '@/react-app/components/Layout';
import { useAffiliateAuth } from '@/react-app/hooks/useAuth';
import { getCachedParticipantDashboard } from '@/react-app/lib/organoOffice';

let cachedProfileSettings: {
  token: string;
  full_name: string;
  phone: string;
  pix_key: string;
  leg_preference: string;
} | null = null;

function getInitialProfileSettings() {
  const token = typeof window !== 'undefined' ? localStorage.getItem('affiliate_token') || '' : '';
  if (token && cachedProfileSettings && cachedProfileSettings.token === token) {
    return cachedProfileSettings;
  }
  const dash = getCachedParticipantDashboard();
  if (dash?.affiliate) {
    return {
      token,
      full_name: dash.affiliate.full_name || '',
      phone: dash.affiliate.phone || '',
      pix_key: dash.affiliate.pix_key || '',
      leg_preference: 'automatic',
    };
  }
  return null;
}

export default function Profile() {
  const navigate = useNavigate();
  const { user: affiliateUser, loading: authLoading } = useAffiliateAuth();
  const initialProfile = getInitialProfileSettings();

  const [loading, setLoading] = useState(() => !initialProfile && !affiliateUser);
  const [saving, setSaving] = useState(false);

  const [fullName, setFullName] = useState<string>(initialProfile?.full_name || affiliateUser?.full_name || '');
  const [phone, setPhone] = useState<string>(
    initialProfile?.phone || (affiliateUser as any)?.phone || (affiliateUser as any)?.whatsapp || ''
  );
  const [pixKey, setPixKey] = useState<string>(initialProfile?.pix_key || '');
  const [legPreference, setLegPreference] = useState<string>(initialProfile?.leg_preference || 'automatic');

  useEffect(() => {
    if (authLoading) return;
    if (!affiliateUser) {
      navigate('/login');
      return;
    }
    setFullName((prev) => prev || affiliateUser.full_name || '');
    setPhone((prev) => prev || (affiliateUser as any).phone || (affiliateUser as any).whatsapp || '');
    setLoading(false);
    loadSettings();
  }, [affiliateUser, authLoading, navigate]);

  const loadSettings = async () => {
    try {
      const { authenticatedFetch } = await import('@/react-app/lib/authFetch');
      const res = await authenticatedFetch('/api/affiliate/settings');
      if (res.ok) {
        const data = await res.json();
        const nextFullName = data.full_name || fullName;
        const nextPhone = data.phone || phone;
        const nextPix = data.pix_key ?? pixKey;
        const nextLeg = data.leg_preference || legPreference;
        if (data.full_name) setFullName(data.full_name);
        if (data.phone) setPhone(data.phone);
        if (data.pix_key) setPixKey(data.pix_key);
        if (data.leg_preference) setLegPreference(data.leg_preference);
        const token = localStorage.getItem('affiliate_token') || '';
        if (token) {
          cachedProfileSettings = {
            token,
            full_name: nextFullName,
            phone: nextPhone,
            pix_key: nextPix,
            leg_preference: nextLeg,
          };
        }
      }
    } catch {}
    finally {
      setLoading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { authenticatedFetch } = await import('@/react-app/lib/authFetch');
      const res = await authenticatedFetch('/api/affiliate/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: fullName.trim(),
          phone: phone.trim(),
          pix_key: pixKey.trim(),
          leg_preference: legPreference,
        }),
      });
      if (res.ok) {
        toast.success('Dados e chave PIX salvos com sucesso!');
      } else {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || 'Erro ao salvar dados.');
      }
    } catch {
      toast.error('Erro de conexão ao salvar.');
    } finally {
      setSaving(false);
    }
  };

  if (authLoading || loading) {
    return (
      <Layout>
        <div className="py-24 flex justify-center">
          <div className="w-8 h-8 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="border-b border-[#E5E5E5] pb-5">
          <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
            Minha Conta
          </p>
          <h1 className="text-2xl font-medium text-[#1A1A1A] mt-1">Perfil e Chave PIX</h1>
          <p className="text-xs text-[#767676] mt-1">
            Mantenha seus dados cadastrais e sua chave PIX atualizados para recebimento de saques.
          </p>
        </div>

        <form onSubmit={handleSave} className="space-y-6">
          <div className="bg-white border border-[#E5E5E5] p-6 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#1A1A1A] flex items-center gap-2">
              <User className="w-4 h-4 text-[#1F361D]" />
              <span>Dados Pessoais</span>
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium mb-1">Nome Completo</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="organo-input"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">E-mail</label>
                <input
                  type="text"
                  disabled
                  value={affiliateUser?.email || ''}
                  className="organo-input bg-[#FAF9F6] text-[#767676]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">CPF</label>
                <input
                  type="text"
                  disabled
                  value={(affiliateUser as any)?.cpf || ''}
                  className="organo-input bg-[#FAF9F6] text-[#767676]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium mb-1">WhatsApp / Telefone</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="(11) 99999-9999"
                  className="organo-input"
                />
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#E5E5E5] p-6 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#1A1A1A] flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#1F361D]" />
              <span>Recebimento via PIX</span>
            </h2>
            <div>
              <label className="block text-xs font-medium mb-1">Chave PIX Principal</label>
              <input
                type="text"
                value={pixKey}
                onChange={(e) => setPixKey(e.target.value)}
                placeholder="CPF, e-mail, celular ou chave aleatória"
                className="organo-input"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="organo-btn-primary px-8 py-3 text-xs uppercase tracking-wider inline-flex items-center gap-2"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Salvando...' : 'Salvar Alterações'}</span>
            </button>
          </div>
        </form>
      </div>
    </Layout>
  );
}
