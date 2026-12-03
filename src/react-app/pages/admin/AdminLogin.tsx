import { useState, FormEvent } from 'react';
import { Link } from 'react-router';
import { Lock, User, AlertCircle, Eye, EyeOff, ArrowLeft } from 'lucide-react';
import OrganoLogo from '@/react-app/components/OrganoLogo';
import { clearAuthCache, verifyAdminSession } from '@/react-app/hooks/useAuth';
import { getFirstAllowedAdminPath } from '@/react-app/lib/organoAdminPermissions';

export default function AdminLogin() {
  const [formData, setFormData] = useState({ username: '', password: '' });
  const [errorMessage, setErrorMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const handleLogin = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMessage('');
    setSubmitting(true);

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const anon = (import.meta as any).env?.VITE_SUPABASE_ANON_KEY as string | undefined;
      if (anon) headers['Authorization'] = `Bearer ${anon}`;

      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify(formData),
      });

      if (res.ok) {
        const data = await res.json();
        clearAuthCache();
        if (data?.token) {
          localStorage.setItem('admin_token', data.token);
        }
        const resolvedAdmin = await verifyAdminSession(true);
        const targetPath = getFirstAllowedAdminPath(resolvedAdmin);
        window.location.href = targetPath;
      } else {
        let errorData: any = {};
        try {
          errorData = await res.json();
        } catch {
          errorData = { error: 'Falha no login' };
        }
        setErrorMessage(errorData.error || 'Usuário ou senha inválidos');
        setSubmitting(false);
      }
    } catch {
      setErrorMessage('Erro de conexão com o servidor');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="bg-white border border-[#E5E5E5] p-8 space-y-6">
          <div className="text-center space-y-2">
            <OrganoLogo variant="full" className="mx-auto mb-2" />
            <span className="inline-block text-[10px] uppercase tracking-[0.2em] px-2.5 py-0.5 bg-[#1F361D]/10 text-[#1F361D] font-semibold">
              Painel Administrativo
            </span>
            <h1 className="text-xl font-medium text-[#1A1A1A] pt-1">Acesso Restrito</h1>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            {errorMessage && (
              <div className="flex items-center gap-2 p-3.5 bg-red-50 border border-red-200 text-red-700 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Usuário</label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#767676]" />
                <input
                  type="text"
                  value={formData.username}
                  onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                  className="organo-input pl-9"
                  placeholder="Digite seu usuário"
                  disabled={submitting}
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#1A1A1A] mb-1">Senha</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#767676]" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  autoComplete="current-password"
                  className="organo-input pl-9 pr-10"
                  placeholder="Digite sua senha"
                  disabled={submitting}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#767676] hover:text-[#1A1A1A]"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 organo-btn-forest text-xs uppercase tracking-wider"
            >
              {submitting ? 'Entrando...' : 'Entrar no Painel'}
            </button>
          </form>
        </div>

        <div className="text-center">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs text-[#767676] hover:text-[#1F361D]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Voltar para a loja Organo Conecta</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
