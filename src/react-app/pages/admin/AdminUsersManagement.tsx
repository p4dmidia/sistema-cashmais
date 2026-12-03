import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  ShieldCheck,
  Plus,
  Pencil,
  Trash2,
  X,
  Eye,
  EyeOff,
  CheckSquare,
  Square,
  RefreshCw,
  Crown,
  Power,
  Lock,
} from 'lucide-react';
import AdminLayout from '@/react-app/components/AdminLayout';
import WithAdminAuth from './withAdminAuth';
import AdminPagination, { usePagination } from '@/react-app/components/admin/AdminPagination';
import { supabase } from '@/react-app/lib/supabase';
import { useAuth } from '@/react-app/hooks/useAuth';
import {
  ADMIN_SCREENS,
  buildAllAdminPermissions,
  buildEmptyAdminPermissions,
  canUseAdminOption,
  countEnabledAdminScreens,
  isPrimarySuperAdminUsername,
  type AdminPermissionsMap,
  type AdminScreenKey,
} from '@/react-app/lib/organoAdminPermissions';

interface AdminUserRow {
  id: number;
  username: string;
  email: string;
  full_name: string;
  is_active: boolean;
  is_super_admin: boolean;
  is_primary_super_admin?: boolean;
  permissions: AdminPermissionsMap | null;
  created_at?: string;
}

interface AdminUserForm {
  id: number | null;
  full_name: string;
  username: string;
  email: string;
  password: string;
  is_active: boolean;
  is_super_admin: boolean;
  permissions: AdminPermissionsMap;
}

function createEmptyForm(): AdminUserForm {
  return {
    id: null,
    full_name: '',
    username: '',
    email: '',
    password: '',
    is_active: true,
    is_super_admin: false,
    permissions: buildEmptyAdminPermissions(),
  };
}

function normalizePermissionsForForm(
  perms: AdminPermissionsMap | null | undefined,
  isSuper: boolean
): AdminPermissionsMap {
  if (isSuper || !perms) return buildAllAdminPermissions();
  const base = buildEmptyAdminPermissions();
  for (const screen of ADMIN_SCREENS) {
    const incoming = perms[screen.key];
    if (incoming?.enabled) {
      base[screen.key] = {
        enabled: true,
        options: Array.isArray(incoming.options) && incoming.options.length > 0
          ? incoming.options
          : screen.options.map((o) => o.key),
      };
    }
  }
  return base;
}

function AdminUsersManagementContent() {
  const { user: currentAdmin } = useAuth();
  const canManage = canUseAdminOption(currentAdmin, 'admin_users', 'manage');

  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState<AdminUserForm>(createEmptyForm);
  const [isEditingPrimary, setIsEditingPrimary] = useState(false);

  const usersPagination = usePagination(users, 10);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem('admin_token') || '';
      const { data, error } = await supabase.rpc('organo_admin_list_users', {
        p_session_token: token,
      });
      if (error) throw new Error(error.message);
      setUsers(Array.isArray((data as any)?.users) ? (data as any).users : []);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao carregar usuários administrativos.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const openCreateModal = () => {
    setForm(createEmptyForm());
    setIsEditingPrimary(false);
    setShowPassword(false);
    setModalOpen(true);
  };

  const openEditModal = (u: AdminUserRow) => {
    const isPrimary = Boolean(u.is_primary_super_admin || isPrimarySuperAdminUsername(u.username));
    setIsEditingPrimary(isPrimary);
    setForm({
      id: u.id,
      full_name: u.full_name || '',
      username: u.username || '',
      email: u.email || '',
      password: '',
      is_active: Boolean(u.is_active),
      is_super_admin: Boolean(u.is_super_admin || isPrimary),
      permissions: normalizePermissionsForForm(u.permissions, Boolean(u.is_super_admin || isPrimary)),
    });
    setShowPassword(false);
    setModalOpen(true);
  };

  const toggleScreen = (screenKey: AdminScreenKey) => {
    const screenDef = ADMIN_SCREENS.find((s) => s.key === screenKey);
    if (!screenDef) return;

    setForm((prev) => {
      const current = prev.permissions[screenKey];
      const nextEnabled = !current?.enabled;
      const nextPermissions: AdminPermissionsMap = {
        ...prev.permissions,
        [screenKey]: {
          enabled: nextEnabled,
          options: nextEnabled ? screenDef.options.map((o) => o.key) : [],
        },
      };
      const allEnabled = ADMIN_SCREENS.every(
        (s) =>
          nextPermissions[s.key]?.enabled &&
          s.options.every((opt) => nextPermissions[s.key]?.options?.includes(opt.key))
      );
      return {
        ...prev,
        is_super_admin: allEnabled,
        permissions: nextPermissions,
      };
    });
  };

  const toggleOption = (screenKey: AdminScreenKey, optionKey: string) => {
    setForm((prev) => {
      const current = prev.permissions[screenKey] || { enabled: false, options: [] };
      const exists = current.options.includes(optionKey);
      const nextOptions = exists
        ? current.options.filter((o) => o !== optionKey)
        : [...current.options, optionKey];

      const nextPermissions: AdminPermissionsMap = {
        ...prev.permissions,
        [screenKey]: {
          enabled: nextOptions.length > 0,
          options: nextOptions,
        },
      };

      const allEnabled = ADMIN_SCREENS.every(
        (s) =>
          nextPermissions[s.key]?.enabled &&
          s.options.every((opt) => nextPermissions[s.key]?.options?.includes(opt.key))
      );

      return {
        ...prev,
        is_super_admin: allEnabled,
        permissions: nextPermissions,
      };
    });
  };

  const handleToggleSuperAdmin = (checked: boolean) => {
    setForm((prev) => ({
      ...prev,
      is_super_admin: checked,
      permissions: checked ? buildAllAdminPermissions() : buildEmptyAdminPermissions(),
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) {
      toast.error('Você não tem permissão para salvar usuários administrativos.');
      return;
    }

    const enabledCount = form.is_super_admin
      ? ADMIN_SCREENS.length
      : ADMIN_SCREENS.filter((s) => form.permissions[s.key]?.enabled).length;

    if (enabledCount === 0) {
      toast.error('Selecione pelo menos uma tela para este usuário visualizar.');
      return;
    }

    setSaving(true);
    try {
      const token = localStorage.getItem('admin_token') || '';
      const { error } = await supabase.rpc('organo_admin_upsert_user', {
        p_session_token: token,
        p_id: form.id,
        p_full_name: form.full_name.trim(),
        p_username: form.username.trim().toLowerCase(),
        p_email: form.email.trim().toLowerCase(),
        p_password: form.password.trim() || null,
        p_is_active: form.is_active,
        p_is_super_admin: form.is_super_admin,
        p_permissions: form.is_super_admin ? buildAllAdminPermissions() : form.permissions,
      });

      if (error) throw new Error(error.message);

      toast.success(form.id ? 'Usuário administrativo atualizado!' : 'Usuário administrativo criado com sucesso!');
      setModalOpen(false);
      await loadUsers();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao salvar usuário administrativo.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (u: AdminUserRow) => {
    if (!canManage) return;
    if (u.is_primary_super_admin || isPrimarySuperAdminUsername(u.username)) {
      toast.error('O Super Admin principal não pode ser desativado.');
      return;
    }

    try {
      const token = localStorage.getItem('admin_token') || '';
      const { error } = await supabase.rpc('organo_admin_upsert_user', {
        p_session_token: token,
        p_id: u.id,
        p_full_name: u.full_name,
        p_username: u.username,
        p_email: u.email,
        p_password: null,
        p_is_active: !u.is_active,
        p_is_super_admin: u.is_super_admin,
        p_permissions: u.permissions || buildAllAdminPermissions(),
      });
      if (error) throw new Error(error.message);
      toast.success(!u.is_active ? 'Usuário ativado!' : 'Usuário desativado e desconectado!');
      await loadUsers();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao alterar status do usuário.');
    }
  };

  const handleDelete = async (u: AdminUserRow) => {
    if (!canManage) return;
    if (u.is_primary_super_admin || isPrimarySuperAdminUsername(u.username)) {
      toast.error('O Super Admin principal não pode ser excluído.');
      return;
    }
    if (!window.confirm(`Deseja realmente excluir o usuário "${u.full_name}" (@${u.username})?`)) {
      return;
    }

    try {
      const token = localStorage.getItem('admin_token') || '';
      const { error } = await supabase.rpc('organo_admin_delete_user', {
        p_session_token: token,
        p_target_id: u.id,
      });
      if (error) throw new Error(error.message);
      toast.success('Usuário administrativo excluído.');
      await loadUsers();
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao excluir usuário.');
    }
  };

  return (
    <AdminLayout theme="organo">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Cabeçalho */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E5E5E5] pb-5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#6F8241] font-semibold">
              Controle de Acesso
            </p>
            <h1 className="text-2xl font-semibold text-[#1A1A1A] mt-1">
              Usuários Administrativos
            </h1>
            <p className="text-sm text-[#767676] mt-1">
              Crie logins individuais para gerentes ou equipe e escolha exatamente quais telas e ações cada usuário pode acessar.
            </p>
          </div>
          <div className="flex items-center gap-2.5 self-start">
            <button
              type="button"
              onClick={loadUsers}
              disabled={loading}
              className="organo-btn-outline px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
            {canManage && (
              <button
                type="button"
                onClick={openCreateModal}
                className="organo-btn-primary px-4 py-2 text-xs uppercase tracking-wider inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Novo Usuário Admin</span>
              </button>
            )}
          </div>
        </div>

        {/* Lista de Usuários */}
        {loading ? (
          <div className="bg-white border border-[#E5E5E5] p-16 flex justify-center">
            <div className="w-7 h-7 border-2 border-[#1F361D] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : users.length === 0 ? (
          <div className="bg-white border border-[#E5E5E5] p-12 text-center space-y-2">
            <ShieldCheck className="w-8 h-8 text-[#6F8241] mx-auto" />
            <p className="text-sm font-medium text-[#1A1A1A]">Nenhum usuário encontrado.</p>
          </div>
        ) : (
          <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4">
            {usersPagination.paginatedItems.map((u) => {
              const isPrimary = Boolean(u.is_primary_super_admin || isPrimarySuperAdminUsername(u.username));
              const isSuper = Boolean(u.is_super_admin || isPrimary || u.permissions === null);
              const enabledCount = countEnabledAdminScreens(u);
              const enabledScreens = isSuper
                ? ADMIN_SCREENS
                : ADMIN_SCREENS.filter((s) => u.permissions?.[s.key]?.enabled);

              return (
                <div
                  key={u.id}
                  className="bg-white border border-[#E5E5E5] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-2 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-semibold text-[#1A1A1A]">{u.full_name}</h3>
                      <span className="text-xs font-mono px-2 py-0.5 bg-[#FAF9F6] border border-[#E5E5E5] text-[#4A4A4A]">
                        @{u.username}
                      </span>
                      {isPrimary ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 bg-[#1F361D] text-white">
                          <Crown className="w-3 h-3" />
                          Super Admin Principal
                        </span>
                      ) : isSuper ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 bg-[#1F361D]/10 text-[#1F361D]">
                          <ShieldCheck className="w-3 h-3" />
                          Acesso Total
                        </span>
                      ) : (
                        <span className="text-[11px] font-medium px-2 py-0.5 bg-[#6F8241]/15 text-[#4A5828]">
                          {enabledCount} de {ADMIN_SCREENS.length} telas
                        </span>
                      )}
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 ${
                          u.is_active
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-red-50 text-red-700 border border-red-200'
                        }`}
                      >
                        {u.is_active ? 'Ativo' : 'Inativo'}
                      </span>
                    </div>

                    <p className="text-xs text-[#767676]">{u.email}</p>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {isSuper ? (
                        <span className="text-[11px] text-[#555555] bg-[#FAF9F6] border border-[#EAEAEA] px-2 py-0.5">
                          Todas as telas e permissões liberadas
                        </span>
                      ) : enabledScreens.length > 0 ? (
                        enabledScreens.map((s) => (
                          <span
                            key={s.key}
                            className="text-[11px] text-[#1F361D] bg-[#FAF9F6] border border-[#E5E5E5] px-2 py-0.5"
                          >
                            {s.label}
                          </span>
                        ))
                      ) : (
                        <span className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5">
                          Nenhuma tela liberada
                        </span>
                      )}
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(u)}
                        className="organo-btn-outline px-3 py-2 text-xs inline-flex items-center gap-1.5"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Editar</span>
                      </button>

                      {!isPrimary && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(u)}
                            title={u.is_active ? 'Desativar usuário' : 'Ativar usuário'}
                            className={`px-3 py-2 text-xs border inline-flex items-center gap-1.5 transition-colors ${
                              u.is_active
                                ? 'border-amber-200 text-amber-800 hover:bg-amber-50'
                                : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                            }`}
                          >
                            <Power className="w-3.5 h-3.5" />
                            <span>{u.is_active ? 'Desativar' : 'Ativar'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDelete(u)}
                            title="Excluir usuário"
                            className="px-3 py-2 text-xs border border-red-200 text-red-700 hover:bg-red-50 inline-flex items-center gap-1.5 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Excluir</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <AdminPagination
            page={usersPagination.page}
            totalPages={usersPagination.totalPages}
            totalItems={usersPagination.totalItems}
            pageSize={usersPagination.pageSize}
            onPageChange={usersPagination.setPage}
            itemLabel="usuários"
          />
          </div>
        )}
      </div>

      {/* Modal Criar / Editar Usuário */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-[#E5E5E5] w-full max-w-3xl max-h-[90vh] flex flex-col my-auto">
            <div className="px-6 py-4 border-b border-[#E5E5E5] flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-[#1A1A1A]">
                  {form.id ? 'Editar Usuário Administrativo' : 'Novo Usuário Administrativo'}
                </h2>
                <p className="text-xs text-[#767676] mt-0.5">
                  Defina as credenciais e marque as telas e opções visíveis para este acesso.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-[#767676] hover:text-[#1A1A1A]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex flex-col flex-1 overflow-hidden">
              <div className="p-6 space-y-6 overflow-y-auto flex-1">
                {/* Dados de Acesso */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1">
                      Nome Completo *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.full_name}
                      onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                      placeholder="Ex.: Maria Gerente"
                      className="organo-input"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1">
                      Login (Usuário) *
                    </label>
                    <input
                      type="text"
                      required
                      disabled={isEditingPrimary}
                      value={form.username}
                      onChange={(e) =>
                        setForm({ ...form, username: e.target.value.replace(/\s+/g, '').toLowerCase() })
                      }
                      placeholder="Ex.: gerente.maria"
                      className={`organo-input font-mono ${isEditingPrimary ? 'bg-[#FAF9F6] text-[#767676]' : ''}`}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1">
                      E-mail
                    </label>
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      placeholder="gerente@grupoorgano.com.br"
                      className="organo-input"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#1A1A1A] mb-1">
                      {form.id ? 'Nova Senha (deixe vazio para manter)' : 'Senha de Acesso *'}
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#8A8A8A] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required={!form.id}
                        minLength={form.id && !form.password ? undefined : 6}
                        value={form.password}
                        onChange={(e) => setForm({ ...form, password: e.target.value })}
                        placeholder={form.id ? '••••••••' : 'Mínimo 6 caracteres'}
                        className="organo-input pl-9 pr-10"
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

                  <div className="flex items-end">
                    <label
                      className={`flex items-center gap-2.5 p-3 border w-full cursor-pointer ${
                        isEditingPrimary
                          ? 'bg-[#FAF9F6] border-[#E5E5E5] opacity-70 cursor-not-allowed'
                          : 'bg-white border-[#E5E5E5] hover:border-[#1F361D]/40'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={form.is_active}
                        disabled={isEditingPrimary}
                        onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                        className="w-4 h-4 accent-[#1F361D]"
                      />
                      <span className="text-xs font-medium text-[#1A1A1A]">
                        Usuário ativo (pode fazer login)
                      </span>
                    </label>
                  </div>
                </div>

                {/* Seletor de Telas e Permissões */}
                <div className="space-y-3 border-t border-[#E5E5E5] pt-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[#1A1A1A]">
                        Visibilidade de Telas e Opções
                      </h3>
                      <p className="text-xs text-[#767676]">
                        Marque apenas as telas e ações que este usuário poderá enxergar no painel Admin.
                      </p>
                    </div>
                    {!isEditingPrimary && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleSuperAdmin(true)}
                          className="text-xs px-2.5 py-1.5 border border-[#1F361D] text-[#1F361D] hover:bg-[#1F361D]/5 inline-flex items-center gap-1"
                        >
                          <CheckSquare className="w-3.5 h-3.5" />
                          <span>Marcar Todas</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleSuperAdmin(false)}
                          className="text-xs px-2.5 py-1.5 border border-[#D4D4D4] text-[#555555] hover:bg-[#FAF9F6] inline-flex items-center gap-1"
                        >
                          <Square className="w-3.5 h-3.5" />
                          <span>Desmarcar</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Atalho Super Admin */}
                  <label
                    className={`flex items-center justify-between gap-3 p-3.5 border ${
                      form.is_super_admin
                        ? 'bg-[#1F361D]/5 border-[#1F361D]/40'
                        : 'bg-[#FAF9F6] border-[#E5E5E5]'
                    } ${isEditingPrimary ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={form.is_super_admin}
                        disabled={isEditingPrimary}
                        onChange={(e) => handleToggleSuperAdmin(e.target.checked)}
                        className="w-4 h-4 accent-[#1F361D]"
                      />
                      <div>
                        <p className="text-xs font-semibold text-[#1A1A1A]">
                          Acesso Total (Super Admin)
                        </p>
                        <p className="text-[11px] text-[#767676]">
                          Libera todas as telas e ações do painel administrativo, inclusive criar novos usuários.
                        </p>
                      </div>
                    </div>
                    <Crown className="w-4 h-4 text-[#1F361D] shrink-0" />
                  </label>

                  {/* Grade de Telas */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {ADMIN_SCREENS.map((screen) => {
                      const entry = form.permissions[screen.key];
                      const enabled = form.is_super_admin || Boolean(entry?.enabled);

                      return (
                        <div
                          key={screen.key}
                          className={`border p-3.5 transition-colors ${
                            enabled
                              ? 'bg-white border-[#1F361D]/40'
                              : 'bg-[#FAF9F6]/60 border-[#EAEAEA]'
                          }`}
                        >
                          <label
                            className={`flex items-start gap-2.5 ${
                              isEditingPrimary ? 'cursor-not-allowed' : 'cursor-pointer'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={enabled}
                              disabled={isEditingPrimary}
                              onChange={() => toggleScreen(screen.key)}
                              className="w-4 h-4 mt-0.5 accent-[#1F361D]"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#1A1A1A]">{screen.label}</p>
                              <p className="text-[11px] text-[#767676] leading-snug mt-0.5">
                                {screen.description}
                              </p>
                            </div>
                          </label>

                          {enabled && screen.options.length > 0 && (
                            <div className="mt-2.5 pt-2.5 border-t border-[#F0F0F0] pl-6 space-y-1.5">
                              {screen.options.map((opt) => {
                                const optChecked =
                                  form.is_super_admin || Boolean(entry?.options?.includes(opt.key));
                                return (
                                  <label
                                    key={opt.key}
                                    className={`flex items-center gap-2 text-[11px] text-[#4A4A4A] ${
                                      isEditingPrimary ? 'cursor-not-allowed' : 'cursor-pointer'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={optChecked}
                                      disabled={isEditingPrimary}
                                      onChange={() => toggleOption(screen.key, opt.key)}
                                      className="w-3.5 h-3.5 accent-[#6F8241]"
                                    />
                                    <span>{opt.label}</span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="px-6 py-4 border-t border-[#E5E5E5] bg-[#FAF9F6] flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="organo-btn-outline px-5 py-2 text-xs uppercase tracking-wider"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="organo-btn-primary px-6 py-2 text-xs uppercase tracking-wider disabled:opacity-50"
                >
                  {saving ? 'Salvando...' : form.id ? 'Salvar Alterações' : 'Criar Usuário'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}

export default function AdminUsersManagement() {
  return (
    <WithAdminAuth>
      <AdminUsersManagementContent />
    </WithAdminAuth>
  );
}
