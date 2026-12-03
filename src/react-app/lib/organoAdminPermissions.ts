export type AdminScreenKey =
  | 'dashboard'
  | 'orders'
  | 'products'
  | 'banners'
  | 'closings'
  | 'awards'
  | 'withdrawals'
  | 'affiliates'
  | 'reports'
  | 'settings'
  | 'tutorials'
  | 'admin_users';

export interface AdminScreenOption {
  key: string;
  label: string;
}

export interface AdminScreenConfig {
  key: AdminScreenKey;
  path: string;
  label: string;
  description: string;
  options: AdminScreenOption[];
}

export interface AdminScreenPermission {
  enabled: boolean;
  options: string[];
}

export type AdminPermissionsMap = Partial<Record<AdminScreenKey, AdminScreenPermission>>;

export interface AdminPermissionSubject {
  username?: string;
  is_super_admin?: boolean;
  permissions?: AdminPermissionsMap | null;
}

export const ADMIN_SCREENS: AdminScreenConfig[] = [
  {
    key: 'dashboard',
    path: '/admin/dashboard',
    label: 'Dashboard',
    description: 'Visão geral executiva, gráficos de receita, conversão e alertas operacionais.',
    options: [{ key: 'view', label: 'Visualizar indicadores e gráficos' }],
  },
  {
    key: 'orders',
    path: '/admin/pedidos',
    label: 'Pedidos',
    description: 'Pedidos da loja e kits de adesão, status de pagamento e código de rastreio.',
    options: [
      { key: 'view', label: 'Visualizar pedidos' },
      { key: 'manage_status', label: 'Alterar status / aprovar pagamento / informar rastreio' },
    ],
  },
  {
    key: 'products',
    path: '/admin/produtos',
    label: 'Produtos',
    description: 'Catálogo de produtos, categorias, estoque, kit de adesão e regras de comissão.',
    options: [
      { key: 'view', label: 'Visualizar produtos e categorias' },
      { key: 'create_edit', label: 'Criar e editar produtos/categorias' },
      { key: 'delete', label: 'Excluir produtos' },
    ],
  },
  {
    key: 'banners',
    path: '/admin/banners',
    label: 'Banners',
    description: 'Carrossel hero da página inicial (desktop e mobile).',
    options: [
      { key: 'view', label: 'Visualizar banners' },
      { key: 'manage', label: 'Criar, editar, ordenar e excluir banners' },
    ],
  },
  {
    key: 'closings',
    path: '/admin/fechamento',
    label: 'Fechamento Mensal',
    description: 'Apuração mensal de ativação, liberação de saldos e histórico de fechamentos.',
    options: [
      { key: 'view', label: 'Visualizar fechamentos' },
      { key: 'run_closing', label: 'Executar fechamento e liberar saldos' },
    ],
  },
  {
    key: 'awards',
    path: '/admin/premiacoes',
    label: 'Premiações 7★',
    description: 'Premiações do plano de carreira 7 Estrelas e controle de entregas.',
    options: [
      { key: 'view', label: 'Visualizar premiações' },
      { key: 'manage', label: 'Aprovar e marcar entrega de prêmios' },
    ],
  },
  {
    key: 'withdrawals',
    path: '/admin/withdrawals',
    label: 'Saques PIX',
    description: 'Solicitações de saque dos participantes e comprovantes.',
    options: [
      { key: 'view', label: 'Visualizar solicitações de saque' },
      { key: 'approve_pay', label: 'Aprovar, marcar como pago ou rejeitar saques' },
    ],
  },
  {
    key: 'affiliates',
    path: '/admin/affiliates',
    label: 'Participantes',
    description: 'Cadastro de participantes, rede, status de ativação e indicações.',
    options: [
      { key: 'view', label: 'Visualizar participantes' },
      { key: 'manage', label: 'Editar e gerenciar participantes' },
    ],
  },
  {
    key: 'reports',
    path: '/admin/reports',
    label: 'Relatórios',
    description: 'Relatórios gerenciais de receita, comissões, margem líquida e vendas.',
    options: [
      { key: 'view', label: 'Visualizar relatórios e gráficos' },
      { key: 'export_pdf', label: 'Exportar relatórios em PDF' },
    ],
  },
  {
    key: 'settings',
    path: '/admin/settings',
    label: 'Regras & Configs',
    description: 'Taxa de adesão, janela de saque, perfis de comissão, plano 7★ e e-mail de suporte.',
    options: [
      { key: 'view', label: 'Visualizar regras e configurações' },
      { key: 'edit', label: 'Alterar regras, perfis de comissão e configurações' },
    ],
  },
  {
    key: 'tutorials',
    path: '/admin/tutoriais',
    label: 'Tutoriais',
    description: 'Vídeos de treinamento exibidos no site e no escritório virtual.',
    options: [
      { key: 'view', label: 'Visualizar tutoriais' },
      { key: 'manage', label: 'Criar, editar e excluir tutoriais' },
    ],
  },
  {
    key: 'admin_users',
    path: '/admin/usuarios',
    label: 'Usuários Admin',
    description: 'Criação e controle de acessos dos usuários do painel administrativo.',
    options: [
      { key: 'view', label: 'Visualizar usuários administrativos' },
      { key: 'manage', label: 'Criar, editar permissões, desativar e excluir usuários' },
    ],
  },
];

export function buildAllAdminPermissions(): AdminPermissionsMap {
  const map: AdminPermissionsMap = {};
  for (const screen of ADMIN_SCREENS) {
    map[screen.key] = {
      enabled: true,
      options: screen.options.map((o) => o.key),
    };
  }
  return map;
}

export function buildEmptyAdminPermissions(): AdminPermissionsMap {
  const map: AdminPermissionsMap = {};
  for (const screen of ADMIN_SCREENS) {
    map[screen.key] = {
      enabled: false,
      options: [],
    };
  }
  return map;
}

export function isPrimarySuperAdminUsername(username?: string | null): boolean {
  const u = (username || '').toLowerCase();
  return u === 'organo' || u === 'cashmais';
}

export function isAdminSuperUser(admin?: AdminPermissionSubject | null): boolean {
  if (!admin) return false;
  if (admin.is_super_admin) return true;
  if (isPrimarySuperAdminUsername(admin.username)) return true;
  // Compatibilidade retroativa: antes da migration ou sem mapa de permissões, mantém acesso total
  if (admin.permissions === null || admin.permissions === undefined) return true;
  return false;
}

export function canAccessAdminScreen(
  admin: AdminPermissionSubject | null | undefined,
  screenKey: AdminScreenKey
): boolean {
  if (!admin) return false;
  if (isAdminSuperUser(admin)) return true;
  const entry = admin.permissions?.[screenKey];
  return Boolean(entry?.enabled);
}

export function canUseAdminOption(
  admin: AdminPermissionSubject | null | undefined,
  screenKey: AdminScreenKey,
  optionKey: string
): boolean {
  if (!admin) return false;
  if (isAdminSuperUser(admin)) return true;
  const entry = admin.permissions?.[screenKey];
  if (!entry?.enabled) return false;
  return Array.isArray(entry.options) && entry.options.includes(optionKey);
}

export function getScreenKeyByPath(pathname: string): AdminScreenKey | null {
  const match = ADMIN_SCREENS.find((s) => pathname === s.path || pathname.startsWith(`${s.path}/`));
  return match ? match.key : null;
}

export function getFirstAllowedAdminPath(admin?: AdminPermissionSubject | null): string {
  if (!admin || isAdminSuperUser(admin)) return '/admin/dashboard';
  const first = ADMIN_SCREENS.find((s) => canAccessAdminScreen(admin, s.key));
  return first ? first.path : '/admin/dashboard';
}

export function countEnabledAdminScreens(admin?: AdminPermissionSubject | null): number {
  if (!admin) return 0;
  if (isAdminSuperUser(admin)) return ADMIN_SCREENS.length;
  return ADMIN_SCREENS.filter((s) => canAccessAdminScreen(admin, s.key)).length;
}
