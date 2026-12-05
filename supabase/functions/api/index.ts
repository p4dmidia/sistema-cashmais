// supabase/functions/api/index.ts
import { Hono } from 'https://deno.land/x/hono@v3.7.4/mod.ts'
import { cors } from 'https://deno.land/x/hono@v3.7.4/middleware.ts'
import { getCookie, setCookie } from 'https://deno.land/x/hono@v3.7.4/helper/cookie/index.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import bcrypt from 'https://esm.sh/bcryptjs@2.4.3'
import { z } from 'https://esm.sh/zod@3.24.3'

const app = new Hono()

function createSupabase() {
  const url = Deno.env.get('SUPABASE_URL') || ''
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
  return createClient(url, key)
}

function getCookieOptions(c: any, maxAge: number) {
  try {
    const origin = c.req.header('origin') || c.req.header('referer') || '';
    console.log(`[getCookieOptions] Origin detectada: ${origin}`);
    const isLocal = origin.includes('localhost') || origin.includes('127.0.0.1');
    console.log(`[getCookieOptions] isLocal: ${isLocal}`);
    return {
      httpOnly: true,
      secure: !isLocal,
      sameSite: 'Lax' as const,
      path: '/',
      maxAge
    };
  } catch (err) {
    console.error('[getCookieOptions] Erro crítico:', err);
    // Fallback seguro
    return {
      httpOnly: true,
      secure: true,
      sameSite: 'Lax' as const,
      path: '/',
      maxAge
    };
  }
}

function getAuthToken(c: any, sessionName: string) {
  const xSession = c.req.header('x-session-token') || c.req.header('X-Session-Token');
  const cookieToken = getCookie(c, sessionName);
  const authHeader = c.req.header('authorization') || c.req.header('Authorization');
  let bearerToken = authHeader?.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : null;

  if (bearerToken && (bearerToken.length > 100 || bearerToken.startsWith('eyJ'))) {
    bearerToken = null;
  }

  const token = xSession || bearerToken || cookieToken || null;
  return token;
}

async function releaseBlockedIfQualified(client: any, affiliateId: number) {
  const { count } = await client
    .from('affiliates')
    .select('id', { count: 'exact', head: true })
    .eq('sponsor_id', affiliateId)
    .eq('is_active', true)
  if (!count || count < 3) return
  const { data: affData } = await client.from('affiliates').select('cpf').eq('id', affiliateId).single()
  const profileId = await ensureUserProfileExists(client, affiliateId, affData?.cpf || '')
  if (!profileId) return
  let sumBlocked = 0
  try {
    const { data: blockedRows } = await client
      .from('commission_distributions')
      .select('commission_amount, is_blocked')
      .eq('affiliate_id', affiliateId)
      .eq('is_blocked', true)
    sumBlocked = (blockedRows || []).reduce((s: number, r: any) => s + Number(r.commission_amount || 0), 0)
  } catch {
    const { data: settingsRow2 } = await client
      .from('user_settings')
      .select('frozen_balance')
      .eq('user_id', profileId)
      .single()
    sumBlocked = Number((settingsRow2 as any)?.frozen_balance || 0)
  }
  if (sumBlocked <= 0) return
  const { data: settingsRow } = await client
    .from('user_settings')
    .select('id, available_balance, frozen_balance')
    .eq('user_id', profileId)
    .single()
  const currentAvail = Number((settingsRow as any)?.available_balance || 0)
  const currentFrozen = Number((settingsRow as any)?.frozen_balance || 0)
  const newAvail = currentAvail + sumBlocked
  const newFrozen = Math.max(0, currentFrozen - sumBlocked)
  if (settingsRow) {
    await client
      .from('user_settings')
      .update({ available_balance: newAvail, frozen_balance: newFrozen, is_active_this_month: true, updated_at: new Date().toISOString() })
      .eq('id', (settingsRow as any).id)
  } else {
    await client
      .from('user_settings')
      .insert({ user_id: profileId, total_earnings: sumBlocked, available_balance: newAvail, frozen_balance: newFrozen, is_active_this_month: true, updated_at: new Date().toISOString() })
  }
  try {
    await client
      .from('commission_distributions')
      .update({ is_blocked: false, released_at: new Date().toISOString() })
      .eq('affiliate_id', affiliateId)
      .eq('is_blocked', true)
  } catch { }
}

async function getCommissionSettingsSupabase(client: any) {
  const { data } = await client
    .from('system_commission_settings')
    .select('level, percentage')
    .eq('is_active', true)
    .order('level', { ascending: true })
  if (Array.isArray(data) && data.length) return data.map((s: any) => ({ level: s.level as number, percentage: s.percentage as number }))
  return Array.from({ length: 10 }, (_, i) => ({ level: i + 1, percentage: 10 }))
}

async function hasMinimumReferralsSupabase(client: any, affiliateId: number) {
  const { count } = await client
    .from('affiliates')
    .select('id', { count: 'exact', head: true })
    .eq('sponsor_id', affiliateId)
    .eq('is_active', true)
  return (count || 0) >= 3
}

async function getAffiliateSponsorSupabase(client: any, affiliateId: number) {
  const { data } = await client
    .from('affiliates')
    .select('sponsor_id')
    .eq('id', affiliateId)
    .single()
  return (data as any)?.sponsor_id || null
}

async function getOrCreateAffiliateProfileSupabase(client: any, affiliateId: number) {
  const { data: affData } = await client.from('affiliates').select('cpf').eq('id', affiliateId).maybeSingle()
  const profileId = await ensureUserProfileExists(client, affiliateId, affData?.cpf || '')
  return profileId ? { id: profileId } : null
}

async function ensureUserProfileExists(client: any, affiliateId: string | number, cpf: string): Promise<number | null> {
  const mochaUserId = `affiliate_${String(affiliateId)}`
  const { data: byMocha } = await client
    .from('user_profiles')
    .select('id, mocha_user_id, cpf')
    .eq('mocha_user_id', mochaUserId)
    .maybeSingle()
  if ((byMocha as any)?.id) return (byMocha as any).id as number
  const cleanCpf = String(cpf || '').replace(/\D/g, '')
  const { data: byCpf } = await client
    .from('user_profiles')
    .select('id, mocha_user_id, cpf')
    .eq('cpf', cleanCpf)
    .maybeSingle()
  if ((byCpf as any)?.id) {
    const pid = (byCpf as any).id
    await client
      .from('user_profiles')
      .update({ mocha_user_id: mochaUserId, role: 'affiliate', is_active: true, updated_at: new Date().toISOString() })
      .eq('id', pid)
    return pid as number
  }
  const { data: created } = await client
    .from('user_profiles')
    .insert({ mocha_user_id: mochaUserId, cpf: cleanCpf, role: 'affiliate', is_active: true, created_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .select('id')
    .single()
  return ((created as any)?.id ?? null) as number | null
}

async function ensureProfileExists(client: any, cpf: string, affiliateId: string | number): Promise<number | null> {
  return await ensureUserProfileExists(client, affiliateId, cpf)
}

async function recordCommissionSupabase(client: any, purchaseId: number, affiliateId: number, level: number, commissionAmount: number, commissionPercentage: number, baseCashback: number, isBlocked: boolean) {
  const payload: any = { purchase_id: purchaseId, affiliate_id: affiliateId, level, commission_amount: commissionAmount, commission_percentage: commissionPercentage, base_cashback: baseCashback, created_at: new Date().toISOString() }
  if (typeof isBlocked === 'boolean') payload.is_blocked = isBlocked
  const { error } = await client.from('commission_distributions').insert(payload)
  if (error && String(error.message || '').toLowerCase().includes('is_blocked')) {
    const { error: fb } = await client.from('commission_distributions').insert({ purchase_id: purchaseId, affiliate_id: affiliateId, level, commission_amount: commissionAmount, commission_percentage: commissionPercentage, base_cashback: baseCashback, created_at: new Date().toISOString() })
    if (fb) return false
    return true
  }
  return !error
}

async function updateEarningsSupabase(client: any, userId: number, commissionAmount: number, isBlocked: boolean) {
  const { error } = await client
    .from('user_settings')
    .upsert({ user_id: userId, total_earnings: commissionAmount, available_balance: isBlocked ? 0 : commissionAmount, frozen_balance: isBlocked ? commissionAmount : 0, is_active_this_month: true, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
  return !error
}

async function distributeNetworkCommissionsSupabase(client: any, purchaseId: number, customerType: 'affiliate' | 'user', customerId: number, baseCashback: number) {
  const settings = await getCommissionSettingsSupabase(client)
  const totalDistributable = baseCashback * 0.70
  let totalDistributed = 0

  if (customerType === 'affiliate') {
    const { data: customer, error: custErr } = await client
      .from('affiliates')
      .select('id, sponsor_id')
      .eq('id', customerId)
      .eq('is_active', true)
      .maybeSingle()
    
    if (custErr) console.warn('[distributeNetworkCommissionsSupabase] Error fetching customer:', custErr);

    if (customer) {
      let currentAffiliateId: number | null = customerId
      let currentLevel = 0
      while (currentAffiliateId && currentLevel < 10) {
        const settingsLevel = currentLevel === 0 ? 1 : currentLevel
        const lvl = settings.find((s: any) => s.level === settingsLevel) || { level: settingsLevel, percentage: 10 }
        
        // Safety check for amount
        const percentage = Number(lvl.percentage || 0);
        const amount = totalDistributable * (percentage / 100)
        
        if (isNaN(amount) || amount < 0) {
           console.warn(`[distributeNetworkCommissionsSupabase] Invalid amount calculation at level ${currentLevel}:`, { totalDistributable, percentage });
           break;
        }

        const qualifies = currentLevel <= 1 ? true : await hasMinimumReferralsSupabase(client, currentAffiliateId)
        totalDistributed += amount
        
        await recordCommissionSupabase(client, purchaseId, currentAffiliateId, currentLevel, amount, percentage, baseCashback, !qualifies)
        
        const profile = await getOrCreateAffiliateProfileSupabase(client, currentAffiliateId)
        if (profile?.id) {
          await updateEarningsSupabase(client, profile.id, amount, !qualifies)
        }
        
        currentAffiliateId = currentLevel === 0 ? (customer as any).sponsor_id : await getAffiliateSponsorSupabase(client, currentAffiliateId)
        currentLevel++
        if (!currentAffiliateId) break
      }
    }
  }

  const undistributed = Math.max(0, totalDistributable - totalDistributed)
  const finalCashmaisShare = (baseCashback * 0.30) + undistributed
  
  await client.from('commission_distributions').insert({ 
    purchase_id: purchaseId, 
    affiliate_id: 0, 
    level: 999, 
    commission_amount: finalCashmaisShare, 
    commission_percentage: 0, 
    base_cashback: baseCashback, 
    created_at: new Date().toISOString() 
  })
}

app.use('*', cors({
  origin: (origin) => origin || '*',
  allowHeaders: ['Authorization', 'Content-Type', 'X-Client-Info', 'Cookie', 'X-Session-Token', 'x-session-token'],
  allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  credentials: true,
}))
// CORREÇÃO DE ROTEAMENTO DEFINITIVA: Regex relaxada para captura total
const affiliateRegisterRegex = /.*affiliate\/register/;
const companyRegisterRegex = /.*empresa\/registrar/;

app.get('/health', (c) => c.json({ ok: true, version: 'v20-header-fix' }))
app.get('/api/health', (c) => c.json({ ok: true, version: 'v20-header-fix' }))
app.get('/api/auth/diag', (c) => {
  const headers: Record<string, string> = {}
  c.req.raw.headers.forEach((v, k) => {
    if (k.toLowerCase().includes('key') || k.toLowerCase().includes('auth') || k.toLowerCase().includes('cookie')) {
      headers[k] = v.substring(0, 10) + '...'
    } else {
      headers[k] = v
    }
  })
  return c.json({
    ok: true,
    version: 'v20-header-fix',
    info: 'Diagnostics for authentication headers and cookies.',
    headers
  })
})

const CompanyRegisterSchema = z.object({
  razao_social: z.string().min(1),
  nome_fantasia: z.string().min(1),
  cnpj: z.string().min(14),
  email: z.string().email(),
  telefone: z.string().min(10),
  responsavel: z.string().min(1),
  senha: z.string().min(6),
  address_street: z.string().min(1),
  address_number: z.string().min(1),
  address_complement: z.string().optional(),
  address_district: z.string().min(1),
  address_city: z.string().min(1),
  address_state: z.string().min(2),
  address_zip: z.string().min(8),
  site_instagram: z.string().optional(),
  description: z.string().optional(),
  whatsapp: z.string().optional(),
  thumbnail_url: z.string().optional(),
  category_id: z.string().optional(),
  latitude: z.number().nullable().optional(),
  longitude: z.number().nullable().optional(),
})

const CategorySchema = z.object({
  name: z.string().min(1),
  icon: z.string().min(1),
  slug: z.string().min(1),
})

const PublicProfileSchema = z.object({
  nome_fantasia: z.string().min(1),
  description: z.string().min(1),
  whatsapp: z.string().min(10),
  latitude: z.number(),
  longitude: z.number(),
  thumbnail_url: z.string().url().optional(),
})

app.all('/api/empresa/registrar', async (c: any) => {
  console.log('[COMPANY_REGISTER] Matched /api/empresa/registrar')
  return await handleCompanyRegister(c)
})
app.all('/empresa/registrar', async (c: any) => {
  console.log('[COMPANY_REGISTER] Matched /empresa/registrar')
  return await handleCompanyRegister(c)
})

async function handleCompanyRegister(c: any) {
  try {
    const body = await c.req.json()
    const parsed = CompanyRegisterSchema.safeParse(body)
    if (!parsed.success) return c.json({ error: 'Dados inválidos', details: parsed.error.format() }, 400)

    const data = parsed.data
    const supabase = createSupabase()
    const cleanCnpj = String(data.cnpj).replace(/\D/g, '')

    if (cleanCnpj.length !== 14 || /^([0-9])\1{13}$/.test(cleanCnpj)) {
      return c.json({ error: 'CNPJ inválido' }, 400)
    }

    const { data: existingEmail } = await supabase.from('companies').select('id').eq('email', data.email).maybeSingle()
    if (existingEmail) return c.json({ error: 'Email já cadastrado' }, 409)

    const { data: existingCnpj } = await supabase.from('companies').select('id').eq('cnpj', cleanCnpj).maybeSingle()
    if (existingCnpj) return c.json({ error: 'CNPJ já cadastrado' }, 409)

    const passwordHash = await bcrypt.hash(data.senha, 10)
    const { data: newCompany, error: companyError } = await supabase
      .from('companies')
      .insert({
        razao_social: data.razao_social,
        nome_fantasia: data.nome_fantasia,
        cnpj: cleanCnpj,
        email: data.email,
        telefone: String(data.telefone).replace(/\D/g, ''),
        responsavel: data.responsavel,
        senha_hash: passwordHash,
        address_street: data.address_street,
        address_number: data.address_number,
        address_complement: data.address_complement || '',
        address_district: data.address_district,
        address_city: data.address_city,
        address_state: data.address_state,
        address_zip: String(data.address_zip).replace(/\D/g, ''),
        site_instagram: data.site_instagram || '',
        description: data.description || '',
        whatsapp: String(data.whatsapp || '').replace(/\D/g, ''),
        thumbnail_url: data.thumbnail_url || '',
        latitude: data.latitude,
        longitude: data.longitude,
        is_active: true
      })
      .select()
      .maybeSingle()

    if (companyError || !newCompany) {
      return c.json({ error: 'Erro ao cadastrar empresa', details: companyError?.message }, 500)
    }

    if (data.category_id) {
      await supabase.from('company_categories').insert({
        company_id: (newCompany as any).id,
        category_id: data.category_id
      })
    }

    await supabase.from('company_cashback_config').insert({ company_id: (newCompany as any).id, cashback_percentage: 5.0 })
    return c.json({ success: true, message: 'Empresa cadastrada!', id: (newCompany as any).id })
  } catch (e) {
    return c.json({ error: 'Erro interno', details: (e as any).message }, 500)
  }
}

app.all('/api/affiliate/register', async (c: any) => {
  return await handleAffiliateRegister(c)
})
app.all('/affiliate/register', async (c: any) => {
  return await handleAffiliateRegister(c)
})

async function handleAffiliateRegister(c: any) {
  try {
    const body = await c.req.json()
    console.log('[AFFILIATE_REGISTER] Request body received:', JSON.stringify({ ...body, password: '***' }))

    const parsed = z.object({
      full_name: z.string().min(1),
      cpf: z.string().min(11),
      email: z.string().email(),
      whatsapp: z.string().nullable().optional(),
      password: z.string().min(6),
      referral_code: z.string().nullable().optional(),
    }).safeParse(body)

    if (!parsed.success) {
      console.log('[AFFILIATE_REGISTER] Validation failed:', parsed.error.format())
      return c.json({ error: 'Dados inválidos', field_errors: parsed.error.flatten().fieldErrors }, 400)
    }

    const client = createSupabase();

    // 1. Criptografar a senha para o banco de dados (bcrypt)
    // Isso garante consistência com o login_affiliate e o cadastro de empresas
    const passwordHash = await bcrypt.hash(parsed.data.password, 10);

    // 2. Resolver o Patrocinador Raiz pelo código de indicação do link
    console.log('[AFFILIATE_REGISTER] Resolving root sponsor...')
    const { data: rootSponsor, error: sponsorErr } = await client
      .from('affiliates')
      .select('id, full_name, referral_code')
      .eq('referral_code', parsed.data.referral_code || '')
      .maybeSingle()

    let targetParentId: number | null = null
    let targetSlot: number | null = null

    if (rootSponsor) {
      console.log(`[AFFILIATE_REGISTER] Root Sponsor found: ${rootSponsor.full_name} (ID: ${rootSponsor.id})`)

      // 3. Buscar preferência e calcular posicionamento (Spillover)
      const pref = await getSponsorPreference(client, rootSponsor.id)
      console.log(`[AFFILIATE_REGISTER] Sponsor preference: ${pref}`)

      const placement = await findPlacementTargetAndSlot(client, rootSponsor.id, pref)
      targetParentId = placement.parentId
      targetSlot = placement.slot
      console.log(`[AFFILIATE_REGISTER] Placement resolved: Parent=${targetParentId}, Slot=${targetSlot}`)
    } else {
      console.warn('[AFFILIATE_REGISTER] No root sponsor found. Registering as top-level.')
      // Se não tem padrinho, o sistema pode decidir o que fazer. 
      // Aqui vamos deixar como null e a RPC tratará como lixo/topo se permitido, ou erro se obrigatório.
    }

    // 4. Chamar a RPC V3 com o Parente Direto e Slot calculados
    console.log('[AFFILIATE_REGISTER] Calling RPC register_affiliate_v3...')
    const { data: result, error: rpcError } = await client.rpc('register_affiliate_v3', {
      p_full_name: parsed.data.full_name,
      p_cpf: parsed.data.cpf,
      p_email: parsed.data.email,
      p_password_hash: passwordHash,
      p_phone: parsed.data.whatsapp || null,
      p_sponsor_id: targetParentId, // Agora passa o PAI DIRETO calculado
      p_position_slot: targetSlot   // Agora passa o SLOT exato (0, 1 ou 2)
    });

    if (rpcError) {
      console.error('[AFFILIATE_REGISTER] RPC Error:', rpcError);
      return c.json({
        error: 'Erro ao cadastrar afiliado',
        details: rpcError.message,
        hint: rpcError.hint
      }, 500);
    }

    console.log('[AFFILIATE_REGISTER] Success:', result)
    return c.json({ success: true, data: result });
  } catch (e) {
    console.error('[AFFILIATE_REGISTER] Critical Exception:', e)
    return c.json({ error: 'Erro interno', details: (e as any).message }, 500);
  }
}





const AdminLoginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1)
})

app.post('/admin/login', async (c) => {
  try {
    const body = await c.req.json()
    const parsed = AdminLoginSchema.safeParse(body)
    if (!parsed.success) return c.json({ error: 'Dados inválidos' }, 400)
    const { username, password } = parsed.data
    const supabase = createSupabase()
    const { data: adminUser, error } = await supabase
      .from('admin_users')
      .select('id, username, email, full_name, password_hash, is_active')
      .eq('username', username)
      .eq('is_active', true)
      .single()
    if (error || !adminUser) return c.json({ error: 'Usuário não encontrado' }, 404)
    const ok = await bcrypt.compare(password, (adminUser as any).password_hash)
    if (!ok) return c.json({ error: 'Credenciais inválidas' }, 401)
    const sessionToken = crypto.randomUUID() + '-' + Date.now()
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
    const { error: sessErr } = await supabase
      .from('admin_sessions')
      .insert({ admin_user_id: (adminUser as any).id, session_token: sessionToken, expires_at: expiresAt })
    if (sessErr) return c.json({ error: 'Erro interno do servidor' }, 500)
    setCookie(c, 'admin_session', sessionToken, getCookieOptions(c, 24 * 60 * 60))
    await supabase
      .from('admin_audit_logs')
      .insert({ admin_user_id: (adminUser as any).id, action: 'LOGIN', entity_type: 'admin_session' })
    return c.json({ success: true, token: sessionToken, admin: { id: (adminUser as any).id, username: (adminUser as any).username, email: (adminUser as any).email, full_name: (adminUser as any).full_name } })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor', details: (e as any)?.message || (e as any)?.description || JSON.stringify(e) }, 500)
  }
})

app.post('/api/admin/login', async (c) => {
  try {
    const body = await c.req.json()
    console.log('[ADMIN_LOGIN] Request body arrived:', JSON.stringify({ ...body, password: '***' }))
    const parsed = AdminLoginSchema.safeParse(body)
    if (!parsed.success) return c.json({ error: 'Dados inválidos' }, 400)
    const { username, password } = parsed.data

    // SANITY CHECK
    const testHash = await bcrypt.hash('admin123', 12)
    const testOk = await bcrypt.compare('admin123', testHash)
    console.log(`[ADMIN_LOGIN] SANITY CHECK: ${testOk ? 'PASSED' : 'FAILED'} | Local Generated Hash: ${testHash}`)

    console.log(`[ADMIN_LOGIN] Attempting login for: [${username}] | Pass length: ${password?.length}`)

    const supabase = createSupabase()
    const { data: adminUser, error } = await supabase
      .schema('public')
      .from('admin_users')
      .select('id, username, email, full_name, password_hash, is_active')
      .eq('username', username)
      .eq('is_active', true)
      .maybeSingle()

    if (error || !adminUser) {
      console.log('[ADMIN_LOGIN] User not found or DB error:', error || 'User missing')
      return c.json({ error: 'Usuário não encontrado' }, 404)
    }

    const ok = await bcrypt.compare(password, (adminUser as any).password_hash)
    console.log(`[ADMIN_LOGIN] Bcrypt result: ${ok} | Pass used: ${password} | Hash in DB: ${adminUser.password_hash}`)

    if (!ok) {
      return c.json({ error: 'Credenciais inválidas' }, 401)
    }

    const sessionToken = crypto.randomUUID()
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
    const { error: sessErr } = await supabase
      .schema('public')
      .from('admin_sessions')
      .insert({ admin_user_id: (adminUser as any).id, session_token: sessionToken, expires_at: expiresAt })

    if (sessErr) {
      console.log('[ADMIN_LOGIN] admin_sessions insert error:', sessErr)
      return c.json({ error: 'Erro interno do servidor' }, 500)
    }

    setCookie(c, 'admin_session', sessionToken, getCookieOptions(c, 24 * 60 * 60))
    await supabase
      .schema('public')
      .from('admin_audit_logs')
      .insert({ admin_user_id: (adminUser as any).id, action: 'LOGIN', entity_type: 'admin_session' })

    return c.json({
      success: true,
      token: sessionToken,
      admin: {
        id: (adminUser as any).id,
        username: (adminUser as any).username,
        email: (adminUser as any).email,
        full_name: (adminUser as any).full_name
      }
    })
  } catch (e) {
    console.error('[ADMIN_LOGIN] Critical Exception:', e)
    return c.json({ error: (e as any)?.message || 'Erro interno do servidor' }, 500)
  }
})

const AdminCreateSchema = z.object({ username: z.string().min(1), password: z.string().min(6), email: z.string().email().optional(), full_name: z.string().optional() })

app.post('/api/admin/create', async (c) => {
  try {
    const body = await c.req.json()
    const parsed = AdminCreateSchema.safeParse(body)
    if (!parsed.success) return c.json({ error: 'Dados inválidos' }, 400)
    const supabase = createSupabase()
    const hash = await bcrypt.hash(parsed.data.password, 12)
    const { error: upErr } = await supabase
      .from('admin_users')
      .upsert({ username: parsed.data.username, email: parsed.data.email || 'admin@cashmais.com', full_name: parsed.data.full_name || 'Administrador', password_hash: hash, is_active: true }, { onConflict: 'username' })
    if (upErr) return c.json({ error: 'Erro interno do servidor' }, 500)
    return c.json({ success: true })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/admin/me', async (c) => {
  try {
    const token = getAuthToken(c, 'admin_session')
    if (!token) return c.json({ error: 'Não autenticado' }, 401)
    const supabase = createSupabase()
    const { data: session } = await supabase
      .from('admin_sessions')
      .select('*, admin_users!inner(username,email,full_name,is_active)')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .single()
    if (!session) return c.json({ error: 'Sessão inválida' }, 401)
    return c.json({ admin: { id: (session as any).admin_user_id, username: (session as any).admin_users.username, email: (session as any).admin_users.email, full_name: (session as any).admin_users.full_name } })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/api/admin/me', async (c) => {
  try {
    const cookieToken = getAuthToken(c, 'admin_session')
    const authHeader = c.req.header('authorization') || ''
    const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
    const token = cookieToken || bearerToken
    if (!token) return c.json({ error: 'Não autenticado' }, 401)
    const supabase = createSupabase()
    const { data: session } = await supabase
      .from('admin_sessions')
      .select('*, admin_users!inner(username,email,full_name,is_active)')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .single()
    if (!session) return c.json({ error: 'Sessão inválida' }, 401)
    return c.json({ admin: { id: (session as any).admin_user_id, username: (session as any).admin_users.username, email: (session as any).admin_users.email, full_name: (session as any).admin_users.full_name } })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.post('/admin/logout', async (c) => {
  try {
    const token = getAuthToken(c, 'admin_session')
    const supabase = createSupabase()
    if (token) await supabase.from('admin_sessions').delete().eq('session_token', token)
    setCookie(c, 'admin_session', '', getCookieOptions(c, 0))
    return c.json({ success: true })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.post('/api/admin/logout', async (c) => {
  try {
    const token = getAuthToken(c, 'admin_session')
    const supabase = createSupabase()
    if (token) await supabase.from('admin_sessions').delete().eq('session_token', token)
    setCookie(c, 'admin_session', '', getCookieOptions(c, 0))
    return c.json({ success: true })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/admin/dashboard/stats', async (c) => {
  try {
    const supabase = createSupabase()
    const { count: totalAffiliates } = await supabase.from('affiliates').select('*', { count: 'exact', head: true }).eq('is_active', true)
    const { count: totalCompanies } = await supabase.from('companies').select('*', { count: 'exact', head: true }).eq('is_active', true)
    const { data: pendingWithdrawals } = await supabase.from('withdrawals').select('amount_requested').eq('status', 'pending')
    const pendingAmount = (pendingWithdrawals || []).reduce((s: number, w: any) => s + Number(w.amount_requested || 0), 0)
    const pendingCount = pendingWithdrawals?.length || 0
    const now = new Date(), year = now.getFullYear(), month = String(now.getMonth() + 1).padStart(2, '0')
    const { data: cbRows } = await supabase
      .from('company_purchases')
      .select('cashback_generated')
      .gte('purchase_date', `${year}-${month}-01`)
      .lt('purchase_date', new Date(year, now.getMonth() + 1, 1).toISOString().split('T')[0])
    const cashbackThisMonth = (cbRows || []).reduce((s: number, r: any) => s + Number(r.cashback_generated || 0), 0)

    const { data: approvedWithdrawals } = await supabase
      .from('withdrawals')
      .select('net_amount')
      .eq('status', 'approved')
      .gte('created_at', `${year}-${month}-01`)
      .lt('created_at', new Date(year, now.getMonth() + 1, 1).toISOString().split('T')[0])
    const approvedAmount = (approvedWithdrawals || []).reduce((s: number, w: any) => s + Number(w.net_amount || 0), 0)

    return c.json({
      stats: {
        totalAffiliates: totalAffiliates || 0,
        totalCompanies: totalCompanies || 0,
        pendingWithdrawals: { count: pendingCount, totalAmount: pendingAmount },
        cashbackThisMonth,
        affiliatesCommissionsMonth: approvedAmount
      }
    })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/api/admin/dashboard/stats', async (c) => {
  try {
    const supabase = createSupabase()
    const { count: totalAffiliates } = await supabase.from('affiliates').select('*', { count: 'exact', head: true }).eq('is_active', true)
    const { count: totalCompanies } = await supabase.from('companies').select('*', { count: 'exact', head: true }).eq('is_active', true)
    const { data: pendingWithdrawals } = await supabase.from('withdrawals').select('amount_requested').eq('status', 'pending')
    const pendingAmount = (pendingWithdrawals || []).reduce((s: number, w: any) => s + Number(w.amount_requested || 0), 0)
    const pendingCount = pendingWithdrawals?.length || 0
    const now = new Date(), year = now.getFullYear(), month = String(now.getMonth() + 1).padStart(2, '0')
    const startMonth = `${year}-${month}-01`
    const nextMonth = new Date(year, now.getMonth() + 1, 1).toISOString().split('T')[0]
    const { data: pRows } = await supabase
      .from('company_purchases')
      .select('id, company_id, purchase_value, cashback_generated, purchase_date, customer_coupon, companies!inner(nome_fantasia)')
      .gte('purchase_date', startMonth)
      .lt('purchase_date', nextMonth)
      .order('purchase_date', { ascending: false })
    const cashbackThisMonth = (pRows || []).reduce((s: number, r: any) => s + Number(r.cashback_generated || 0), 0)
    const recentPurchases = (pRows || []).slice(0, 10).map((r: any) => ({ id: r.id, company_name: r.companies?.nome_fantasia || '', customer_cpf: r.customer_coupon || '', purchase_value: Number(r.purchase_value || 0), cashback_generated: Number(r.cashback_generated || 0), purchase_date: r.purchase_date }))

    const { data: approvedWithdrawals } = await supabase
      .from('withdrawals')
      .select('net_amount')
      .eq('status', 'approved')
      .gte('created_at', startMonth)
      .lt('created_at', nextMonth)
    const approvedAmount = (approvedWithdrawals || []).reduce((s: number, w: any) => s + Number(w.net_amount || 0), 0)

    let affiliatesCommissionsMonth = approvedAmount
    let companyReceivableMonth = 0
    try {
      const { data: distRows } = await supabase
        .from('commission_distributions')
        .select('commission_amount, level, affiliate_id, created_at')
        .gte('created_at', startMonth)
        .lt('created_at', nextMonth)
      for (const r of distRows || []) {
        const amt = Number((r as any).commission_amount || 0)
        const lvl = Number((r as any).level || 0)
        const aid = String((r as any).affiliate_id || '')
        if (lvl === 999 || aid === '0') companyReceivableMonth += amt
        // else affiliatesCommissionsMonth += amt // We use approved withdrawals for 'Repasse' now
      }
    } catch { }

    const { count: verifiedCompanies } = await supabase.from('companies').select('*', { count: 'exact', head: true }).eq('is_verified', true)
    const { count: pendingReviews } = await supabase.from('company_reviews').select('*', { count: 'exact', head: true })

    return c.json({
      stats: {
        totalAffiliates: totalAffiliates || 0,
        totalCompanies: totalCompanies || 0,
        verifiedCompanies: verifiedCompanies || 0,
        pendingReviews: pendingReviews || 0,
        pendingWithdrawals: { count: pendingCount, totalAmount: pendingAmount },
        cashbackThisMonth,
        affiliatesCommissionsMonth,
        companyReceivableMonth
      },
      recentPurchases
    })
  } catch (e) {
  }
})

app.get('/admin/companies', async (c) => {
  try {
    const page = parseInt(c.req.query('page') || '1')
    const limit = parseInt(c.req.query('limit') || '20')
    const search = c.req.query('search') || ''
    const offset = (page - 1) * limit
    const supabase = createSupabase()
    let select = supabase
      .from('companies')
      .select('id,nome_fantasia,razao_social,cnpj,email,telefone,responsavel,is_active,created_at', { count: 'exact' })
      .order('created_at', { ascending: false })
    if (search) select = select.or(`nome_fantasia.ilike.%${search}%,razao_social.ilike.%${search}%,cnpj.ilike.%${search}%,email.ilike.%${search}%`)
    const { data: companies, count } = await select.range(offset, offset + limit - 1)
    const enhanced = [] as any[]
    for (const company of companies || []) {
      const { data: cashbackConfig } = await supabase.from('company_cashback_config').select('cashback_percentage').eq('company_id', (company as any).id).single()
      const { count: totalPurchases } = await supabase.from('company_purchases').select('id', { count: 'exact', head: true }).eq('company_id', (company as any).id)
      const { data: sumRow } = await supabase.from('company_purchases').select('sum(cashback_generated)').eq('company_id', (company as any).id).single()
      enhanced.push({ ...company, cashback_percentage: (cashbackConfig as any)?.cashback_percentage ?? 5.0, total_purchases: totalPurchases || 0, total_cashback_generated: (sumRow as any)?.sum ?? 0 })
    }
    return c.json({ companies: enhanced, pagination: { page, limit, total: count || 0, totalPages: Math.ceil((count || 0) / limit) } })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/api/admin/companies', async (c) => {
  try {
    const page = parseInt(c.req.query('page') || '1')
    const limit = parseInt(c.req.query('limit') || '20')
    const search = c.req.query('search') || ''
    const offset = (page - 1) * limit
    const supabase = createSupabase()
    let select = supabase
      .from('companies')
      .select('id,nome_fantasia,razao_social,cnpj,email,telefone,responsavel,is_active,is_verified,created_at', { count: 'exact' })
      .order('created_at', { ascending: false })
    if (search) select = select.or(`nome_fantasia.ilike.%${search}%,razao_social.ilike.%${search}%,cnpj.ilike.%${search}%,email.ilike.%${search}%`)
    const { data: companies, count } = await select.range(offset, offset + limit - 1)
    const enhanced = [] as any[]
    for (const company of companies || []) {
      const { data: cashbackConfig } = await supabase.from('company_cashback_config').select('cashback_percentage').eq('company_id', (company as any).id).single()
      const { count: totalPurchases } = await supabase.from('company_purchases').select('id', { count: 'exact', head: true }).eq('company_id', (company as any).id)
      const { data: sumRow } = await supabase.from('company_purchases').select('sum(cashback_generated)').eq('company_id', (company as any).id).single()
      enhanced.push({ ...company, cashback_percentage: (cashbackConfig as any)?.cashback_percentage ?? 5.0, total_purchases: totalPurchases || 0, total_cashback_generated: (sumRow as any)?.sum ?? 0 })
    }
    return c.json({ companies: enhanced, pagination: { page, limit, total: count || 0, totalPages: Math.ceil((count || 0) / limit) } })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/api/admin/companies/:id', async (c) => {
  try {
    const id = Number(c.req.param('id'))
    const supabase = createSupabase()
    const { data: company } = await supabase
      .from('companies')
      .select('id, nome_fantasia, razao_social, cnpj, email, telefone, responsavel, is_active, created_at, address_street, address_number, address_complement, address_district, address_city, address_state, address_zip')
      .eq('id', id)
      .single()
    if (!company) return c.json({ error: 'Empresa não encontrada' }, 404)
    const { data: cfg } = await supabase
      .from('company_cashback_config')
      .select('cashback_percentage')
      .eq('company_id', (company as any).id)
      .single()
    const { count: totalPurchases } = await supabase
      .from('company_purchases')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', (company as any).id)
    const { data: sumRow } = await supabase
      .from('company_purchases')
      .select('id, purchase_value, cashback_generated, purchase_date, customer_coupon')
      .eq('company_id', (company as any).id)
      .order('purchase_date', { ascending: false })

    const recentPurchases = (sumRow || []).slice(0, 10).map((r: any) => ({
      id: r.id,
      purchase_date: r.purchase_date,
      purchase_value: Number(r.purchase_value || 0),
      cashback_generated: Number(r.cashback_generated || 0),
      customer_coupon: r.customer_coupon || ''
    }))

    const { data: totalsRow } = await supabase
      .from('company_purchases')
      .select('sum(purchase_value), sum(cashback_generated)')
      .eq('company_id', (company as any).id)
      .single()

    return c.json({
      company: {
        id: (company as any).id,
        nome_fantasia: (company as any).nome_fantasia,
        razao_social: (company as any).razao_social,
        cnpj: (company as any).cnpj,
        email: (company as any).email,
        telefone: (company as any).telefone,
        responsavel: (company as any).responsavel,
        is_active: Boolean((company as any).is_active),
        created_at: (company as any).created_at,
      },
      metrics: {
        cashback_percentage: (cfg as any)?.cashback_percentage ?? 5.0,
        total_purchases: totalPurchases || 0,
        total_cashback_generated: (totalsRow as any)?.sum?.cashback_generated || 0,
      },
      recentPurchases,
    })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.patch('/api/admin/companies/:id/update', async (c) => {
  return await handleAdminCompanyUpdate(c)
})
app.patch('/admin/companies/:id/update', async (c) => {
  return await handleAdminCompanyUpdate(c)
})

async function handleAdminCompanyUpdate(c: any) {
  try {
    const id = Number(c.req.param('id'))
    const supabase = createSupabase()
    const { data: comp } = await supabase.from('companies').select('id').eq('id', id).single()
    if (!comp) return c.json({ error: 'Empresa não encontrada' }, 404)

    const body = await c.req.json()
    const updateData: any = {}

    const fields = [
      'nome_fantasia', 'razao_social', 'telefone', 'responsavel', 'site_instagram',
      'address_street', 'address_number', 'address_complement', 'address_district',
      'address_city', 'address_state', 'address_zip'
    ]

    fields.forEach(f => {
      if (body[f] !== undefined) updateData[f] = body[f]
    })

    if (updateData.telefone) updateData.telefone = String(updateData.telefone).replace(/\D/g, '')
    if (updateData.address_zip) updateData.address_zip = String(updateData.address_zip).replace(/\D/g, '')

    if (Object.keys(updateData).length === 0) return c.json({ error: 'Nenhum dado para atualizar' }, 400)

    const { error } = await supabase
      .from('companies')
      .update({ ...updateData, updated_at: new Date().toISOString() })
      .eq('id', id)

    if (error) return c.json({ error: 'Erro ao atualizar empresa', details: error.message }, 500)
    return c.json({ success: true })
  } catch (e) { return c.json({ error: 'Erro interno do servidor' }, 500) }
}

app.patch('/api/admin/companies/:id/toggle-status', async (c) => {
  return await handleAdminCompanyToggleStatus(c)
})
app.patch('/admin/companies/:id/toggle-status', async (c) => {
  return await handleAdminCompanyToggleStatus(c)
})

async function handleAdminCompanyToggleStatus(c: any) {
  try {
    const id = Number(c.req.param('id'))
    const supabase = createSupabase()
    const { data: comp } = await supabase
      .from('companies')
      .select('id, is_active')
      .eq('id', id)
      .single()
    if (!comp) return c.json({ error: 'Empresa não encontrada' }, 404)
    const newStatus = !(comp as any).is_active
    const { error } = await supabase
      .from('companies')
      .update({ is_active: newStatus, updated_at: new Date().toISOString() })
      .eq('id', id)
    if (error) return c.json({ error: 'Erro interno do servidor' }, 500)
    if (!newStatus) {
      const { data: cashiers } = await supabase
        .from('company_cashiers')
        .select('id')
        .eq('company_id', id)
      const cashierIds = (cashiers || []).map((cx: any) => cx.id)
      if (cashierIds.length > 0) await supabase.from('cashier_sessions').delete().in('cashier_id', cashierIds)
      await supabase.from('company_cashiers').update({ is_active: false }).eq('company_id', id)
    }
    return c.json({ success: true, newStatus })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
}

app.patch('/api/admin/companies/:id/toggle-verify', async (c) => {
  try {
    const id = Number(c.req.param('id'))
    const supabase = createSupabase()
    const { data: comp } = await supabase.from('companies').select('id, is_verified').eq('id', id).single()
    if (!comp) return c.json({ error: 'Empresa não encontrada' }, 404)
    const newStatus = !(comp as any).is_verified
    const { error } = await supabase.from('companies').update({ is_verified: newStatus, updated_at: new Date().toISOString() }).eq('id', id)
    if (error) return c.json({ error: error.message }, 500)
    return c.json({ success: true, newStatus })
  } catch (e) { return c.json({ error: 'Erro interno' }, 500) }
})

app.get('/api/admin/reviews', async (c) => {
  try {
    const supabase = createSupabase()
    const { data, error } = await supabase
      .from('company_reviews')
      .select('*, companies(nome_fantasia), user_profiles(mocha_user_id)')
      .order('created_at', { ascending: false })
    
    if (error) return c.json({ error: error.message }, 500)
    return c.json({ reviews: data })
  } catch (e) { return c.json({ error: 'Erro interno' }, 500) }
})

app.delete('/api/admin/reviews/:id', async (c) => {
  try {
    const id = c.req.param('id')
    const supabase = createSupabase()
    const { error } = await supabase.from('company_reviews').delete().eq('id', id)
    if (error) return c.json({ error: error.message }, 500)
    return c.json({ success: true })
  } catch (e) { return c.json({ error: 'Erro interno' }, 500) }
})

app.get('/admin/withdrawals', async (c) => {
  return await handleAdminWithdrawals(c)
})

app.get('/api/admin/withdrawals', async (c) => {
  return await handleAdminWithdrawals(c)
})

async function handleAdminWithdrawals(c: any) {
  try {
    const rawStatus = c.req.query('status') || '';
    const status = (rawStatus.trim() || 'pending').toLowerCase();
    const page = parseInt(c.req.query('page') || '1')
    const limit = parseInt(c.req.query('limit') || '20')
    const offset = (page - 1) * limit

    console.log(`[ADMIN_WITHDRAWALS_DEBUG] Status recebido: "${rawStatus}", Status processado: "${status}", Page: ${page}`);

    const supabase = createSupabase()

    // Change: User left join (remove !inner) so records appear even if profile is missing
    const { data: rows, count, error: countErr } = await supabase
      .from('withdrawals')
      .select('id, amount_requested, fee_amount, net_amount, status, pix_key, created_at, user_profiles(mocha_user_id)', { count: 'exact' })
      .eq('status', status)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1)

    if (countErr) {
      console.error('[ADMIN_WITHDRAWALS] Fetch error:', countErr)
      return c.json({ error: 'Erro ao buscar saques' }, 500)
    }

    // Optimization: Collect all affiliate IDs first
    const items = [] as any[];
    const rowsWithProfile = (rows || []).map(w => {
      const mochaUserId = (w as any).user_profiles?.mocha_user_id;
      let affId: number | null = null;
      if (mochaUserId && mochaUserId.startsWith('affiliate_')) {
        affId = Number(mochaUserId.split('_')[1]);
      }
      return { ...w, affId };
    });

    const activeAffIds = rowsWithProfile
      .map(r => r.affId)
      .filter((id): id is number => id !== null && !isNaN(id));

    // Batch fetch affiliate data
    const affiliateMap = new Map<number, any>();
    if (activeAffIds.length > 0) {
      const { data: affiliates } = await supabase
        .from('affiliates')
        .select('id, full_name, cpf, email')
        .in('id', activeAffIds);

      (affiliates || []).forEach(a => affiliateMap.set(a.id, a));
    }

    for (const w of rowsWithProfile) {
      const aff = w.affId ? affiliateMap.get(w.affId) : null;
      const affiliateInfo = aff || { full_name: 'N/A', cpf: 'N/A', email: 'N/A' };

      items.push({
        id: (w as any).id,
        amount_requested: Number((w as any).amount_requested || 0),
        fee_amount: Number((w as any).fee_amount || 0),
        net_amount: Number((w as any).net_amount || 0),
        status: (w as any).status,
        pix_key: (w as any).pix_key || '',
        created_at: (w as any).created_at,
        full_name: affiliateInfo.full_name,
        cpf: affiliateInfo.cpf,
        email: affiliateInfo.email
      });
    }

    return c.json({
      withdrawals: items,
      pagination: {
        page,
        limit,
        total: count || 0,
        totalPages: Math.ceil((count || 0) / limit)
      }
    })
  } catch (e) {
    console.error('[ADMIN_WITHDRAWALS] Unexpected error:', e)
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
}

const UpdateWithdrawalSchema = z.object({ status: z.enum(['approved', 'rejected']), notes: z.string().optional() })

app.patch('/admin/withdrawals/:id', async (c) => {
  return await handleUpdateWithdrawal(c)
})

app.patch('/api/admin/withdrawals/:id', async (c) => {
  return await handleUpdateWithdrawal(c)
})

async function handleUpdateWithdrawal(c: any) {
  try {
    const id = Number(c.req.param('id'))
    const body = await c.req.json()
    const parsed = UpdateWithdrawalSchema.safeParse(body)
    if (!parsed.success) return c.json({ error: 'Dados inválidos', details: parsed.error.errors }, 400)
    const supabase = createSupabase()
    const { data: withdrawal } = await supabase.from('withdrawals').select('*').eq('id', id).single()
    if (!withdrawal) return c.json({ error: 'Saque não encontrado' }, 404)
    if ((withdrawal as any).status !== 'pending') return c.json({ error: 'Saque já foi processado' }, 400)
    const { error: updErr } = await supabase.from('withdrawals').update({ status: parsed.data.status, processed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', id)
    if (updErr) return c.json({ error: 'Erro interno do servidor' }, 500)
    return c.json({ success: true, message: `Saque ${parsed.data.status === 'approved' ? 'aprovado' : 'rejeitado'} com sucesso` })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
}

app.get('/admin/reports/companies', async (c) => {
  try {
    const supabase = createSupabase()
    const { data } = await supabase.from('companies').select('id,nome_fantasia').order('nome_fantasia', { ascending: true })
    return c.json({ companies: data || [] })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/api/admin/reports/companies', async (c) => {
  try {
    const supabase = createSupabase()
    const { data } = await supabase.from('companies').select('id,nome_fantasia').order('nome_fantasia', { ascending: true })
    return c.json({ companies: data || [] })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/api/health', async (c) => {
  return c.json({ status: 'ok', time: new Date().toISOString() })
})
app.get('/api/debug-vars', async (c) => {
  const envGet = (n: string) => (typeof Deno !== 'undefined' && (Deno as any).env && (Deno as any).env.get ? (Deno as any).env.get(n) : undefined)
  const toState = (v: string | undefined) => (v ? 'defined' : 'undefined')
  return c.json({
    SUPABASE_URL: toState(envGet('SUPABASE_URL')),
    VITE_SUPABASE_URL: toState(envGet('VITE_SUPABASE_URL')),
    DATABASE_URL: toState(envGet('DATABASE_URL')),
    NEXT_PUBLIC_SUPABASE_URL: toState(envGet('NEXT_PUBLIC_SUPABASE_URL')),
    time: new Date().toISOString(),
  })
})
app.post('/api/admin/invoices/generate', async (c) => {
  // 1. Verifica Permissão (Admin)
  const token = getAuthToken(c, 'admin_session')
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const body = await c.req.json()
    const { company_id, amount, due_date } = body as any
    if (!company_id || !amount) return c.json({ error: 'Dados incompletos' }, 400)
    const supabase = createSupabase()
    // 2. Busca dados da Empresa e Endereço
    const searchId = Number(company_id)
    console.log(`>>> Buscando Empresa ID: ${searchId} (Original: ${company_id})`)
    const { data: company, error: searchError } = await supabase
      .from('companies')
      .select('*')
      .eq('id', searchId)
      .maybeSingle()
    if (!company) {
      console.error('>>> Erro na busca:', searchError)
      return c.json({ error: 'Empresa não encontrada no banco', debug_id: searchId, db_error: searchError }, 404)
    }
    // 3. Validação Rigorosa de Endereço (PagBank exige)
    if (!(company as any).address_street || !(company as any).address_city || !(company as any).address_state || !(company as any).address_zip) {
      return c.json({
        error: 'Endereço incompleto. Atualize o cadastro da empresa.',
        missing_fields: {
          rua: !(company as any).address_street,
          cidade: !(company as any).address_city,
          estado: !(company as any).address_state,
          cep: !(company as any).address_zip,
        },
      }, 400)
    }
    // 4. Monta Payload do PagBank
    const pagbankToken = Deno.env.get('PAGBANK_TOKEN')
    if (!pagbankToken) return c.json({ error: 'Erro de configuração: Token PagBank ausente' }, 500)

    // Formata telefone (PagBank exige area=2 e number=8|9)
    let rawPhone = String((company as any).telefone || '').replace(/\D/g, '')
    if (rawPhone.length >= 12 && rawPhone.startsWith('55')) {
      rawPhone = rawPhone.substring(2)
    }
    const area = rawPhone.substring(0, 2)
    const number = rawPhone.substring(2).substring(0, 9)

    // Formata CPF/CNPJ (PagBank exige estrictamente 11 ou 14 dígitos)
    const taxId = String((company as any).cnpj || '').replace(/\D/g, '').substring(0, 14)
    const customerName = String((company as any).nome_fantasia || (company as any).razao_social || 'Empresa').substring(0, 100).trim()
    const postalCode = String((company as any).address_zip || '').replace(/\D/g, '').substring(0, 8)
    const payload = {
      reference_id: `inv_${company_id}_${Date.now()}`,
      customer: {
        name: customerName,
        email: (company as any).email,
        tax_id: taxId,
        phones: [
          {
            country: '55',
            area,
            number,
            type: 'MOBILE',
          },
        ],
      },
      items: [
        {
          reference_id: 'comissao_cashback',
          name: 'Comissoes Cashmais',
          quantity: 1,
          unit_amount: Math.round(Number(amount) * 100),
        },
      ],
      shipping: {
        address: {
          street: String((company as any).address_street || '').substring(0, 100),
          number: String((company as any).address_number || 'S/N').substring(0, 20),
          complement: String((company as any).address_complement || 'Comercial').substring(0, 40),
          locality: String((company as any).address_district || 'Centro').substring(0, 60),
          city: String((company as any).address_city || '').substring(0, 60),
          region_code: String((company as any).address_state || '').substring(0, 2),
          country: 'BRA',
          postal_code: postalCode,
        },
      },
      charges: [
        {
          reference_id: `chg_${company_id}_${Date.now()}`,
          description: 'Pagamento de Comissoes',
          amount: { value: Math.round(Number(amount) * 100), currency: 'BRL' },
          payment_method: {
            type: 'BOLETO',
            boleto: {
              due_date: (due_date as any) || new Date(Date.now() + 3 * 86400000).toISOString().split('T')[0],
              instruction_lines: {
                line_1: 'Pagamento referente a comissões de cashback',
                line_2: 'Não receber após o vencimento',
              },
              holder: {
                name: customerName,
                tax_id: taxId,
                email: (company as any).email,
                address: {
                  street: String((company as any).address_street || '').substring(0, 100),
                  number: String((company as any).address_number || 'S/N').substring(0, 20),
                  locality: String((company as any).address_district || 'Centro').substring(0, 60),
                  city: String((company as any).address_city || '').substring(0, 60),
                  region: String((company as any).address_state || '').substring(0, 2),
                  country: 'BRA',
                  postal_code: postalCode,
                },
              },
            },
          },
        },
      ],
    }
    // --- FORÇANDO PRODUÇÃO ---
    const url = 'https://api.pagseguro.com/orders'
    console.log('>>> PAYLOAD PAGBANK:', JSON.stringify(payload, null, 2))
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${pagbankToken}`,
        'Content-Type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify(payload),
    })
    const text = await response.text()
    let result: any
    try {
      result = JSON.parse(text)
    } catch {
      result = { raw_response: text }
    }

    if (!response.ok) {
      console.error('>>> ERRO PAGBANK:', JSON.stringify(result, null, 2))
      return c.json({ error: 'Erro ao gerar boleto no PagBank', details: result }, 400)
    }
    // 6. Sucesso: Extrai o link
    const charge = (result as any)?.charges ? (result as any).charges[0] : null
    const boletoLink = charge?.links?.find((l: any) => (l as any).rel === 'PAY')?.href
    const boletoId = (result as any)?.id
    // Salva no banco
    await supabase.from('company_invoices').insert({
      company_id,
      amount,
      status: 'pending',
      pagbank_id: boletoId,
      boleto_link: boletoLink,
      due_date,
      created_at: new Date().toISOString(),
    })
    return c.json({ success: true, boleto_link: boletoLink })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})
app.get('/admin/reports/purchases', async (c) => {
  try {
    const companyId = c.req.query('companyId')
    const range = c.req.query('range') || '7'
    const start = c.req.query('start')
    const end = c.req.query('end')
    const page = parseInt(c.req.query('page') || '1')
    const limit = parseInt(c.req.query('limit') || '20')
    const offset = (page - 1) * limit
    const dateISO = (d: Date) => d.toISOString().split('T')[0]
    const today = new Date()
    let fromDate: string | null = null
    let toDate: string | null = null
    if (range === 'today') { fromDate = dateISO(today); toDate = dateISO(today) }
    else if (range === 'yesterday') { const y = new Date(today); y.setDate(y.getDate() - 1); fromDate = dateISO(y); toDate = dateISO(y) }
    else if (range === '7' || range === '15' || range === '30') { const days = parseInt(range); const s = new Date(today); s.setDate(s.getDate() - days + 1); fromDate = dateISO(s); toDate = dateISO(today) }
    else if (range === 'custom' && start && end) { fromDate = start; toDate = end }
    const supabase = createSupabase()
    let query = supabase
      .from('company_purchases')
      .select('id, company_id, purchase_value, cashback_generated, purchase_date, customer_coupon, companies!inner(nome_fantasia)', { count: 'exact' })
      .order('purchase_date', { ascending: false })
    if (companyId) query = query.eq('company_id', Number(companyId))
    if (fromDate) query = query.gte('purchase_date', fromDate)
    if (toDate) query = query.lte('purchase_date', toDate)
    const { data: rows, count } = await query.range(offset, offset + limit - 1)
    let sumQuery = supabase.from('company_purchases').select('sum(purchase_value), sum(cashback_generated)').order('purchase_date', { ascending: false })
    if (companyId) sumQuery = sumQuery.eq('company_id', Number(companyId))
    if (fromDate) sumQuery = sumQuery.gte('purchase_date', fromDate)
    if (toDate) sumQuery = sumQuery.lte('purchase_date', toDate)
    const { data: sumRow } = await sumQuery.single()
    return c.json({ purchases: rows || [], totals: { total_purchase_value: (sumRow as any)?.sum?.purchase_value || 0, total_cashback_generated: (sumRow as any)?.sum?.cashback_generated || 0 }, pagination: { page, limit, total: count || 0, totalPages: Math.ceil((count || 0) / limit) } })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/api/admin/reports/purchases', async (c) => {
  try {
    const companyId = c.req.query('companyId')
    const range = c.req.query('range') || '7'
    const start = c.req.query('start')
    const end = c.req.query('end')
    const page = parseInt(c.req.query('page') || '1')
    const limit = parseInt(c.req.query('limit') || '20')
    const offset = (page - 1) * limit
    const dateISO = (d: Date) => d.toISOString().split('T')[0]
    const today = new Date()
    let fromDate: string | null = null
    let toDate: string | null = null
    if (range === 'today') { fromDate = dateISO(today); toDate = dateISO(today) }
    else if (range === 'yesterday') { const y = new Date(today); y.setDate(y.getDate() - 1); fromDate = dateISO(y); toDate = dateISO(y) }
    else if (range === '7' || range === '15' || range === '30') { const days = parseInt(range); const s = new Date(today); s.setDate(s.getDate() - days + 1); fromDate = dateISO(s); toDate = dateISO(today) }
    else if (range === 'custom' && start && end) { fromDate = start; toDate = end }
    const supabase = createSupabase()
    let query = supabase
      .from('company_purchases')
      .select('id, company_id, purchase_value, cashback_generated, purchase_date, customer_coupon, companies!inner(nome_fantasia)', { count: 'exact' })
      .order('purchase_date', { ascending: false })
    if (companyId) query = query.eq('company_id', Number(companyId))
    if (fromDate) query = query.gte('purchase_date', fromDate)
    if (toDate) query = query.lte('purchase_date', toDate)
    const { data: rows, count } = await query.range(offset, offset + limit - 1)
    let totalStatsQuery = supabase.from('company_purchases').select('purchase_value, cashback_generated')
    if (companyId) totalStatsQuery = totalStatsQuery.eq('company_id', Number(companyId))
    if (fromDate) totalStatsQuery = totalStatsQuery.gte('purchase_date', fromDate)
    if (toDate) totalStatsQuery = totalStatsQuery.lte('purchase_date', toDate)
    const { data: allMatching } = await totalStatsQuery
    const tPv = (allMatching || []).reduce((s: number, r: any) => s + Number(r.purchase_value || 0), 0)
    const tCg = (allMatching || []).reduce((s: number, r: any) => s + Number(r.cashback_generated || 0), 0)
    return c.json({ purchases: rows || [], totals: { total_purchase_value: tPv, total_cashback_generated: tCg, cashmais_revenue: tCg * 0.30, affiliate_cashback: tCg * 0.70 }, pagination: { page, limit, total: count || 0, totalPages: Math.ceil((count || 0) / limit) } })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/api/admin/debug/cashier/diagnose', async (c) => {
  try {
    const token = getAuthToken(c, 'admin_session')
    if (!token) return c.json({ error: 'Não autorizado' }, 401)
    const supabase = createSupabase()
    const { data: adminSess } = await supabase
      .from('admin_sessions')
      .select('id')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .single()
    if (!adminSess) return c.json({ error: 'Sessão inválida' }, 401)
    const cpfParam = String(c.req.query('cpf') || '').replace(/\D/g, '')
    if (!cpfParam) return c.json({ error: 'CPF inválido' }, 400)
    const { data: aff } = await supabase
      .from('affiliates')
      .select('id, full_name, cpf, is_active, created_at')
      .eq('cpf', cpfParam)
      .maybeSingle()
    const { data: profile } = await supabase
      .from('user_profiles')
      .select('id, cpf, mocha_user_id, is_active')
      .eq('cpf', cpfParam)
      .maybeSingle()
    const { data: coupon } = await supabase
      .from('customer_coupons')
      .select('id, coupon_code, user_id, affiliate_id, is_active, total_usage_count, last_used_at')
      .eq('coupon_code', cpfParam)
      .maybeSingle()
    const issues: string[] = []
    if (!aff && !profile) issues.push('NO_CUSTOMER_FOUND')
    if (aff && !(aff as any).is_active) issues.push('AFFILIATE_INACTIVE')
    if (!profile) issues.push('PROFILE_MISSING')
    if (!coupon) issues.push('COUPON_MISSING')
    if (coupon && !(coupon as any).is_active) issues.push('COUPON_INACTIVE')
    if (coupon && !(coupon as any).user_id) issues.push('COUPON_USER_ID_MISSING')
    return c.json({
      cpf: cpfParam,
      affiliate: aff || null,
      profile: profile || null,
      coupon: coupon || null,
      issues
    })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/api/admin/commission-settings', async (c) => {
  try {
    const supabase = createSupabase()
    const { data } = await supabase.from('global_commission_settings').select('level_settings').limit(1)
    let settings: Array<{ level: number; percentage: number }> = []
    if (data && data.length > 0) {
      const raw = (data[0] as any)?.level_settings
      if (Array.isArray(raw) && raw.length > 0) settings = raw
    }
    if (settings.length === 0) {
      settings = Array.from({ length: 10 }).map((_, i) => ({ level: i + 1, percentage: 10.0 }))
    }
    return c.json({ settings })
  } catch (e) {
    const settings = Array.from({ length: 10 }).map((_, i) => ({ level: i + 1, percentage: 10.0 }))
    return c.json({ settings })
  }
})

app.put('/api/admin/commission-settings', async (c) => {
  try {
    const body = await c.req.json()
    const settings = (body as any)?.settings as Array<{ level: number; percentage: number }>
    if (!Array.isArray(settings) || settings.length !== 10) return c.json({ error: 'Configurações inválidas' }, 400)
    const total = settings.reduce((s, it) => s + Number(it.percentage || 0), 0)
    if (Math.abs(total - 100.0) > 0.01) return c.json({ error: 'Total deve ser 100%' }, 400)
    const supabase = createSupabase()
    const { data: existing } = await supabase.from('global_commission_settings').select('id').limit(1)
    if (existing && existing.length > 0) {
      const id = (existing[0] as any).id
      const { error } = await supabase.from('global_commission_settings').update({ level_settings: settings, updated_at: new Date().toISOString() }).eq('id', id)
      if (error) return c.json({ error: 'Erro interno do servidor' }, 500)
    } else {
      const { error } = await supabase.from('global_commission_settings').insert({ level_settings: settings, updated_at: new Date().toISOString() })
      if (error) return c.json({ error: 'Erro interno do servidor' }, 500)
    }
    return c.json({ success: true })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/api/admin/affiliates/stats', async (c) => {
  try {
    const supabase = createSupabase()
    const { count: active } = await supabase.from('affiliates').select('*', { count: 'exact', head: true }).eq('is_active', true)
    const { count: inactive } = await supabase.from('affiliates').select('*', { count: 'exact', head: true }).eq('is_active', false)
    const { data: cbRows } = await supabase.from('company_purchases').select('cashback_generated')
    const totalCashbackGenerated = (cbRows || []).reduce((s: number, r: any) => s + Number(r.cashback_generated || 0), 0)
    const { data: pending } = await supabase.from('withdrawals').select('amount_requested').eq('status', 'pending')
    const totalCommissionsPending = (pending || []).reduce((s: number, r: any) => s + Number(r.amount_requested || 0), 0)
    const now = new Date(), start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString()
    const { count: newAff } = await supabase.from('affiliates').select('*', { count: 'exact', head: true }).gte('created_at', start).lt('created_at', next)
    return c.json({ totalActive: active || 0, totalInactive: inactive || 0, totalCashbackGenerated, totalCommissionsPending, newAffiliatesThisMonth: newAff || 0 })
  } catch (e) {
    return c.json({ totalActive: 0, totalInactive: 0, totalCashbackGenerated: 0, totalCommissionsPending: 0, newAffiliatesThisMonth: 0 })
  }
})

app.get('/api/admin/affiliates', async (c) => {
  try {
    const page = parseInt(c.req.query('page') || '1')
    const limit = parseInt(c.req.query('limit') || '20')
    const search = c.req.query('search') || ''
    const offset = (page - 1) * limit
    const supabase = createSupabase()
    let q = supabase
      .from('affiliates')
      .select('id, full_name, email, cpf, phone, is_active, is_verified, referral_code, sponsor_id, created_at, last_access_at', { count: 'exact' })
      .order('created_at', { ascending: false })
    if (search) {
      const s = `*${search}*`;
      q = q.or(`full_name.ilike.${s},email.ilike.${s},cpf.ilike.${s}`);
    }
    const { data: rows, count } = await q.range(offset, offset + limit - 1)
    const items = [] as any[]
    for (const a of rows || []) {
      const { count: directs } = await supabase.from('affiliates').select('id', { count: 'exact', head: true }).eq('sponsor_id', (a as any).id)

      // Correção: Buscar linhas individuais e somar no código em vez de usar .select('sum(...)')
      const { data: purchaseRows } = await supabase
        .from('company_purchases')
        .select('cashback_generated')
        .eq('customer_coupon', (a as any).cpf)

      const totalCashback = (purchaseRows || []).reduce((sum: number, row: any) => sum + (Number(row.cashback_generated) || 0), 0)

      let pending = 0
      const { data: profile } = await supabase.from('user_profiles').select('id').eq('mocha_user_id', `affiliate_${(a as any).id}`).single()
      if (profile) {
        const { data: pendRows } = await supabase.from('withdrawals').select('amount_requested').eq('user_id', (profile as any).id).eq('status', 'pending')
        pending = (pendRows || []).reduce((s: number, r: any) => s + Number(r.amount_requested || 0), 0)
      }
      items.push({
        id: (a as any).id,
        full_name: (a as any).full_name,
        email: (a as any).email,
        cpf: (a as any).cpf,
        whatsapp: (a as any).phone || null,
        is_active: Boolean((a as any).is_active),
        is_verified: Boolean((a as any).is_verified),
        referral_code: (a as any).referral_code || '',
        sponsor_id: (a as any).sponsor_id || null,
        direct_referrals: directs || 0,
        total_cashback: totalCashback,
        pending_commissions: pending,
        created_at: (a as any).created_at,
        last_access_at: (a as any).last_access_at || null,
      })
    }
    return c.json({ affiliates: items, pagination: { page, limit, total: count || 0, totalPages: Math.ceil((count || 0) / limit) } })
  } catch (e) {
    console.error('[ADMIN_AFFILIATES] Erro ao listar afiliados:', e)
    return c.json({ affiliates: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } })
  }
})

app.patch('/api/admin/affiliates/:id', async (c) => {
  try {
    const id = c.req.param('id')
    const body = await c.req.json()
    const supabase = createSupabase()
    const update: any = {}
    if ((body as any).full_name) update.full_name = (body as any).full_name
    if ((body as any).email) update.email = (body as any).email
    if ((body as any).whatsapp) update.phone = String((body as any).whatsapp).replace(/\D/g, '')
    const numId = parseInt(id)
    if (isNaN(numId)) return c.json({ error: 'ID inválido' }, 400)

    const { data: exists } = await supabase.from('affiliates').select('id').eq('id', numId).single()
    if (!exists) return c.json({ error: 'Afiliado não encontrado' }, 404)

    // Removendo updated_at por segurança (caso a coluna não exista) e focando nos dados enviados
    const { error } = await supabase.from('affiliates').update(update).eq('id', numId)
    if (error) {
      console.error('[ADMIN_AFFILIATES_UPDATE] Error:', error)
      return c.json({ error: 'Erro ao atualizar no banco de dados' }, 500)
    }
    return c.json({ success: true })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.patch('/api/admin/affiliates/:id/toggle-status', async (c) => {
  try {
    const id = c.req.param('id')
    const supabase = createSupabase()
    const { data: a } = await supabase.from('affiliates').select('id,is_active').eq('id', id).single()
    if (!a) return c.json({ error: 'Afiliado não encontrado' }, 404)
    const newStatus = !(a as any).is_active
    const { error } = await supabase.from('affiliates').update({ is_active: newStatus, updated_at: new Date().toISOString() }).eq('id', id)
    if (error) return c.json({ error: 'Erro interno do servidor' }, 500)
    if (!newStatus) await supabase.from('affiliate_sessions').delete().eq('affiliate_id', id)
    return c.json({ success: true, newStatus })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.delete('/api/admin/affiliates/:id', async (c) => {
  try {
    const id = c.req.param('id')
    const supabase = createSupabase()
    const { data: a } = await supabase.from('affiliates').select('id,cpf').eq('id', id).single()
    if (!a) return c.json({ error: 'Afiliado não encontrado' }, 404)
    const { count } = await supabase.from('company_purchases').select('*', { count: 'exact', head: true }).eq('customer_coupon', (a as any).cpf)
    if (count && count > 0) return c.json({ error: 'Não é possível excluir afiliado com compras registradas' }, 400)
    await supabase.from('affiliate_sessions').delete().eq('affiliate_id', id)
    const { error } = await supabase.from('affiliates').delete().eq('id', id)
    if (error) return c.json({ error: 'Erro interno do servidor' }, 500)
    return c.json({ success: true })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/api/admin/dashboard/charts', async (c) => {
  try {
    const supabase = createSupabase()
    const now = new Date()
    const monthlyStats: any[] = []
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
      const start = new Date(d.getFullYear(), d.getMonth(), 1).toISOString().split('T')[0]
      const end = new Date(d.getFullYear(), d.getMonth() + 1, 1).toISOString().split('T')[0]
      const { data: pRows } = await supabase.from('company_purchases').select('cashback_generated,purchase_value').gte('purchase_date', start).lt('purchase_date', end)
      const { count: companies } = await supabase.from('companies').select('*', { count: 'exact', head: true }).gte('created_at', start).lt('created_at', end)
      const { count: affiliates } = await supabase.from('affiliates').select('*', { count: 'exact', head: true }).gte('created_at', start).lt('created_at', end)
      const purchases = (pRows || []).length
      const cashback = (pRows || []).reduce((s: number, r: any) => s + Number(r.cashback_generated || 0), 0)
      monthlyStats.push({ month: d.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }), purchases, cashback, companies: companies || 0, affiliates: affiliates || 0 })
    }
    const { count: affActive } = await supabase.from('affiliates').select('*', { count: 'exact', head: true }).eq('is_active', true)
    const { count: affInactive } = await supabase.from('affiliates').select('*', { count: 'exact', head: true }).eq('is_active', false)
    const { count: compActive } = await supabase.from('companies').select('*', { count: 'exact', head: true }).eq('is_active', true)
    const { count: compInactive } = await supabase.from('companies').select('*', { count: 'exact', head: true }).eq('is_active', false)
    const statusDistribution = [
      { name: 'Afiliados Ativos', value: affActive || 0, color: '#10b981' },
      { name: 'Afiliados Inativos', value: affInactive || 0, color: '#ef4444' },
      { name: 'Empresas Ativas', value: compActive || 0, color: '#3b82f6' },
      { name: 'Empresas Inativas', value: compInactive || 0, color: '#f59e0b' }
    ]
    const weeklyGrowth: any[] = []
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now)
      d.setDate(now.getDate() - i)
      const start = d.toISOString().split('T')[0]
      const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).toISOString().split('T')[0]
      const { count: newAffiliates } = await supabase.from('affiliates').select('*', { count: 'exact', head: true }).gte('created_at', start).lt('created_at', end)
      const { count: newCompanies } = await supabase.from('companies').select('*', { count: 'exact', head: true }).gte('created_at', start).lt('created_at', end)
      const { data: pRows } = await supabase.from('company_purchases').select('id').gte('purchase_date', start).lt('purchase_date', end)
      weeklyGrowth.push({ day: d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }), newAffiliates: newAffiliates || 0, newCompanies: newCompanies || 0, totalPurchases: (pRows || []).length })
    }
    return c.json({ monthlyStats, statusDistribution, weeklyGrowth })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

// moved to end of file
const AffiliateLoginSchema = z.object({
  cpf: z.string().min(11),
  password: z.string().min(1)
})

function validateCPF(cpf: string): boolean {
  const clean = cpf.replace(/\D/g, '')
  if (clean.length !== 11) return false
  if (/^(\d)\1{10}$/.test(clean)) return false
  let sum = 0
  for (let i = 0; i < 9; i++) sum += parseInt(clean.charAt(i)) * (10 - i)
  let rem = (sum * 10) % 11
  if (rem === 10 || rem === 11) rem = 0
  if (rem !== parseInt(clean.charAt(9))) return false
  sum = 0
  for (let i = 0; i < 10; i++) sum += parseInt(clean.charAt(i)) * (11 - i)
  rem = (sum * 10) % 11
  if (rem === 10 || rem === 11) rem = 0
  if (rem !== parseInt(clean.charAt(10))) return false
  return true
}

function getSessionExpiration(days = 30): Date {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d
}

const LEG_TO_SLOT: Record<'left' | 'center' | 'right', number> = { left: 0, center: 1, right: 2 }

function normalizeLegPreference(input: any): 'automatic' | 'left' | 'center' | 'right' {
  if (input === null || input === undefined) return 'automatic'
  const raw = String(input).toLowerCase().trim()
  if (raw === 'auto' || raw === 'automatic') return 'automatic'
  if (raw === 'left' || raw === 'esquerda' || raw === '0') return 'left'
  if (raw === 'center' || raw === 'centro' || raw === '1') return 'center'
  if (raw === 'right' || raw === 'direita' || raw === '2') return 'right'
  return 'automatic'
}

async function getSponsorPreference(supabase: any, sponsorId: any, debugLog?: string[]): Promise<'automatic' | 'left' | 'center' | 'right'> {
  const sponsorIdStr = String(sponsorId || '');
  const mochaUserId = sponsorIdStr.includes('-') ? `affiliate_${sponsorIdStr}` : `affiliate_${sponsorIdStr}`;

  console.log(`[PREF_DEBUG] Buscando preferência para: ${sponsorIdStr} (mocha_id: ${mochaUserId})`);

  const { data: profile, error: profileError } = await supabase
    .from('user_profiles')
    .select('id, mocha_user_id, cpf')
    .eq('mocha_user_id', mochaUserId)
    .maybeSingle();

  if (profileError) {
    console.error(`[PREF_DEBUG] Erro ao buscar perfil para ${mochaUserId}:`, profileError);
    if (debugLog) debugLog.push(`PREF_ERR profile sponsor=${sponsorIdStr} err=${profileError.message}`);
    return 'automatic';
  }

  if (!profile) {
    console.error(`[PREF_DEBUG] PERFIL NÃO ENCONTRADO para ${mochaUserId}. O sistema usará AUTOMATIC. Verifique se o ID no banco user_profiles bate com 'affiliate_${sponsorId}'`)
    if (debugLog) debugLog.push(`PREF_NO_PROFILE sponsor=${sponsorId}`)
    return 'automatic'
  }

  console.log(`[PREF_DEBUG] Perfil encontrado: ID ${profile.id}. Buscando settings...`)

  const { data: settings, error: settingsError } = await supabase
    .from('user_settings')
    .select('leg_preference, user_id')
    .eq('user_id', (profile as any).id)
    .maybeSingle()

  if (settingsError) {
    console.error(`[PREF_DEBUG] Erro ao buscar settings:`, settingsError)
    if (debugLog) debugLog.push(`PREF_ERR settings sponsor=${sponsorId}`)
  }

  const rawPref = (settings as any)?.leg_preference
  console.log(`[PREF_DEBUG] Configuração crua no DB para Profile ${(profile as any).id}: "${rawPref}"`)

  const normalized = normalizeLegPreference(rawPref)
  console.log(`[PREF_DEBUG] Preferência final resolvida: "${normalized}"`)
  if (debugLog) debugLog.push(`PREF_OK sponsor=${sponsorId} profile=${(profile as any).id} raw=${rawPref} norm=${normalized}`)

  return normalized
}

async function getChildren(supabase: any, parentId: number): Promise<number[]> {
  const { data } = await supabase
    .from('affiliates')
    .select('id')
    .eq('sponsor_id', parentId)
    .eq('is_active', true)
    .order('created_at', { ascending: true })
  return (data || []).map((r: any) => r.id as number)
}

async function getChildrenBySlot(supabase: any, parentId: number): Promise<(number | undefined)[]> {
  const { data } = await supabase
    .from('affiliates')
    .select('id, position_slot, created_at')
    .eq('sponsor_id', parentId)
    .eq('is_active', true)
    .order('created_at', { ascending: true })
  const slots: (number | undefined)[] = [undefined, undefined, undefined]
  for (const row of data || []) {
    const ps = (row as any).position_slot
    if (ps === 0 || ps === 1 || ps === 2) {
      if (slots[ps] === undefined) {
        slots[ps] = (row as any).id as number
        continue
      }
    }
    for (let i = 0; i < 3; i++) {
      if (slots[i] === undefined) {
        slots[i] = (row as any).id as number
        break
      }
    }
  }
  return slots
}

async function getChildInSlot(supabase: any, parentId: number, slotIdx: number): Promise<number | null> {
  const { data } = await supabase
    .from('affiliates')
    .select('id')
    .eq('sponsor_id', parentId)
    .eq('is_active', true)
    .eq('position_slot', slotIdx)
    .order('created_at', { ascending: true })
    .maybeSingle()
  return (data as any)?.id ?? null
}

async function findPlacementTargetAndSlot(supabase: any, rootSponsorId: number, preference: 'automatic' | 'left' | 'center' | 'right', maxDepth = 10): Promise<{ parentId: number, slot: number }> {
  if (preference === 'automatic') {
    const queue: number[] = [rootSponsorId]
    let depth = 0
    while (queue.length && depth <= maxDepth) {
      const current = queue.shift() as number
      const slots = await getChildrenBySlot(supabase, current)

      // Encontra o primeiro slot livre (undefined)
      for (let i = 0; i < 3; i++) {
        if (slots[i] === undefined) {
          return { parentId: current, slot: i }
        }
      }

      // Adiciona filhos à fila para busca por nível (BFS)
      for (const c of slots) {
        if (typeof c === 'number') queue.push(c)
      }
      depth++
    }
    // Fallback improvável em árvore finita
    return { parentId: rootSponsorId, slot: 0 }
  }

  const idx = LEG_TO_SLOT[preference as 'left' | 'center' | 'right']
  let currentId = rootSponsorId
  let level = 0

  while (level <= maxDepth) {
    const { data: child } = await supabase
      .from('affiliates')
      .select('id')
      .eq('sponsor_id', currentId)
      .eq('is_active', true)
      .eq('position_slot', idx)
      .maybeSingle()

    const childId = (child as any)?.id ?? null
    if (!childId) {
      // Slot encontrado vago nesta perna
      return { parentId: currentId, slot: idx }
    }

    // Continua descendo na mesma perna
    currentId = childId
    level++
  }

  return { parentId: rootSponsorId, slot: 0 }
}

async function findPlacementTarget(supabase: any, rootSponsorId: number, preference: 'automatic' | 'left' | 'center' | 'right', maxDepth = 10, debugLog?: string[]): Promise<number> {
  const result = await findPlacementTargetAndSlot(supabase, rootSponsorId, preference, maxDepth)
  return result.parentId
}

app.post('/affiliate/login', async (c) => {
  try {
    const body = await c.req.json()
    const parsed = AffiliateLoginSchema.safeParse(body)
    if (!parsed.success) return c.json({ error: 'Dados inválidos' }, 400)
    const cleanCpf = parsed.data.cpf.replace(/\D/g, '')
    if (!validateCPF(cleanCpf)) return c.json({ error: 'CPF inválido' }, 422)
    const supabase = createSupabase()
    let { data: authRow, error: rpcErr } = await supabase
      .rpc('login_affiliate', { p_cpf: cleanCpf, p_password: parsed.data.password })
      .single()
    if (rpcErr || !authRow) {
      const { data: profileRow } = await supabase
        .from('user_profiles')
        .select('id, password_hash')
        .eq('cpf', cleanCpf)
        .maybeSingle()
      if (!profileRow || !(profileRow as any).password_hash) return c.json({ error: 'CPF ou senha inválidos' }, 401)
      const okPass = await bcrypt.compare(parsed.data.password, String((profileRow as any).password_hash))
      if (!okPass) return c.json({ error: 'CPF ou senha inválidos' }, 401)
      const { data: affiliateRow } = await supabase
        .from('affiliates')
        .select('id, full_name, email, cpf, referral_code, is_active')
        .eq('cpf', cleanCpf)
        .single()
      if (!affiliateRow || !(affiliateRow as any).is_active) return c.json({ error: 'Conta inativa ou não encontrada' }, 401)
      authRow = {
        affiliate_id: String((affiliateRow as any).id),
        full_name: (affiliateRow as any).full_name,
        email: (affiliateRow as any).email,
        cpf: (affiliateRow as any).cpf,
        referral_code: (affiliateRow as any).referral_code
      }
    }
    const sessionToken = crypto.randomUUID() + '-' + Date.now()
    const expiresAt = getSessionExpiration()
    const { data: affResolve1 } = await supabase
      .from('affiliates')
      .select('id, cpf, email')
      .eq('cpf', String((authRow as any).cpf || ''))
      .maybeSingle()
    const canonicalAffId1 = affResolve1 ? String((affResolve1 as any).id) : String((authRow as any).affiliate_id)
    await supabase.from('affiliate_sessions').delete().eq('affiliate_id', canonicalAffId1)
    const { error: insErr1 } = await supabase
      .from('affiliate_sessions')
      .insert({ affiliate_id: canonicalAffId1, session_token: String(sessionToken), expires_at: expiresAt.toISOString() })
    if (insErr1) {
      console.error('Erro ao salvar sessão no banco:', insErr1)
      return c.json({ error: 'Erro ao criar sessão do afiliado', details: insErr1 }, 500)
    }
    setCookie(c, 'affiliate_session', sessionToken, getCookieOptions(c, 30 * 24 * 60 * 60))
    return c.json({ success: true, token: sessionToken, affiliate: { id: (authRow as any).affiliate_id, full_name: (authRow as any).full_name, email: (authRow as any).email, referral_code: (authRow as any).referral_code, customer_coupon: (authRow as any).cpf } })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.post('/api/affiliate/login', async (c) => {
  try {
    const body = await c.req.json()
    const parsed = AffiliateLoginSchema.safeParse(body)
    if (!parsed.success) return c.json({ error: 'Dados inválidos' }, 400)
    const cleanCpf = parsed.data.cpf.replace(/\D/g, '')
    if (!validateCPF(cleanCpf)) return c.json({ error: 'CPF inválido' }, 422)
    const supabase = createSupabase()
    let { data: authRow, error: rpcErr } = await supabase
      .rpc('login_affiliate', { p_cpf: cleanCpf, p_password: parsed.data.password })
      .single()
    if (rpcErr || !authRow) {
      const { data: profileRow } = await supabase
        .from('user_profiles')
        .select('id, password_hash')
        .eq('cpf', cleanCpf)
        .maybeSingle()
      if (!profileRow || !(profileRow as any).password_hash) return c.json({ error: 'CPF ou senha inválidos' }, 401)
      const okPass = await bcrypt.compare(parsed.data.password, String((profileRow as any).password_hash))
      if (!okPass) return c.json({ error: 'CPF ou senha inválidos' }, 401)
      const { data: affiliateRow } = await supabase
        .from('affiliates')
        .select('id, full_name, email, cpf, referral_code, is_active')
        .eq('cpf', cleanCpf)
        .single()
      if (!affiliateRow || !(affiliateRow as any).is_active) return c.json({ error: 'Conta inativa ou não encontrada' }, 401)
      authRow = {
        affiliate_id: String((affiliateRow as any).id),
        full_name: (affiliateRow as any).full_name,
        email: (affiliateRow as any).email,
        cpf: (affiliateRow as any).cpf,
        referral_code: (affiliateRow as any).referral_code
      }
    }
    const sessionToken = crypto.randomUUID() + '-' + Date.now()
    const expiresAt = getSessionExpiration()
    const { data: affResolve2 } = await supabase
      .from('affiliates')
      .select('id, cpf, email')
      .eq('cpf', String((authRow as any).cpf || ''))
      .maybeSingle()
    const canonicalAffId2 = affResolve2 ? String((affResolve2 as any).id) : String((authRow as any).affiliate_id)
    await supabase.from('affiliate_sessions').delete().eq('affiliate_id', canonicalAffId2)
    const { error: insErr2 } = await supabase
      .from('affiliate_sessions')
      .insert({ affiliate_id: canonicalAffId2, session_token: String(sessionToken), expires_at: expiresAt.toISOString() })
    if (insErr2) {
      console.error('Erro ao salvar sessão no banco:', insErr2)
      return c.json({ error: 'Erro ao criar sessão do afiliado', details: insErr2 }, 500)
    }
    setCookie(c, 'affiliate_session', String(sessionToken), getCookieOptions(c, 30 * 24 * 60 * 60))
    return c.json({ success: true, token: String(sessionToken), affiliate: { id: (authRow as any).affiliate_id, full_name: (authRow as any).full_name, email: (authRow as any).email, referral_code: (authRow as any).referral_code, customer_coupon: (authRow as any).cpf } })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

// app.post('/api/affiliate/register' moved to top for debugging

// old implementation removed


app.get('/affiliate/me', async (c) => {
  const token = getAuthToken(c, 'affiliate_session')
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: sessionData } = await supabase
      .from('affiliate_sessions')
      .select('affiliate_id, affiliates!inner(id, full_name, cpf, email, phone, referral_code, sponsor_id, is_verified, created_at, last_access_at)')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .eq('affiliates.is_active', true)
      .single()
    if (!sessionData) return c.json({ error: 'Sessão expirada' }, 401)
    const affiliate = (sessionData as any).affiliates
    await supabase.from('affiliates').update({ last_access_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', affiliate.id)
    return c.json({ id: affiliate.id, full_name: affiliate.full_name, cpf: affiliate.cpf, email: affiliate.email, whatsapp: (affiliate as any).phone, referral_code: affiliate.referral_code, customer_coupon: affiliate.cpf, sponsor_id: affiliate.sponsor_id, is_verified: Boolean(affiliate.is_verified), created_at: affiliate.created_at, last_access_at: affiliate.last_access_at })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/api/affiliate/me', async (c) => {
  const xSession = c.req.header('x-session-token') || ''
  const cookieToken = getAuthToken(c, 'affiliate_session')
  const token = xSession || cookieToken
  console.log('[AFFILIATE_ME] token source:', xSession ? 'x-session-token' : (cookieToken ? 'cookie' : 'none'), 'token=', token)
  if (!token) return c.json({ error: 'Token não enviado pelo navegador' }, 401)
  try {
    const supabase = createSupabase()
    console.log('[AFFILIATE_ME] Query params:', { table: 'affiliate_sessions', where: { session_token: token, expires_at_gt: new Date().toISOString() } })
    const { data: sessionRow } = await supabase
      .schema('public')
      .from('affiliate_sessions')
      .select('affiliate_id, expires_at')
      .eq('session_token', String(token))
      .gt('expires_at', new Date().toISOString())
      .single()
    console.log('[AFFILIATE_ME] Raw sessionRow:', sessionRow)
    if (!sessionRow) return c.json({ error: 'Sessão não encontrada', debug_token_recebido: token }, 401)
    const affId = String((sessionRow as any).affiliate_id || '')
    if (!affId) return c.json({ error: 'Sessão órfã: ID do afiliado vazio', id_na_sessao: affId }, 401)
    console.log('[AFFILIATE_ME] Searching affiliate by id:', affId)
    let { data: affiliate, error: affErr1 } = await supabase
      .schema('public')
      .from('affiliates')
      .select('*')
      .eq('id', affId)
      .maybeSingle()
    console.log('[AFFILIATE_ME] Strict id search result:', affiliate, 'error:', affErr1)
    if (!affiliate) {
      const { data: flex, error: affErr2 } = await supabase
        .schema('public')
        .from('affiliates')
        .select('*')
        .or(`id.eq.${affId},user_id.eq.${affId}`)
        .maybeSingle()
      console.log('[AFFILIATE_ME] Flex search result:', flex, 'error:', affErr2)
      affiliate = flex as any
    }
    if (!affiliate) return c.json({ error: 'Sessão órfã: ID do afiliado não existe', id_na_sessao: affId }, 401)
    await supabase.from('affiliates').update({ last_access_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', (affiliate as any).id)
    return c.json({ id: (affiliate as any).id, full_name: (affiliate as any).full_name, cpf: (affiliate as any).cpf, email: (affiliate as any).email, whatsapp: (affiliate as any).phone, referral_code: (affiliate as any).referral_code, customer_coupon: (affiliate as any).cpf, sponsor_id: (affiliate as any).sponsor_id, is_verified: Boolean((affiliate as any).is_verified), created_at: (affiliate as any).created_at, last_access_at: (affiliate as any).last_access_at })
  } catch (e) {
    console.log('[AFFILIATE_ME] Exception:', e)
    return c.json({ error: 'Erro interno do servidor', debug: String(e) }, 500)
  }
})

app.post('/affiliate/logout', async (c) => {
  const xSession = c.req.header('x-session-token') || ''
  const cookieToken = getAuthToken(c, 'affiliate_session')
  const authHeader = c.req.header('authorization') || ''
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const token = xSession || cookieToken || bearerToken
  try {
    if (token) {
      const supabase = createSupabase()
      await supabase.from('affiliate_sessions').delete().eq('session_token', String(token))
    }
  } catch { }
  setCookie(c, 'affiliate_session', '', getCookieOptions(c, 0))
  return c.json({ success: true })
})

app.post('/api/affiliate/logout', async (c) => {
  const xSession = c.req.header('x-session-token') || ''
  const cookieToken = getAuthToken(c, 'affiliate_session')
  const authHeader = c.req.header('authorization') || ''
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const token = xSession || cookieToken || bearerToken
  try {
    if (token) {
      const supabase = createSupabase()
      await supabase.from('affiliate_sessions').delete().eq('session_token', String(token))
    }
  } catch { }
  setCookie(c, 'affiliate_session', '', getCookieOptions(c, 0))
  return c.json({ success: true })
})

app.get('/api/users/balance', async (c) => {
  const xSession = c.req.header('x-session-token') || ''
  const cookieToken = getAuthToken(c, 'affiliate_session')
  const authHeader = c.req.header('authorization') || ''
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const token = xSession || cookieToken || bearerToken
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: sessionData } = await supabase
      .from('affiliate_sessions')
      .select('affiliate_id, affiliates!inner(id, cpf)')
      .eq('session_token', String(token))
      .gt('expires_at', new Date().toISOString())
      .eq('affiliates.is_active', true)
      .single()
    if (!sessionData) return c.json({ error: 'Sessão expirada' }, 401)
    const affiliate = (sessionData as any).affiliates
    let baseAvailable = 0
    let baseFrozen = 0
    let usedCommissionTable = false
    let directCount = 0
    try {
      const { count } = await supabase
        .from('affiliates')
        .select('*', { count: 'exact', head: true })
        .eq('sponsor_id', affiliate.id)
        .eq('is_active', true)
      directCount = Number(count || 0)
    } catch { }
    try {
      const { data: dist } = await supabase
        .from('commission_distributions')
        .select('commission_amount, is_blocked, level')
        .eq('affiliate_id', affiliate.id)
      if (Array.isArray(dist)) {
        const qualifies = directCount >= 3
        if (qualifies) {
          try { await releaseBlockedIfQualified(supabase, affiliate.id) } catch { }
        }
        for (const r of dist) {
          const amt = Number((r as any).commission_amount || 0)
          const lvl = Number((r as any).level || 0)
          if (lvl === 0) {
            baseAvailable += amt
          } else {
            if (qualifies) baseAvailable += amt
            else baseFrozen += amt
          }
        }
        usedCommissionTable = true
      }
    } catch { }
    if (!usedCommissionTable) {
      const { data: purchaseTransactions } = await supabase
        .from('company_purchases')
        .select('cashback_generated')
        .eq('customer_coupon', affiliate.cpf)
      const purchaseCashback = (purchaseTransactions || []).reduce((s: number, tx: any) => s + (Number((tx as any).cashback_generated || 0) * 0.07), 0)
      baseAvailable = Math.round(purchaseCashback * 100) / 100
      baseFrozen = 0
    }
    const profileId = await ensureProfileExists(supabase, affiliate.cpf as string, String(affiliate.id))
    const profile = { id: profileId }
    const { data: withdrawalData } = await supabase
      .from('withdrawals')
      .select('amount_requested')
      .eq('user_id', (profile as any).id)
      .eq('status', 'approved')
    const totalWithdrawn = (withdrawalData || []).reduce((s: number, w: any) => s + Number((w as any).amount_requested || 0), 0)
    const { data: frozenData } = await supabase
      .from('withdrawals')
      .select('amount_requested')
      .eq('user_id', (profile as any).id)
      .eq('status', 'pending')
    const pendingWithdrawals = (frozenData || []).reduce((s: number, w: any) => s + Number((w as any).amount_requested || 0), 0)
    const availableBalance = Math.max(0, baseAvailable - totalWithdrawn - pendingWithdrawals)
    const frozenBalance = Math.max(0, baseFrozen + pendingWithdrawals)
    const totalCommissions = Math.round((baseAvailable + baseFrozen) * 100) / 100
    const isActiveThisMonth = totalCommissions > 0
    let { data: settingsData } = await supabase
      .from('user_settings')
      .select('pix_key')
      .eq('user_id', (profile as any).id)
      .single()
    let pixKey = (settingsData as any)?.pix_key || null
    if (!settingsData) {
      await supabase
        .from('user_settings')
        .insert({ user_id: (profile as any).id, is_active_this_month: isActiveThisMonth, available_balance: availableBalance, frozen_balance: frozenBalance, total_earnings: totalCommissions })
    } else {
      await supabase
        .from('user_settings')
        .update({ is_active_this_month: isActiveThisMonth, available_balance: availableBalance, frozen_balance: frozenBalance, total_earnings: totalCommissions, updated_at: new Date().toISOString() })
        .eq('user_id', (profile as any).id)
    }
    return c.json({ available_balance: availableBalance, frozen_balance: frozenBalance, total_earnings: totalCommissions, company_earnings: 0, net_earnings: totalCommissions, is_active_this_month: isActiveThisMonth, pix_key: pixKey })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/api/withdrawals', async (c) => {
  const xSession = c.req.header('x-session-token') || ''
  const cookieToken = getAuthToken(c, 'affiliate_session')
  const authHeader = c.req.header('authorization') || ''
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const token = xSession || cookieToken || bearerToken
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: sessionData } = await supabase
      .from('affiliate_sessions')
      .select('affiliate_id, affiliates!inner(id)')
      .eq('session_token', String(token))
      .gt('expires_at', new Date().toISOString())
      .eq('affiliates.is_active', true)
      .single()
    if (!sessionData) return c.json({ error: 'Sessão expirada' }, 401)
    const affiliateId = (sessionData as any).affiliates.id
    let { data: profile } = await supabase
      .from('user_profiles')
      .select('id')
      .eq('mocha_user_id', `affiliate_${affiliateId}`)
      .single()
    if (!profile) {
      const { data: newProfile } = await supabase
        .from('user_profiles')
        .insert({ mocha_user_id: `affiliate_${affiliateId}`, role: 'affiliate', is_active: true })
        .select()
        .single()
      profile = newProfile
    }
    const { data: rows } = await supabase
      .from('withdrawals')
      .select('id, amount_requested, fee_amount, net_amount, status, pix_key, created_at')
      .eq('user_id', (profile as any).id)
      .order('created_at', { ascending: false })
      .limit(50)
    return c.json(rows || [])
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.post('/api/withdrawals/request', async (c) => {
  const xSession = c.req.header('x-session-token') || ''
  const cookieToken = getAuthToken(c, 'affiliate_session')
  const authHeader = c.req.header('authorization') || ''
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const token = xSession || cookieToken || bearerToken
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const body = await c.req.json()
    const amount = Number((body as any)?.amount)
    if (!amount || amount < 50) return c.json({ error: 'Valor mínimo para saque é R$ 50,00' }, 400)
    const supabase = createSupabase()
    const { data: sessionData } = await supabase
      .from('affiliate_sessions')
      .select('affiliate_id, affiliates!inner(id, cpf)')
      .eq('session_token', String(token))
      .gt('expires_at', new Date().toISOString())
      .single()
    if (!sessionData) return c.json({ error: 'Sessão expirada' }, 401)
    const affiliateId = (sessionData as any).affiliates.id
    const { data: profileWithSettings } = await supabase
      .from('user_profiles')
      .select('id, user_settings: user_settings!inner(available_balance, pix_key)')
      .eq('mocha_user_id', `affiliate_${affiliateId}`)
      .single()
    if (!profileWithSettings) return c.json({ error: 'Perfil não encontrado' }, 404)
    const profileId = (profileWithSettings as any).id as number
    const settings = (profileWithSettings as any).user_settings
    const currentBalance = Number(settings?.available_balance || 0)
    const pixKey = settings?.pix_key || null
    if (!pixKey) return c.json({ error: 'Cadastre sua chave PIX nas configurações antes de sacar' }, 400)
    if (currentBalance < amount) return c.json({ error: 'Saldo insuficiente' }, 400)
    const newBalance = currentBalance - amount
    const { error: updateErr } = await supabase
      .from('user_settings')
      .update({ available_balance: newBalance, updated_at: new Date().toISOString() })
      .eq('user_id', profileId)
      .eq('available_balance', currentBalance)
    if (updateErr) return c.json({ error: 'Erro ao processar saldo. Tente novamente.' }, 500)
    const { error: insertErr } = await supabase
      .from('withdrawals')
      .insert({
        user_id: profileId,
        amount_requested: amount,
        fee_amount: 0,
        net_amount: amount,
        status: 'pending',
        pix_key: pixKey,
        created_at: new Date().toISOString()
      })
    if (insertErr) {
      console.error('[WITHDRAWAL_ERROR] Insert error:', insertErr)
      await supabase.from('user_settings').update({ available_balance: currentBalance, updated_at: new Date().toISOString() }).eq('user_id', profileId)
      return c.json({ error: 'Erro ao registrar saque' }, 500)
    }
    return c.json({ success: true, new_balance: newBalance })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})
app.post('/api/withdrawals', async (c) => {
  const xSession = c.req.header('x-session-token') || ''
  const cookieToken = getAuthToken(c, 'affiliate_session')
  const authHeader = c.req.header('authorization') || ''
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const token = xSession || cookieToken || bearerToken
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const body = await c.req.json()
    const amount = Number(body?.amount || 0)
    if (!amount || amount <= 0) return c.json({ error: 'Valor inválido' }, 400)
    const supabase = createSupabase()
    const { data: sessionData } = await supabase
      .from('affiliate_sessions')
      .select('affiliate_id, affiliates!inner(id)')
      .eq('session_token', String(token))
      .gt('expires_at', new Date().toISOString())
      .eq('affiliates.is_active', true)
      .single()
    if (!sessionData) return c.json({ error: 'Sessão expirada' }, 401)
    const affiliateId = (sessionData as any).affiliates.id
    const { data: profile } = await supabase
      .from('user_profiles')
      .select('id')
      .eq('mocha_user_id', `affiliate_${affiliateId}`)
      .single()
    if (!profile) return c.json({ error: 'Configure suas informações primeiro' }, 400)
    const profileId = (profile as any).id as number
    const now = new Date()
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
    const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString()
    const { data: existingWithdrawal } = await supabase
      .from('withdrawals')
      .select('id')
      .eq('user_id', profileId)
      .gte('created_at', monthStart)
      .lt('created_at', nextMonthStart)
      .maybeSingle()
    if (existingWithdrawal) return c.json({ error: 'Você já solicitou um saque este mês. Saques são limitados a 1 por mês.' }, 400)
    const { data: settings } = await supabase
      .from('user_settings')
      .select('available_balance, frozen_balance, total_earnings, is_active_this_month, pix_key')
      .eq('user_id', profileId)
      .single()
    if (!settings) return c.json({ error: 'Configure suas informações primeiro' }, 400)
    if (!(settings as any).pix_key) return c.json({ error: 'Configure sua chave PIX primeiro' }, 400)
    if (!(settings as any).is_active_this_month) return c.json({ error: 'Você precisa ter feito pelo menos uma compra no mês anterior' }, 400)
    const available = Number((settings as any).available_balance || 0)
    if (amount > available) return c.json({ error: 'Saldo insuficiente' }, 400)
    // Validação de Data (Dias 10 e 15)
    // p_current_day permite testar alterando a data no front/máquina
    const serverDay = now.getDate()
    const clientDay = Number(body?.p_current_day)
    const effectiveDay = !isNaN(clientDay) ? clientDay : serverDay

    console.log(`[WITHDRAWAL_DEBUG] ServerDay: ${serverDay}, ClientDay: ${clientDay}, EffectiveDay: ${effectiveDay}`)

    if (effectiveDay !== 10 && effectiveDay !== 15) {
      return c.json({ error: 'Solicitações de saque permitidas apenas nos dias 10 e 15 de cada mês.' }, 400)
    }

    const { data: withdrawal, error: wErr } = await supabase
      .from('withdrawals')
      .insert({
        user_id: profileId,
        amount_requested: amount,
        fee_amount: 0,
        net_amount: amount,
        status: 'pending',
        pix_key: (settings as any).pix_key,
        created_at: new Date().toISOString(),
      })
      .select()
      .maybeSingle()

    if (wErr || !withdrawal) {
      console.error('[WITHDRAWAL_ERROR] Insert error:', wErr)
      return c.json({ error: 'Erro ao criar solicitação de saque em nossa base.' }, 500)
    }
    const { error: upErr } = await supabase
      .from('user_settings')
      .update({
        available_balance: available - amount,
        frozen_balance: Number((settings as any).frozen_balance || 0) + amount,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', profileId)
    if (upErr) return c.json({ error: 'Erro ao atualizar saldo' }, 500)
    return c.json({ success: true, withdrawal: { id: (withdrawal as any).id, amount_requested: amount, fee_amount: 0, net_amount: amount, status: 'pending' } })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})
app.get('/api/affiliate/settings', async (c) => {
  const xSession = c.req.header('x-session-token') || ''
  const cookieToken = getAuthToken(c, 'affiliate_session')
  const authHeader = c.req.header('authorization') || ''
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const token = xSession || cookieToken || bearerToken
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: sessionData } = await supabase
      .from('affiliate_sessions')
      .select('affiliate_id, affiliates!inner(id, cpf, full_name, phone)')
      .eq('session_token', String(token))
      .gt('expires_at', new Date().toISOString())
      .eq('affiliates.is_active', true)
      .single()
    if (!sessionData) return c.json({ error: 'Sessão expirada' }, 401)
    const affiliate = (sessionData as any).affiliates
    let { data: profile } = await supabase
      .from('user_profiles')
      .select('id')
      .eq('mocha_user_id', `affiliate_${affiliate.id}`)
      .single()
    if (!profile) {
      const { data: upsertedProfile } = await supabase
        .from('user_profiles')
        .upsert({ mocha_user_id: `affiliate_${affiliate.id}`, cpf: affiliate.cpf || '', role: 'affiliate', is_active: true }, { onConflict: 'mocha_user_id' })
        .select()
        .single()
      profile = upsertedProfile
    }
    let { data: settings } = await supabase
      .from('user_settings')
      .select('*')
      .eq('user_id', (profile as any).id)
      .single()
    if (!settings) {
      const { data: newSettings } = await supabase
        .from('user_settings')
        .insert({ user_id: (profile as any).id, leg_preference: 'automatic' })
        .select()
        .single()
      settings = newSettings
    }
    return c.json({ pix_key: (settings as any)?.pix_key, leg_preference: (settings as any)?.leg_preference || 'automatic', full_name: affiliate.full_name, phone: affiliate.phone })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.post('/api/affiliate/settings', async (c) => {
  const xSession = c.req.header('x-session-token') || ''
  const cookieToken = getAuthToken(c, 'affiliate_session')
  const authHeader = c.req.header('authorization') || ''
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const token = xSession || cookieToken || bearerToken
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const body = await c.req.json()
    const supabase = createSupabase()
    const { data: sessionData } = await supabase
      .from('affiliate_sessions')
      .select('affiliate_id, affiliates!inner(id, cpf)')
      .eq('session_token', String(token))
      .gt('expires_at', new Date().toISOString())
      .eq('affiliates.is_active', true)
      .single()
    if (!sessionData) return c.json({ error: 'Sessão expirada' }, 401)
    const affiliate = (sessionData as any).affiliates
    const phoneClean = String((body as any).phone || '').replace(/\D/g, '')
    const allowedData: any = {
      full_name: (body as any).full_name,
      phone: phoneClean,
    }
    Object.keys(allowedData).forEach((k) => {
      if (allowedData[k] === undefined) delete allowedData[k]
    })
    // never allow updating sensitive/immutable fields
    delete (allowedData as any).id
    delete (allowedData as any).email
    delete (allowedData as any).user_id
    delete (allowedData as any).created_at
    delete (allowedData as any).referral_code
    allowedData.updated_at = new Date().toISOString()
    console.log('[AFFILIATE_SETTINGS] Dados sendo enviados ao Supabase:', allowedData, 'affiliateId=', String((affiliate as any)?.id))
    if (Object.keys(allowedData).length > 0) {
      const { error: updErr } = await supabase
        .from('affiliates')
        .update(allowedData)
        .eq('id', String((affiliate as any)?.id))
      if (updErr) {
        console.log('[AFFILIATE_SETTINGS] Update error:', updErr)
        return c.json({ error: 'Erro ao atualizar', details: (updErr as any)?.message || (updErr as any)?.description || JSON.stringify(updErr) }, 500)
      }
    }
    let { data: profile } = await supabase
      .from('user_profiles')
      .select('id')
      .eq('mocha_user_id', `affiliate_${affiliate.id}`)
      .single()
    if (!profile) {
      const { data: upsertedProfile } = await supabase
        .from('user_profiles')
        .upsert({ mocha_user_id: `affiliate_${affiliate.id}`, cpf: affiliate.cpf || '', role: 'affiliate', is_active: true }, { onConflict: 'mocha_user_id' })
        .select()
        .single()
      profile = upsertedProfile
    }
    const normalizedPref = normalizeLegPreference((body as any).leg_preference)
    const { error: upErr } = await supabase
      .from('user_settings')
      .upsert({ user_id: (profile as any).id, pix_key: (body as any).pix_key || null, leg_preference: normalizedPref, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    if (upErr) return c.json({ error: 'Erro ao salvar configurações', details: (upErr as any)?.message || (upErr as any)?.description || JSON.stringify(upErr) }, 500)
    return c.json({ success: true })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor', details: (e as any)?.message || (e as any)?.description || JSON.stringify(e) }, 500)
  }
})

app.get('/api/transactions', async (c) => {
  const xSession = c.req.header('x-session-token') || ''
  const cookieToken = getAuthToken(c, 'affiliate_session')
  const authHeader = c.req.header('authorization') || ''
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const token = xSession || cookieToken || bearerToken
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: sessionData } = await supabase
      .from('affiliate_sessions')
      .select('affiliate_id, affiliates!inner(id, cpf)')
      .eq('session_token', String(token))
      .gt('expires_at', new Date().toISOString())
      .eq('affiliates.is_active', true)
      .single()
    if (!sessionData) return c.json({ error: 'Sessão expirada' }, 401)
    const affiliate = (sessionData as any).affiliates
    let formatted: any[] = []
    let usedCommissionTable = false
    try {
      const { data: dist } = await supabase
        .from('commission_distributions')
        .select('purchase_id, level, commission_amount, created_at')
        .eq('affiliate_id', affiliate.id)
        .order('created_at', { ascending: false })
        .limit(50)
      if (Array.isArray(dist) && dist.length) {
        const pids = Array.from(new Set(dist.map((d: any) => (d as any).purchase_id).filter(Boolean)))
        let purchasesMap = new Map<number, any>()
        let companiesMap = new Map<number, any>()
        if (pids.length) {
          const { data: purchases } = await supabase
            .from('company_purchases')
            .select('id, company_id, purchase_value, cashback_generated, created_at')
            .in('id', pids)
          for (const p of purchases || []) purchasesMap.set(Number((p as any).id), p)
          const cids = Array.from(new Set((purchases || []).map((p: any) => Number((p as any).company_id)).filter(Boolean)))
          if (cids.length) {
            const { data: companies } = await supabase
              .from('companies')
              .select('id, nome_fantasia')
              .in('id', cids)
            for (const c of companies || []) companiesMap.set(Number((c as any).id), c)
          }
        }
        formatted = dist.map((d: any) => {
          const pid = Number((d as any).purchase_id)
          const p = purchasesMap.get(pid)
          const comp = p ? companiesMap.get(Number((p as any).company_id)) : null
          return {
            id: pid,
            company_name: comp?.nome_fantasia || '',
            purchase_value: Number(p?.purchase_value || 0),
            cashback_value: Math.round(Number((d as any).commission_amount || 0) * 100) / 100,
            level_earned: Number((d as any).level || 0),
            transaction_date: (p?.created_at || (d as any).created_at),
          }
        })
        usedCommissionTable = true
      }
    } catch { }
    if (!usedCommissionTable) {
      const { data: transactions } = await supabase
        .from('company_purchases')
        .select('id, companies!inner(nome_fantasia), purchase_value, cashback_generated, created_at')
        .eq('customer_coupon', affiliate.cpf)
        .order('created_at', { ascending: false })
        .limit(50)
      formatted = (transactions || []).map((tx: any) => ({
        id: tx.id,
        company_name: tx.companies?.nome_fantasia || '',
        purchase_value: Number(tx.purchase_value || 0),
        cashback_value: Math.round(Number(tx.cashback_generated || 0) * 0.07 * 100) / 100,
        level_earned: 1,
        transaction_date: tx.created_at,
      }))
    }
    return c.json(formatted)
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.post('/api/empresa/login', async (c) => {
  try {
    const body = await c.req.json()
    console.log('[COMPANY_LOGIN] Request body:', JSON.stringify({ ...body, senha: '***' }))
    const supabase = createSupabase()
    let email = ''
    let senha = ''
    if ((body as any).email) {
      email = (body as any).email;
      senha = (body as any).senha
    }
    else if ((body as any).cnpj) {
      const cleanCnpj = String((body as any).cnpj).replace(/\D/g, '')
      let { data: companyByCnpj } = await supabase.from('companies').select('email').eq('cnpj', cleanCnpj).eq('is_active', true).single()
      if (!companyByCnpj) {
        const fallback = await supabase.from('companies').select('email').eq('cnpj', (body as any).cnpj).eq('is_active', true).single()
        companyByCnpj = fallback.data as any
      }
      if (!companyByCnpj) return c.json({ error: 'CNPJ ou senha inválidos' }, 401)
      email = (companyByCnpj as any).email; senha = (body as any).senha
    } else { return c.json({ error: 'Email ou CNPJ é obrigatório' }, 400) }
    const { data: company } = await supabase.from('companies').select('*').eq('email', email).eq('is_active', true).single()
    if (!company) return c.json({ error: 'Email ou senha inválidos' }, 401)
    const ok = await bcrypt.compare(senha, (company as any).senha_hash as string)
    if (!ok) return c.json({ error: 'Email ou senha inválidos' }, 401)
    const sessionToken = crypto.randomUUID().replace(/-/g, '')
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
    await supabase.from('company_sessions').insert({ company_id: (company as any).id, session_token: sessionToken, expires_at: expiresAt.toISOString() })
    setCookie(c, 'company_session', sessionToken, getCookieOptions(c, 24 * 60 * 60))
    return c.json({
      success: true,
      token: sessionToken,
      company: {
        id: (company as any).id,
        razao_social: (company as any).razao_social,
        nome_fantasia: (company as any).nome_fantasia,
        email: (company as any).email,
        address_street: (company as any).address_street,
        address_number: (company as any).address_number,
        address_city: (company as any).address_city,
        address_state: (company as any).address_state,
        address_zip: (company as any).address_zip,
        role: 'company'
      }
    })
  } catch (e) { 
    console.error('[COMPANY_LOGIN_ERROR]', e);
    return c.json({ error: 'Erro interno do servidor', details: (e as any).message }, 500) 
  }
})

app.get('/api/empresa/me', async (c) => {
  const token = getAuthToken(c, 'company_session')
  console.log(`[COMPANY_ME] Attempting auth with token: ${token ? 'PROVIDED' : 'MISSING'}`)
  if (!token) return c.json({ error: 'Não autorizado (Token ausente)' }, 401)
  try {
    const supabase = createSupabase()
    const { data: session, error: sessError } = await supabase
      .from('company_sessions')
      .select('*, companies!inner(id, razao_social, nome_fantasia, email, telefone, responsavel, address_street, address_number, address_complement, address_district, address_city, address_state, address_zip, description, whatsapp, thumbnail_url, latitude, longitude)')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .single()
    if (sessError || !session) {
      console.log(`[COMPANY_ME] Session lookup failed: ${sessError?.message || 'Not found or expired'}`)
      return c.json({ error: 'Não autorizado (Sessão inválida)', debug_info: sessError?.message }, 401)
    }

    const comp = (session as any).companies
    
    // Buscar dados mais recentes para garantir que o 401 não aconteça por dados dessincronizados
    const { data: latestCompany } = await supabase.from('companies').select('*').eq('id', comp.id).single()
    const finalComp = latestCompany || comp

    return c.json({
      company: {
        id: finalComp.id,
        razao_social: finalComp.razao_social,
        nome_fantasia: finalComp.nome_fantasia,
        email: finalComp.email,
        telefone: finalComp.telefone,
        responsavel: finalComp.responsavel,
        address_street: finalComp.address_street,
        address_number: finalComp.address_number,
        address_complement: finalComp.address_complement,
        address_district: finalComp.address_district,
        address_city: finalComp.address_city,
        address_state: finalComp.address_state,
        address_zip: finalComp.address_zip,
        description: finalComp.description,
        whatsapp: finalComp.whatsapp,
        thumbnail_url: finalComp.thumbnail_url,
        latitude: finalComp.latitude,
        longitude: finalComp.longitude,
        role: 'company'
      }
    })
  } catch (e) {
    console.error(`[COMPANY_ME] Catch error:`, e)
    return c.json({ error: 'Erro interno do servidor', details: (e as any).message }, 500)
  }
})

app.put('/api/empresa/perfil', async (c) => {
  return await handleCompanyProfileUpdate(c)
})
app.put('/empresa/perfil', async (c) => {
  return await handleCompanyProfileUpdate(c)
})

async function handleCompanyProfileUpdate(c: any) {
  try {
    const token = getAuthToken(c, 'company_session')
    if (!token) return c.json({ error: 'Não autorizado' }, 401)
    
    const supabase = createSupabase()
    const { data: session, error: sessError } = await supabase
      .from('company_sessions')
      .select('*, companies!inner(id)')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .single()
      
    if (sessError || !session) {
      return c.json({ error: 'Não autorizado (Sessão inválida)', details: sessError?.message }, 401)
    }

    const body = await c.req.json()
    const updateData: any = {}

    const fields = [
      'nome_fantasia', 'razao_social', 'telefone', 'responsavel', 'site_instagram',
      'address_street', 'address_number', 'address_complement', 'address_district',
      'address_city', 'address_state', 'address_zip',
      'description', 'whatsapp', 'thumbnail_url', 'latitude', 'longitude'
    ];

    fields.forEach(f => {
      if (body[f] !== undefined) {
        let val = body[f];
        if ((f === 'latitude' || f === 'longitude') && typeof val === 'string' && val !== '') {
          val = parseFloat(val);
        }
        updateData[f] = val;
      }
    });

    if (updateData.telefone) updateData.telefone = String(updateData.telefone).replace(/\D/g, '')
    if (updateData.address_zip) updateData.address_zip = String(updateData.address_zip).replace(/\D/g, '')

    if (Object.keys(updateData).length === 0) return c.json({ error: 'Nenhum dado para atualizar' }, 400)

    const companyId = (session as any).companies.id;
    const { data: updated, error: updError } = await supabase
      .from('companies')
      .update({ ...updateData, updated_at: new Date().toISOString() })
      .eq('id', companyId)
      .select();

    if (updError) {
      return c.json({ error: 'Erro ao salvar no banco', details: updError.message }, 500);
    }

    return c.json({ success: true, message: 'Perfil atualizado com sucesso', data: updated?.[0] });
  } catch (e: any) {
    console.error('[PROFILE_UPDATE_CRITICAL]', e);
    return c.json({ error: 'Erro crítico no servidor', message: e.message, stack: e.stack }, 500);
  }
}

app.get('/api/empresa/galeria', async (c) => {
  return await handleGetGallery(c)
})
app.get('/empresa/galeria', async (c) => {
  return await handleGetGallery(c)
})

async function handleGetGallery(c: any) {
  const token = getAuthToken(c, 'company_session')
  if (!token) return c.json({ error: 'Não autorizado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: session } = await supabase
      .from('company_sessions')
      .select('*, companies!inner(id)')
      .eq('session_token', token)
      .single()
    if (!session) return c.json({ error: 'Não autorizado' }, 401)

    const { data: images, error } = await supabase
      .from('company_images')
      .select('*')
      .eq('company_id', (session as any).companies.id)
      .order('order_index', { ascending: true })

    if (error) return c.json({ error: 'Erro ao buscar galeria' }, 500)
    return c.json(images)
  } catch (e) { return c.json({ error: 'Erro interno' }, 500) }
}

app.post('/api/empresa/galeria', async (c) => {
  return await handleAddGalleryImage(c)
})
app.post('/empresa/galeria', async (c) => {
  return await handleAddGalleryImage(c)
})

async function handleAddGalleryImage(c: any) {
  const token = getAuthToken(c, 'company_session')
  if (!token) return c.json({ error: 'Não autorizado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: session } = await supabase
      .from('company_sessions')
      .select('*, companies!inner(id)')
      .eq('session_token', token)
      .single()
    if (!session) return c.json({ error: 'Não autorizado' }, 401)

    const { image_url } = await c.req.json()
    if (!image_url) return c.json({ error: 'URL da imagem é obrigatória' }, 400)

    const { error } = await supabase
      .from('company_images')
      .insert({
        company_id: (session as any).companies.id,
        image_url,
        order_index: 0
      })

    if (error) return c.json({ error: 'Erro ao adicionar imagem' }, 500)
    return c.json({ success: true })
  } catch (e) { return c.json({ error: 'Erro interno' }, 500) }
}

app.delete('/api/empresa/galeria/:id', async (c) => {
  return await handleDeleteGalleryImage(c)
})
app.delete('/empresa/galeria/:id', async (c) => {
  return await handleDeleteGalleryImage(c)
})

async function handleDeleteGalleryImage(c: any) {
  const token = getAuthToken(c, 'company_session')
  if (!token) return c.json({ error: 'Não autorizado' }, 401)
  try {
    const id = c.req.param('id')
    const supabase = createSupabase()
    const { data: session } = await supabase
      .from('company_sessions')
      .select('*, companies!inner(id)')
      .eq('session_token', token)
      .single()
    if (!session) return c.json({ error: 'Não autorizado' }, 401)

    const { error } = await supabase
      .from('company_images')
      .delete()
      .eq('id', id)
      .eq('company_id', (session as any).companies.id)

    if (error) return c.json({ error: 'Erro ao excluir imagem' }, 500)
    return c.json({ success: true })
  } catch (e) { return c.json({ error: 'Erro interno' }, 500) }
}

app.post('/api/empresa/logout', async (c) => {
  const token = getAuthToken(c, 'company_session')
  try { if (token) { const supabase = createSupabase(); await supabase.from('company_sessions').delete().eq('session_token', token) } } catch { }
  setCookie(c, 'company_session', '', getCookieOptions(c, 0))
  return c.json({ success: true })
})

app.post('/api/caixa/login', async (c) => {
  try {
    const body = await c.req.json()
    const supabase = createSupabase()
    const cleanCpf = String((body as any).cpf || '').replace(/\D/g, '')
    let { data: cashier } = await supabase
      .from('company_cashiers')
      .select('*, companies!inner(nome_fantasia)')
      .eq('cpf', cleanCpf)
      .eq('is_active', true)
      .eq('companies.is_active', true)
      .single()
    if (!cashier && (body as any).cpf !== cleanCpf) {
      const fallback = await supabase
        .from('company_cashiers')
        .select('*, companies!inner(nome_fantasia)')
        .eq('cpf', (body as any).cpf)
        .eq('is_active', true)
        .eq('companies.is_active', true)
        .single()
      cashier = fallback.data as any
    }
    if (!cashier) return c.json({ error: 'CPF ou senha inválidos' }, 401)
    let storedHash = (cashier as any).password_hash as string | null
    if (!storedHash) {
      const newHash = await bcrypt.hash(String((body as any).password), 12)
      await supabase
        .from('company_cashiers')
        .update({ password_hash: newHash, updated_at: new Date().toISOString() })
        .eq('id', (cashier as any).id)
      storedHash = newHash
    }
    const ok = await bcrypt.compare(String((body as any).password), storedHash as string)
    if (!ok) return c.json({ error: 'CPF ou senha inválidos' }, 401)
    await supabase.from('company_cashiers').update({ last_access_at: new Date().toISOString() }).eq('id', (cashier as any).id)
    const sessionToken = crypto.randomUUID().replace(/-/g, '')
    const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000)
    await supabase.from('cashier_sessions').insert({ cashier_id: (cashier as any).id, session_token: sessionToken, expires_at: expiresAt.toISOString() })
    setCookie(c, 'cashier_session', sessionToken, getCookieOptions(c, 8 * 60 * 60))
    return c.json({ success: true, token: sessionToken, cashier: { id: (cashier as any).id, name: (cashier as any).name, cpf: (cashier as any).cpf, company_name: (cashier as any).companies.nome_fantasia, role: 'cashier' } })
  } catch (e) { return c.json({ error: 'Erro interno do servidor' }, 500) }
})

app.get('/api/caixa/me', async (c) => {
  const token = getAuthToken(c, 'cashier_session')
  if (!token) return c.json({ error: 'Não autorizado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: session } = await supabase
      .from('cashier_sessions')
      .select('*, company_cashiers!inner(id, name, cpf, companies!inner(nome_fantasia, id))')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .single()
    if (!session) return c.json({ error: 'Não autorizado' }, 401)
    const cx = (session as any).company_cashiers
    return c.json({ cashier: { id: cx.id, name: cx.name, cpf: cx.cpf, company_name: (cx as any).companies.nome_fantasia, role: 'cashier' } })
  } catch (e) { return c.json({ error: 'Erro interno do servidor' }, 500) }
})

app.post('/api/caixa/compra', async (c) => {
  const token = getAuthToken(c, 'cashier_session')
  if (!token) return c.json({ error: 'Não autorizado', error_code: 'NO_SESSION' }, 401)
  
  console.log('[API_COMPRA] Request received');

  try {
    const body = await c.req.json()
    const rawCoupon = String(body?.customer_coupon || '').trim()
    let rawValue = body?.purchase_value
    
    console.log(`[API_COMPRA] Data: coupon=${rawCoupon}, value=${rawValue}`);

    const parseMoney = (v: any): number => {
      if (typeof v === 'number') return v
      const s = String(v || '').trim()
      if (!s) return NaN
      const br = s.replace(/[^0-9,.-]/g, '').replace(/\./g, '').replace(/,/g, '.')
      return parseFloat(br)
    }

    const purchaseValue = parseMoney(rawValue)
    if (!rawCoupon || isNaN(purchaseValue) || purchaseValue <= 0) {
      console.warn('[API_COMPRA] Invalid input detected');
      return c.json({ error: 'Dados da compra inválidos', error_code: 'INVALID_INPUT' }, 400)
    }

    const supabase = createSupabase()
    
    // 1. Session check
    const { data: session, error: sessErr } = await supabase
      .from('cashier_sessions')
      .select('*, company_cashiers!inner(id, cpf, companies!inner(id))')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .maybeSingle()

    if (sessErr) {
       console.error('[API_COMPRA] Session DB Error:', sessErr);
       return c.json({ error: 'Erro ao validar sessão', details: sessErr.message }, 500);
    }
    if (!session) return c.json({ error: 'Não autorizado', error_code: 'SESSION_EXPIRED' }, 401)

    const cleanCpf = rawCoupon.replace(/\D/g, '')
    const cleanCashierCpf = String((session as any).company_cashiers.cpf).replace(/\D/g, '')
    
    if (cleanCpf === cleanCashierCpf) {
      return c.json({ error: 'Você não pode usar seu próprio CPF', error_code: 'OWN_CPF_BLOCKED' }, 400)
    }

    console.log(`[API_COMPRA] Identifying customer: ${cleanCpf}`);

    // 2. Resolve Customer
    let { data: customer, error: affErr } = await supabase
      .from('affiliates')
      .select('id, cpf, full_name, is_active')
      .eq('cpf', cleanCpf)
      .eq('is_active', true)
      .maybeSingle()
    
    if (affErr) console.warn('[API_COMPRA] Affiliate search error:', affErr);

    let customerType: 'affiliate' | 'user' = 'affiliate'
    let customerData: any = customer

    if (!customer) {
      console.log('[API_COMPRA] Not an affiliate. Checking user_profiles...');
      const { data: userData, error: userErr } = await supabase
        .from('user_profiles')
        .select('id, cpf, mocha_user_id, is_active')
        .eq('cpf', cleanCpf)
        .eq('is_active', true)
        .maybeSingle()
      
      if (userErr) console.warn('[API_COMPRA] User profile search error:', userErr);

      if (userData) {
        customerType = 'user'
        customerData = { id: userData.id, cpf: userData.cpf, full_name: userData.mocha_user_id, is_active: userData.is_active }
      }
    }

    if (!customerData) {
      console.warn('[API_COMPRA] Customer not found:', cleanCpf);
      return c.json({ error: 'CPF não encontrado ou cliente inativo', error_code: 'CUSTOMER_NOT_FOUND' }, 404)
    }

    console.log(`[API_COMPRA] Processing as ${customerType}: ${customerData.full_name}`);

    // 3. Cashback Config
    let { data: config, error: cfgErr } = await supabase
      .from('company_cashback_config')
      .select('cashback_percentage')
      .eq('company_id', (session as any).company_cashiers.companies.id)
      .maybeSingle()
    
    if (!config) {
      console.log('[API_COMPRA] Defaulting cashback to 5%');
      await supabase
        .from('company_cashback_config')
        .upsert({ company_id: (session as any).company_cashiers.companies.id, cashback_percentage: 5.0 }, { onConflict: 'company_id' })
      
      const { data: newCfg } = await supabase
        .from('company_cashback_config')
        .select('cashback_percentage')
        .eq('company_id', (session as any).company_cashiers.companies.id)
        .maybeSingle()
      config = newCfg as any
    }

    const cashbackPercentage = config?.cashback_percentage ?? 5.0
    const cashbackGenerated = (purchaseValue * cashbackPercentage) / 100

    // 4. Coupons and Profile Resolution
    console.log('[API_COMPRA] Resolving coupon and user profile...');
    let { data: customerCouponData, error: coupErr } = await supabase
      .from('customer_coupons')
      .select('id, user_id, is_active, total_usage_count')
      .eq('coupon_code', cleanCpf)
      .maybeSingle()
    
    if (coupErr) console.error('[API_COMPRA] Coupon fetch error:', coupErr);

    let userIdForCoupon: number | null = customerType === 'user' ? (customerData as any).id : null
    if (customerType === 'affiliate') {
      userIdForCoupon = await ensureUserProfileExists(supabase, customerData.id, customerData.cpf)
    }

    if (!customerCouponData) {
      console.log('[API_COMPRA] Creating new coupon for CPF:', cleanCpf);
      const { data: inserted, error: insCoupErr } = await supabase
        .from('customer_coupons')
        .insert({ coupon_code: cleanCpf, user_id: userIdForCoupon, is_active: true, cpf: cleanCpf, affiliate_id: customerType === 'affiliate' ? customerData.id : null })
        .select()
        .maybeSingle()
      
      if (insCoupErr) {
        console.error('[API_COMPRA] Failed to insert coupon:', insCoupErr);
        // If conflict error, try to fetch it again
        if (insCoupErr.code === '23505' || String(insCoupErr.message).includes('already exists')) {
           const { data: retry } = await supabase.from('customer_coupons').select('id, user_id, is_active, total_usage_count').eq('coupon_code', cleanCpf).maybeSingle();
           customerCouponData = retry;
        }
      } else {
        customerCouponData = inserted
      }
    } else {
       // Update existing coupon if needed
       if (!customerCouponData.user_id && userIdForCoupon) {
          await supabase.from('customer_coupons').update({ user_id: userIdForCoupon }).eq('id', customerCouponData.id);
       }
    }

    if (!customerCouponData) {
       throw new Error('Falha ao resolver cupom do cliente (provavelmente duplicado ou erro de banco).');
    }

    // 5. Insert Purchase
    console.log('[API_COMPRA] Inserting purchase record...');
    const { data: purchase, error: purchaseError } = await supabase
      .from('company_purchases')
      .insert({
        company_id: (session as any).company_cashiers.companies.id,
        cashier_id: (session as any).company_cashiers.id,
        customer_coupon_id: (customerCouponData as any).id,
        customer_coupon: cleanCpf,
        cashier_cpf: cleanCashierCpf,
        purchase_value: purchaseValue,
        cashback_percentage: cashbackPercentage,
        cashback_generated: cashbackGenerated,
        purchase_date: new Date().toISOString().split('T')[0],
        purchase_time: new Date().toTimeString().split(' ')[0]
      })
      .select()
      .maybeSingle()

    if (purchaseError) {
      console.error('[API_COMPRA] Purchase recording failed:', purchaseError);
      return c.json({ error: 'Erro ao registrar compra no banco', details: purchaseError.message, code: purchaseError.code, hint: purchaseError.hint }, 500)
    }

    console.log('[API_COMPRA] Purchase recorded ID:', purchase?.id);

    // 6. Update Usage Stats
    await supabase.from('customer_coupons')
      .update({ last_used_at: new Date().toISOString(), total_usage_count: ((customerCouponData as any).total_usage_count || 0) + 1 })
      .eq('id', customerCouponData.id);

    // 7. Network Commissions
    let customerCommissionMessage = ''
    try {
      console.log('[API_COMPRA] Starting commission distribution...');
      await distributeNetworkCommissionsSupabase(supabase, (purchase as any).id, customerType, customerData.id, cashbackGenerated)
      
      if (customerType === 'affiliate') {
        customerCommissionMessage = `Comissão gerada para ${customerData.full_name}.`
      } else {
        customerCommissionMessage = `Cashback processado para ${customerData.full_name}.`
      }
    } catch (commErr: any) {
       console.error('[API_COMPRA] Commission distribution failed (silent recovery):', commErr);
       customerCommissionMessage = 'Processamento de comissão em andamento.'
    }

    return c.json({ 
      success: true, 
      message: `Compra registrada com sucesso! ${customerCommissionMessage}`, 
      cashback_generated: cashbackGenerated, 
      customer_name: customerData.full_name || 'Cliente' 
    })

  } catch (e: any) {
    console.error('[API_COMPRA_CRITICAL] Exception:', e);
    return c.json({ 
      error: 'Erro inesperado no processamento', 
      error_code: 'UNEXPECTED_SERVER_ERROR',
      message: e.message,
      stack: e.stack
    }, 500)
  }
})

app.post('/api/caixa/logout', async (c) => {
  const token = getAuthToken(c, 'cashier_session')
  try { if (token) { const supabase = createSupabase(); await supabase.from('cashier_sessions').delete().eq('session_token', token) } } catch { }
  setCookie(c, 'cashier_session', '', getCookieOptions(c, 0))
  return c.json({ success: true })
})

app.get('/api/caixa/debug/diagnose', async (c) => {
  const token = getAuthToken(c, 'cashier_session')
  if (!token) return c.json({ error: 'Não autorizado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: session } = await supabase
      .from('cashier_sessions')
      .select('id')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .single()
    if (!session) return c.json({ error: 'Sessão expirada' }, 401)
    const cpfParam = String(c.req.query('cpf') || '').replace(/\D/g, '')
    if (!cpfParam) return c.json({ error: 'CPF inválido' }, 400)
    const { data: aff } = await supabase
      .from('affiliates')
      .select('id, full_name, cpf, is_active, created_at')
      .eq('cpf', cpfParam)
      .maybeSingle()
    const { data: profile } = await supabase
      .from('user_profiles')
      .select('id, cpf, mocha_user_id, is_active')
      .eq('cpf', cpfParam)
      .maybeSingle()
    const { data: coupon } = await supabase
      .from('customer_coupons')
      .select('id, coupon_code, user_id, affiliate_id, is_active, total_usage_count, last_used_at')
      .eq('coupon_code', cpfParam)
      .maybeSingle()
    const issues: string[] = []
    if (!aff && !profile) issues.push('NO_CUSTOMER_FOUND')
    if (aff && !(aff as any).is_active) issues.push('AFFILIATE_INACTIVE')
    if (!profile) issues.push('PROFILE_MISSING')
    if (!coupon) issues.push('COUPON_MISSING')
    if (coupon && !(coupon as any).is_active) issues.push('COUPON_INACTIVE')
    if (coupon && !(coupon as any).user_id) issues.push('COUPON_USER_ID_MISSING')
    return c.json({ cpf: cpfParam, affiliate: aff || null, profile: profile || null, coupon: coupon || null, issues })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.post('/api/caixa/debug/repair-coupon', async (c) => {
  const token = getAuthToken(c, 'cashier_session')
  if (!token) return c.json({ error: 'Não autorizado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: session } = await supabase
      .from('cashier_sessions')
      .select('id')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .single()
    if (!session) return c.json({ error: 'Sessão expirada' }, 401)
    const body = await c.req.json().catch(() => ({}))
    const cpfParam = String((body as any)?.cpf || '').replace(/\D/g, '')
    if (!cpfParam) return c.json({ error: 'CPF inválido' }, 400)
    const { data: aff } = await supabase
      .from('affiliates')
      .select('id, cpf, full_name, is_active')
      .eq('cpf', cpfParam)
      .maybeSingle()
    const { data: profile } = await supabase
      .from('user_profiles')
      .select('id, cpf, mocha_user_id, is_active')
      .eq('cpf', cpfParam)
      .maybeSingle()
    let profileId: number | null = (profile as any)?.id || null
    if (!profileId && aff) {
      const { data: created } = await supabase
        .from('user_profiles')
        .upsert({ mocha_user_id: `affiliate_${(aff as any).id}`, cpf: cpfParam, role: 'affiliate', is_active: true }, { onConflict: 'mocha_user_id' })
        .select('id')
        .single()
      profileId = (created as any)?.id || null
    }
    if (!profileId) return c.json({ error: 'Perfil não encontrado', details: { cpf: cpfParam } }, 400)
    const { data: existing } = await supabase
      .from('customer_coupons')
      .select('id')
      .eq('coupon_code', cpfParam)
      .maybeSingle()
    if (!existing) {
      const { data: inserted } = await supabase
        .from('customer_coupons')
        .insert({ coupon_code: cpfParam, user_id: profileId, is_active: true })
        .select('*')
        .single()
      if (!inserted) return c.json({ error: 'Falha ao criar cupom' }, 500)
      await supabase
        .from('customer_coupons')
        .update({ cpf: cpfParam, affiliate_id: (aff as any)?.id || null })
        .eq('id', (inserted as any).id)
      return c.json({ success: true, coupon: inserted })
    } else {
      const { data: updated1 } = await supabase
        .from('customer_coupons')
        .update({ user_id: profileId, is_active: true })
        .eq('coupon_code', cpfParam)
        .select('*')
        .single()
      await supabase
        .from('customer_coupons')
        .update({ cpf: cpfParam, affiliate_id: (aff as any)?.id || null })
        .eq('coupon_code', cpfParam)
      if (!updated1) return c.json({ error: 'Falha ao atualizar cupom' }, 500)
      return c.json({ success: true, coupon: updated1 })
    }
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.post('/api/empresa/caixas', async (c) => {
  const token = getAuthToken(c, 'company_session')
  if (!token) return c.json({ error: 'Não autorizado' }, 401)
  try {
    const body = await c.req.json()
    const parsed = z.object({ name: z.string().min(1), cpf: z.string().min(11), password: z.string().min(6) }).safeParse(body)
    if (!parsed.success) return c.json({ error: 'Dados inválidos' }, 400)
    const supabase = createSupabase()
    const { data: session, error: sessionError } = await supabase
      .from('company_sessions')
      .select('*, companies!inner(id)')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .maybeSingle()
    if (sessionError || !session) return c.json({ error: 'Não autorizado ou sessão expirada' }, 401)
    const companyId = (session as any).companies?.id
    if (!companyId) return c.json({ error: 'Empresa não encontrada para esta sessão' }, 404)
    const cleanCpf = parsed.data.cpf.replace(/\D/g, '')
    const { data: existingCashier } = await supabase
      .from('company_cashiers')
      .select('id')
      .eq('company_id', companyId)
      .eq('cpf', cleanCpf)
      .maybeSingle()
    if (existingCashier) return c.json({ error: 'CPF já cadastrado para esta empresa' }, 400)
    const { data: globalExisting } = await supabase
      .from('company_cashiers')
      .select('id, company_id')
      .eq('cpf', cleanCpf)
      .maybeSingle()
    if (globalExisting && (globalExisting as any).company_id !== companyId) return c.json({ error: 'CPF já vinculado a outra empresa' }, 409)
    const passwordHash = await bcrypt.hash(parsed.data.password, 10)
    let { data: userProfile } = await supabase
      .from('user_profiles')
      .select('id')
      .eq('cpf', cleanCpf)
      .single()
    if (!userProfile) {
      const { data: createdProfile, error: profileError } = await supabase
        .from('user_profiles')
        .insert({ mocha_user_id: `cashier_${cleanCpf}_${Date.now()}`, cpf: cleanCpf, role: 'cashier', is_active: true })
        .select()
        .single()
      if (profileError || !createdProfile) return c.json({ error: 'Erro interno do servidor' }, 500)
      userProfile = createdProfile
    }
    const { error: cashierError } = await supabase
      .from('company_cashiers')
      .insert({ company_id: companyId, user_id: (userProfile as any).id, name: parsed.data.name, cpf: cleanCpf, password_hash: passwordHash, is_active: true })
    if (cashierError) return c.json({ error: 'Erro ao criar caixa', details: cashierError.message }, 500)
    return c.json({ success: true })
  } catch (e) {
    console.error('[POST_COMPANY_CAIXAS_ERROR]', e);
    return c.json({ error: 'Erro interno do servidor', details: (e as any).message }, 500)
  }
})

app.put('/api/empresa/caixas/:id', async (c) => {
  const token = getAuthToken(c, 'company_session')
  if (!token) return c.json({ error: 'Não autorizado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: session } = await supabase
      .from('company_sessions')
      .select('*, companies!inner(id)')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .single()
    if (!session) return c.json({ error: 'Não autorizado' }, 401)
    const id = parseInt(c.req.param('id'))
    const body = await c.req.json()
    const updateData: any = { updated_at: new Date().toISOString() }
    if ((body as any).password && String((body as any).password).length >= 6) {
      updateData.password_hash = await bcrypt.hash(String((body as any).password), 10)
      if ((body as any).name) updateData.name = (body as any).name
    } else if ((body as any).name) {
      updateData.name = (body as any).name
    }
    const { data: cashier } = await supabase
      .from('company_cashiers')
      .select('id')
      .eq('id', id)
      .eq('company_id', (session as any).companies.id)
      .single()
    if (!cashier) return c.json({ error: 'Caixa não encontrado' }, 404)
    const { error } = await supabase.from('company_cashiers').update(updateData).eq('id', id)
    if (error) return c.json({ error: 'Erro interno do servidor' }, 500)
    return c.json({ success: true })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.patch('/api/empresa/caixas/:id/toggle', async (c) => {
  const token = getAuthToken(c, 'company_session')
  if (!token) return c.json({ error: 'Não autorizado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: session } = await supabase
      .from('company_sessions')
      .select('*, companies!inner(id)')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .single()
    if (!session) return c.json({ error: 'Não autorizado' }, 401)
    const id = parseInt(c.req.param('id'))
    const { data: cashier } = await supabase
      .from('company_cashiers')
      .select('id, is_active')
      .eq('id', id)
      .eq('company_id', (session as any).companies.id)
      .single()
    if (!cashier) return c.json({ error: 'Caixa não encontrado' }, 404)
    const newStatus = !(cashier as any).is_active
    const { error: updErr } = await supabase
      .from('company_cashiers')
      .update({ is_active: newStatus, updated_at: new Date().toISOString() })
      .eq('id', id)
    if (updErr) return c.json({ error: 'Erro interno do servidor' }, 500)
    if (!newStatus) {
      await supabase.from('cashier_sessions').delete().eq('cashier_id', id)
    }
    return c.json({ success: true, is_active: newStatus })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.delete('/api/empresa/caixas/:id', async (c) => {
  const token = getAuthToken(c, 'company_session')
  if (!token) return c.json({ error: 'Não autorizado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: session } = await supabase
      .from('company_sessions')
      .select('*, companies!inner(id)')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .single()
    if (!session) return c.json({ error: 'Não autorizado' }, 401)
    const id = parseInt(c.req.param('id'))
    const { data: cashier } = await supabase
      .from('company_cashiers')
      .select('id')
      .eq('id', id)
      .eq('company_id', (session as any).companies.id)
      .single()
    if (!cashier) return c.json({ error: 'Caixa não encontrado' }, 404)
    const { count } = await supabase
      .from('company_purchases')
      .select('*', { count: 'exact', head: true })
      .eq('cashier_id', id)
    if (count && count > 0) return c.json({ error: 'Não é possível excluir caixa com vendas registradas. Bloqueie ao invés de excluir.' }, 400)
    await supabase.from('cashier_sessions').delete().eq('cashier_id', id)
    const { error: delErr } = await supabase.from('company_cashiers').delete().eq('id', id)
    if (delErr) return c.json({ error: 'Erro interno do servidor' }, 500)
    return c.json({ success: true })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.put('/api/empresa/cashback', async (c) => {
  const token = getAuthToken(c, 'company_session')
  if (!token) return c.json({ error: 'Não autorizado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: session } = await supabase
      .from('company_sessions')
      .select('*, companies!inner(id)')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .single()
    if (!session) return c.json({ error: 'Não autorizado' }, 401)
    const body = await c.req.json()
    const percentage = Number((body as any).cashback_percentage)
    if (!percentage || percentage < 1 || percentage > 20) return c.json({ error: 'Percentual deve estar entre 1% e 20%' }, 400)
    const { error } = await supabase
      .from('company_cashback_config')
      .update({ cashback_percentage: percentage, updated_at: new Date().toISOString() })
      .eq('company_id', (session as any).companies.id)
    if (error) return c.json({ error: 'Erro interno do servidor' }, 500)
    return c.json({ success: true })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/api/empresa/caixas', async (c) => {
  const token = getAuthToken(c, 'company_session')
  if (!token) return c.json({ error: 'Não autorizado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: session, error: sessionError } = await supabase
      .from('company_sessions')
      .select('*, companies!inner(id)')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .maybeSingle()
    if (sessionError || !session) return c.json({ error: 'Não autorizado ou sessão expirada' }, 401)
    const companyId = (session as any).companies?.id
    if (!companyId) return c.json({ error: 'Empresa não encontrada para esta sessão' }, 404)
    const { data: cashiers } = await supabase
      .from('company_cashiers')
      .select('id, name, cpf, is_active, last_access_at, created_at')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
    return c.json({ cashiers: cashiers || [] })
  } catch (e) {
    console.error('[GET_COMPANY_CAIXAS_ERROR]', e);
    return c.json({ error: 'Erro interno do servidor', details: (e as any).message }, 500)
  }
})

app.get('/api/empresa/relatorio', async (c) => {
  const token = getAuthToken(c, 'company_session')
  if (!token) return c.json({ error: 'Não autorizado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: session } = await supabase
      .from('company_sessions')
      .select('*, companies!inner(id)')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .single()
    if (!session) return c.json({ error: 'Não autorizado' }, 401)
    const { data: purchases } = await supabase
      .from('company_purchases')
      .select('id, customer_coupon, cashier_cpf, purchase_value, cashback_generated, purchase_date, purchase_time, company_cashiers(name)')
      .eq('company_id', (session as any).companies.id)
      .order('created_at', { ascending: false })
      .limit(100)
    const formatted = (purchases || []).map((p: any) => ({
      id: p.id,
      cashier_name: p.company_cashiers?.name || '',
      customer_coupon: p.customer_coupon,
      cashier_cpf: p.cashier_cpf,
      purchase_value: Number(p.purchase_value || 0),
      cashback_generated: Number(p.cashback_generated || 0),
      purchase_date: p.purchase_date,
      purchase_time: p.purchase_time,
    }))
    return c.json({ purchases: formatted })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/api/empresa/estatisticas', async (c) => {
  const token = getAuthToken(c, 'company_session')
  if (!token) return c.json({ error: 'Não autorizado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: session } = await supabase
      .from('company_sessions')
      .select('*, companies!inner(id)')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .single()
    if (!session) return c.json({ error: 'Não autorizado' }, 401)
    const companyId = (session as any).companies.id

    // Buscar estatísticas mensais (últimos registros do mês atual)
    const now = new Date()
    const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`

    const { data: monthlyRows } = await supabase
      .from('company_purchases')
      .select('purchase_value, cashback_generated')
      .eq('company_id', companyId)
      .gte('purchase_date', monthStart)

    const monthly = (monthlyRows || []).reduce((acc: any, r: any) => ({
      sales_count: acc.sales_count + 1,
      sales_value: acc.sales_value + Number(r.purchase_value || 0),
      cashback_generated: acc.cashback_generated + Number(r.cashback_generated || 0),
    }), { sales_count: 0, sales_value: 0, cashback_generated: 0 })

    // Buscar últimos registros para o total (limitado a 2000 para performance/Precisão)
    const { data: totalRows } = await supabase
      .from('company_purchases')
      .select('purchase_value, cashback_generated')
      .eq('company_id', companyId)
      .order('purchase_date', { ascending: false })
      .limit(2000)

    const total = (totalRows || []).reduce((acc: any, r: any) => ({
      sales_count: acc.sales_count + 1,
      sales_value: acc.sales_value + Number(r.purchase_value || 0),
      cashback_generated: acc.cashback_generated + Number(r.cashback_generated || 0),
    }), { sales_count: 0, sales_value: 0, cashback_generated: 0 })
    const { data: cfg } = await supabase
      .from('company_cashback_config')
      .select('cashback_percentage')
      .eq('company_id', (session as any).companies.id)
      .single()
    return c.json({ total, monthly, cashback_percentage: (cfg as any)?.cashback_percentage ?? 5.0 })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/api/empresa/dados-mensais', async (c) => {
  const token = getAuthToken(c, 'company_session')
  if (!token) return c.json({ error: 'Não autorizado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: session } = await supabase
      .from('company_sessions')
      .select('*, companies!inner(id)')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .single()
    if (!session) return c.json({ error: 'Não autorizado' }, 401)
    const startDate = new Date(); startDate.setMonth(startDate.getMonth() - 6)
    const startStr = startDate.toISOString().split('T')[0]
    const { data: rows } = await supabase
      .from('company_purchases')
      .select('purchase_date, purchase_value, cashback_generated')
      .eq('company_id', (session as any).companies.id)
      .gte('purchase_date', startStr)
      .order('purchase_date', { ascending: true })
    const agg = new Map<string, { sales_count: number; sales_value: number; cashback_generated: number }>()
    for (const row of rows || []) {
      const key = String((row as any).purchase_date).slice(0, 7)
      const curr = agg.get(key) || { sales_count: 0, sales_value: 0, cashback_generated: 0 }
      curr.sales_count += 1
      curr.sales_value += Number((row as any).purchase_value || 0)
      curr.cashback_generated += Number((row as any).cashback_generated || 0)
      agg.set(key, curr)
    }
    const monthly_data = Array.from(agg.entries()).map(([month, v]) => ({
      month: new Date(month + '-01').toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }),
      sales_count: v.sales_count,
      sales_value: v.sales_value,
      cashback_generated: v.cashback_generated,
    }))
    return c.json({ monthly_data })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})




app.get('/api/network/members', async (c) => {
  const xSession = c.req.header('x-session-token') || ''
  const cookieToken = getAuthToken(c, 'affiliate_session')
  const authHeader = c.req.header('authorization') || ''
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const token = xSession || cookieToken || bearerToken
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: sessionData } = await supabase
      .from('affiliate_sessions')
      .select('affiliate_id, affiliates!inner(id, cpf)')
      .eq('session_token', String(token))
      .gt('expires_at', new Date().toISOString())
      .eq('affiliates.is_active', true)
      .single()
    if (!sessionData) return c.json({ error: 'Sessão expirada' }, 401)
    const rootId = String((sessionData as any).affiliates.id)
    async function getLevel(sponsorId: string, level: number, maxLevel: number): Promise<any[]> {
      if (level > maxLevel) return []
      const { data: direct } = await supabase
        .from('affiliates')
        .select('id,email,cpf,created_at,last_access_at')
        .eq('sponsor_id', sponsorId)
        .eq('is_active', true)
        .order('created_at', { ascending: false })
      const rows = [] as any[]
      for (const m of direct || []) {
        const isActive = (m as any).last_access_at ? new Date((m as any).last_access_at) > new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) : false
        const { count: purchases } = await supabase
          .from('company_purchases')
          .select('id', { count: 'exact', head: true })
          .eq('customer_coupon', (m as any).cpf || '')
        rows.push({ id: String((m as any).id), email: (m as any).email, cpf: (m as any).cpf || 'N/A', level, is_active_this_month: isActive, last_purchase_date: (m as any).last_access_at || (m as any).created_at, total_purchases: purchases || 0, created_at: (m as any).created_at })
        const subs = await getLevel(String((m as any).id), level + 1, maxLevel)
        rows.push(...subs)
      }
      return rows
    }
    const members = await getLevel(rootId, 1, 10)
    return c.json(members)
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/api/network/stats', async (c) => {
  const xSession = c.req.header('x-session-token') || ''
  const cookieToken = getAuthToken(c, 'affiliate_session')
  const authHeader = c.req.header('authorization') || ''
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const token = xSession || cookieToken || bearerToken
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: sessionData } = await supabase
      .from('affiliate_sessions')
      .select('affiliate_id, affiliates!inner(id)')
      .eq('session_token', String(token))
      .gt('expires_at', new Date().toISOString())
      .eq('affiliates.is_active', true)
      .single()
    if (!sessionData) return c.json({ error: 'Sessão expirada' }, 401)
    const rootId = String((sessionData as any).affiliates.id)
    async function countLevels(sponsorId: string, level: number, maxLevel: number, acc: Record<number, number>) {
      if (level > maxLevel) return
      const { data: direct } = await supabase
        .from('affiliates')
        .select('id,last_access_at')
        .eq('sponsor_id', sponsorId)
        .eq('is_active', true)
      acc[level] = (acc[level] || 0) + (direct?.length || 0)
      for (const m of direct || []) {
        await countLevels(String((m as any).id), level + 1, maxLevel, acc)
      }
    }
    async function countActive(sponsorId: string, level: number, maxLevel: number): Promise<number> {
      if (level > maxLevel) return 0
      const { data: direct } = await supabase
        .from('affiliates')
        .select('id,last_access_at')
        .eq('sponsor_id', sponsorId)
        .eq('is_active', true)
      let active = 0
      for (const m of direct || []) {
        const isActive = (m as any).last_access_at ? new Date((m as any).last_access_at) > new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) : false
        if (isActive) active++
        active += await countActive(String((m as any).id), level + 1, maxLevel)
      }
      return active
    }
    const levelCounts: Record<number, number> = {}
    await countLevels(rootId, 1, 10, levelCounts)
    const totalActive = await countActive(rootId, 1, 10)
    const totalMembers = Object.values(levelCounts).reduce((s, n) => s + n, 0)
    return c.json({
      level1: levelCounts[1] || 0,
      level2: levelCounts[2] || 0,
      level3: levelCounts[3] || 0,
      level4: levelCounts[4] || 0,
      level5: levelCounts[5] || 0,
      level6: levelCounts[6] || 0,
      level7: levelCounts[7] || 0,
      level8: levelCounts[8] || 0,
      level9: levelCounts[9] || 0,
      level10: levelCounts[10] || 0,
      total_active: totalActive,
      total_inactive: totalMembers - totalActive,
    })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.get('/api/affiliate/network/preference', async (c) => {
  const xSession = c.req.header('x-session-token') || ''
  const cookieToken = getAuthToken(c, 'affiliate_session')
  const authHeader = c.req.header('authorization') || ''
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const token = xSession || cookieToken || bearerToken

  const trace: any = { at: new Date().toISOString() }
  if (!token) return c.json({ preference: 'auto', error: 'No token', trace })

  try {
    const supabase = createSupabase()
    const { data: sessionData } = await supabase
      .from('affiliate_sessions')
      .select('affiliate_id')
      .eq('session_token', String(token))
      .gt('expires_at', new Date().toISOString())
      .maybeSingle()

    if (!sessionData) return c.json({ preference: 'auto', error: 'Invalid session', trace })

    const affiliateId = (sessionData as any).affiliate_id
    trace.affiliate_id = affiliateId

    // Usar a mesma lógica do placement-preview por consistência total
    const pref = await getSponsorPreference(supabase, affiliateId)
    const apiPref = pref === 'automatic' ? 'auto' : pref

    trace.final = apiPref
    console.log('[API_PREFERENCE_GET] Final:', { affiliateId, apiPref })

    return c.json({
      preference: apiPref,
      preference_raw: pref,
      trace
    })
  } catch (e) {
    console.error('[API_PREFERENCE_GET] Catch:', e)
    return c.json({ preference: 'auto', error: String(e), trace })
  }
})

app.get('/api/affiliate/network/placement-preview', async (c) => {
  const xSession = c.req.header('x-session-token') || ''
  const cookieToken = getAuthToken(c, 'affiliate_session')
  const authHeader = c.req.header('authorization') || ''
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const token = xSession || cookieToken || bearerToken
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: sessionData } = await supabase
      .from('affiliate_sessions')
      .select('affiliate_id, affiliates!inner(id)')
      .eq('session_token', String(token))
      .gt('expires_at', new Date().toISOString())
      .eq('affiliates.is_active', true)
      .single()
    if (!sessionData) return c.json({ error: 'Sessão expirada' }, 401)
    const sponsorId = String((sessionData as any).affiliates.id)
    const pref = await getSponsorPreference(supabase, sponsorId as any)
    const idx = pref === 'automatic' ? null : LEG_TO_SLOT[pref as 'left' | 'center' | 'right']
    const targetParentId = await findPlacementTarget(supabase, sponsorId as any, pref)
    let slotVacant: boolean | null = null
    if (idx !== null && idx !== undefined) {
      const child = await getChildInSlot(supabase, targetParentId, idx)
      slotVacant = child === null
    }
    return c.json({ sponsorId, preference: pref, targetParentId, targetSlotIndex: idx, slotVacant })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})

app.put('/api/affiliate/network/preference', async (c) => {
  const xSession = c.req.header('x-session-token') || ''
  const cookieToken = getAuthToken(c, 'affiliate_session')
  const authHeader = c.req.header('authorization') || ''
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const token = xSession || cookieToken || bearerToken

  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const body = await c.req.json()
    const prefToSave = normalizeLegPreference(body.preference)
    const supabase = createSupabase()

    // 1. Validar Sessão
    const { data: sessionData } = await supabase
      .from('affiliate_sessions')
      .select('affiliate_id, affiliates!inner(cpf)')
      .eq('session_token', String(token))
      .gt('expires_at', new Date().toISOString())
      .maybeSingle()

    if (!sessionData) return c.json({ error: 'Sessão inválida' }, 401)

    const affiliateId = (sessionData as any).affiliate_id
    const affiliateCpf = (sessionData as any).affiliates?.cpf || ''

    // 2. Garantir Perfil (BIGINT)
    const profileId = await ensureUserProfileExists(supabase, affiliateId, affiliateCpf)
    if (!profileId) return c.json({ error: 'Perfil não encontrado' }, 500)

    // 3. Upsert
    const { error: upErr } = await supabase
      .from('user_settings')
      .upsert({
        user_id: profileId,
        leg_preference: prefToSave,
        updated_at: new Date().toISOString()
      }, { onConflict: 'user_id' })

    if (upErr) return c.json({ error: 'Erro ao salvar: ' + upErr.message }, 500)

    // 4. Double check / Verify saved value
    const { data: verify } = await supabase
      .from('user_settings')
      .select('leg_preference')
      .eq('user_id', profileId)
      .maybeSingle()

    console.log('[API_PUT_PREF] Processed:', { affiliateId, profileId, saved: prefToSave, verified: (verify as any)?.leg_preference })

    return c.json({
      success: true,
      preference: prefToSave === 'automatic' ? 'auto' : prefToSave,
      verified: (verify as any)?.leg_preference
    })
  } catch (e) {
    console.error('[API_PREFERENCE_PUT] Catch:', e)
    return c.json({ error: 'Erro interno' }, 500)
  }
})

app.get('/api/affiliate/network/tree', async (c) => {
  const xSession = c.req.header('x-session-token') || ''
  const cookieToken = getCookie(c, 'affiliate_session')
  const authHeader = c.req.header('authorization') || ''
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const token = xSession || cookieToken || bearerToken
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const supabase = createSupabase()
    const depthParam = c.req.query('max_depth')
    const maxDepth = Math.max(1, Math.min(10, parseInt(depthParam || '3')))
    const { data: sessionData } = await supabase
      .from('affiliate_sessions')
      .select('affiliate_id, affiliates!inner(id, full_name, cpf, created_at, last_access_at)')
      .eq('session_token', String(token))
      .gt('expires_at', new Date().toISOString())
      .eq('affiliates.is_active', true)
      .single()
    if (!sessionData) return c.json({ error: 'Sessão expirada' }, 401)
    const root = (sessionData as any).affiliates
    async function buildNode(affiliateId: string, level: number, affPrefetched?: any): Promise<any> {
      let aff = affPrefetched
      if (!aff) {
        const { data: affStrict } = await supabase
          .schema('public')
          .from('affiliates')
          .select('id, full_name, cpf, created_at, last_access_at, position_slot, user_id')
          .eq('id', String(affiliateId))
          .maybeSingle()
        aff = affStrict as any
        if (!aff) {
          const { data: affFlex } = await supabase
            .schema('public')
            .from('affiliates')
            .select('id, full_name, cpf, created_at, last_access_at, position_slot, user_id')
            .or(`id.eq.${String(affiliateId)},user_id.eq.${String(affiliateId)}`)
            .maybeSingle()
          aff = affFlex as any
        }
      }
      const { count: directCount } = await supabase
        .schema('public')
        .from('affiliates')
        .select('id', { count: 'exact', head: true })
        .eq('sponsor_id', String(affiliateId))
      const isActive = (aff as any)?.last_access_at ? new Date((aff as any).last_access_at) > new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) : (Number(directCount || 0) > 0)
      const node: any = {
        id: String(affiliateId),
        name: (aff as any)?.full_name || (aff as any)?.cpf || 'Afiliado',
        coupon: (aff as any)?.cpf || '',
        active: isActive,
        level,
        cpf: (aff as any)?.cpf || '',
        direct_referrals: directCount || 0,
        signup_date: (aff as any)?.created_at,
        position_slot: (aff as any)?.position_slot ?? null,
        children: [] as any[],
      }
      if (level >= maxDepth) return node
      const { data: direct } = await supabase
        .schema('public')
        .from('affiliates')
        .select('id, position_slot, created_at, full_name, last_access_at, cpf')
        .eq('sponsor_id', String(affiliateId))
        .order('created_at', { ascending: true })
      console.log('ID do Pai:', String(affiliateId), 'Filhos encontrados no DB:', direct || [])
      const childNodes = await Promise.all(
        (direct || []).map((m: any) =>
          buildNode(String(m.id), level + 1, m)
        )
      )
      node.children = childNodes

      // Ensure we explicitly return the children if requested by the frontend
      // The frontend convertToTernaryStructure expects node.children to be an array
      return node
    }
    console.log('Buscando filhos para o ID:', String(root.id))
    const { data: todosOsFilhos } = await supabase
      .schema('public')
      .from('affiliates')
      .select('*')
      .eq('sponsor_id', String(root.id))
    console.log('Resultado filhos nível 1:', (todosOsFilhos?.length || 0))
    const tree = await buildNode(String(root.id), 0, root)
    return c.json({ ...tree, raw_children_count: todosOsFilhos?.length || 0, raw_data: todosOsFilhos || [] })
  } catch (e) {
    return c.json({ error: 'Erro interno do servidor' }, 500)
  }
})


// --- SERVICE DIRECTORY ENDPOINTS ---

// 1. PUBLIC: List Categories
app.get('/api/categories', async (c) => {
  try {
    const supabase = createSupabase()
    const { data: categories, error } = await supabase
      .from('categories')
      .select('*')
      .order('name')
    if (error) return c.json({ error: error.message }, 500)
    return c.json({ categories })
  } catch (e) {
    return c.json({ error: 'Erro interno' }, 500)
  }
})

app.get('/categories', async (c) => {
  try {
    const supabase = createSupabase()
    const { data: categories, error } = await supabase
      .from('categories')
      .select('*')
      .order('name')
    if (error) return c.json({ error: error.message }, 500)
    return c.json({ categories })
  } catch (e) {
    return c.json({ error: 'Erro interno' }, 500)
  }
})

// 2. PUBLIC: Search Companies
app.get('/api/companies/public', async (c) => {
  return await handlePublicCompanies(c)
})

app.get('/companies/public', async (c) => {
  return await handlePublicCompanies(c)
})

async function handlePublicCompanies(c: any) {
  try {
    const category = c.req.query('category')
    const city = c.req.query('city')
    const search = c.req.query('search')
    const supabase = createSupabase()

    let query = supabase
      .from('companies')
      .select(`
        id, nome_fantasia, thumbnail_url, address_city, is_verified, description,
        latitude, longitude,
        company_cashback_config(cashback_percentage),
        company_categories(categories(name)),
        company_reviews(rating)
      `)
      .eq('is_active', true)

    if (city) query = query.ilike('address_city', `%${city}%`)
    if (search) query = query.ilike('nome_fantasia', `%${search}%`)
    
    if (category) {
      // Filter by category slug or ID
      const { data: catData } = await supabase
        .from('categories')
        .select('id')
        .eq('slug', category)
        .maybeSingle()
      
      if (catData) {
        const { data: relData } = await supabase
          .from('company_categories')
          .select('company_id')
          .eq('category_id', (catData as any).id)
        
        const ids = (relData || []).map((r: any) => r.company_id)
        query = query.in('id', ids)
      }
    }

    const { data: companies, error } = await query
    if (error) return c.json({ error: error.message }, 500)

    // Format output
    const formatted = (companies || []).map((co: any) => {
      const reviews = co.company_reviews || [];
      const totalReviews = reviews.length;
      const averageRating = totalReviews > 0 
        ? (reviews.reduce((acc: number, r: any) => acc + r.rating, 0) / totalReviews).toFixed(1)
        : "0.0";

      return {
        id: co.id,
        name: co.nome_fantasia,
        nome_fantasia: co.nome_fantasia, // Preserve for map
        thumbnail: co.thumbnail_url,
        thumbnail_url: co.thumbnail_url, // Preserve for map
        city: co.address_city,
        address_city: co.address_city, // Preserve for map
        latitude: co.latitude,
        longitude: co.longitude,
        is_verified: co.is_verified,
        description: co.description,
        cashback: co.company_cashback_config?.[0]?.cashback_percentage || 5,
        categories: co.company_categories?.map((cc: any) => cc.categories?.name) || [],
        company_categories: co.company_categories, // For category name in map
        rating_avg: averageRating,
        rating_count: totalReviews
      };
    })

    return c.json({ companies: formatted })
  } catch (e) {
    return c.json({ error: 'Erro interno' }, 500)
  }
}

// 3. PUBLIC: Get Company Public Profile
app.get('/api/companies/:id/public', async (c) => {
  const id = c.req.param('id')
  try {
    const supabase = createSupabase()
    const { data: company, error } = await supabase
      .from('companies')
      .select(`
        *,
        company_cashback_config(cashback_percentage),
        company_images(*),
        company_categories(categories(*)),
        company_reviews(*, user_profiles(mocha_user_id))
      `)
      .eq('id', id)
      .eq('is_active', true)
      .maybeSingle()

    if (error || !company) return c.json({ error: 'Empresa não encontrada' }, 404)

    return c.json({ company })
  } catch (e) {
    return c.json({ error: 'Erro interno' }, 500)
  }
})

// 4. COMPANY: Update Public Profile
app.put('/api/empresa/perfil-publico', async (c) => {
  const token = getAuthToken(c, 'company_session')
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const body = await c.req.json()
    const parsed = PublicProfileSchema.partial().safeParse(body)
    if (!parsed.success) return c.json({ error: 'Dados inválidos' }, 400)

    const supabase = createSupabase()
    const { data: session } = await supabase
      .from('company_sessions')
      .select('company_id')
      .eq('session_token', token)
      .gt('expires_at', new Date().toISOString())
      .single()
    if (!session) return c.json({ error: 'Sessão inválida' }, 401)

    const { error } = await supabase
      .from('companies')
      .update(parsed.data)
      .eq('id', (session as any).company_id)

    if (error) return c.json({ error: error.message }, 500)
    return c.json({ success: true })
  } catch (e) {
    return c.json({ error: 'Erro interno' }, 500)
  }
})

// 5. COMPANY: Manage Gallery
app.post('/api/empresa/galeria', async (c) => {
  const token = getAuthToken(c, 'company_session')
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const { image_url } = await c.req.json()
    const supabase = createSupabase()
    const { data: session } = await supabase
      .from('company_sessions')
      .select('company_id')
      .eq('session_token', token)
      .single()
    if (!session) return c.json({ error: 'Sessão inválida' }, 401)

    const { error } = await supabase
      .from('company_images')
      .insert({ company_id: (session as any).company_id, image_url })
    
    if (error) return c.json({ error: error.message }, 500)
    return c.json({ success: true })
  } catch (e) {
    return c.json({ error: 'Erro interno' }, 500)
  }
})

// 6. ADMIN: Manage Categories
app.post('/api/admin/categories', async (c) => {
  return await handleCategoryCreate(c)
})
app.post('/admin/categories', async (c) => {
  return await handleCategoryCreate(c)
})

async function handleCategoryCreate(c: any) {
  const token = getAuthToken(c, 'admin_session')
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const body = await c.req.json()
    const parsed = CategorySchema.safeParse(body)
    if (!parsed.success) return c.json({ error: 'Dados inválidos' }, 400)

    const supabase = createSupabase()
    const { error } = await supabase.from('categories').insert(parsed.data)
    if (error) return c.json({ error: error.message }, 500)
    return c.json({ success: true })
  } catch (e) {
    return c.json({ error: 'Erro interno' }, 500)
  }
}

app.put('/api/admin/categories/:id', async (c) => {
  return await handleCategoryUpdate(c)
})
app.put('/admin/categories/:id', async (c) => {
  return await handleCategoryUpdate(c)
})

async function handleCategoryUpdate(c: any) {
  const token = getAuthToken(c, 'admin_session')
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const id = c.req.param('id')
    const body = await c.req.json()
    const parsed = CategorySchema.safeParse(body)
    if (!parsed.success) return c.json({ error: 'Dados inválidos' }, 400)

    const supabase = createSupabase()
    const { error } = await supabase.from('categories').update(parsed.data).eq('id', id)
    if (error) return c.json({ error: error.message }, 500)
    return c.json({ success: true })
  } catch (e) { return c.json({ error: 'Erro interno' }, 500) }
}

app.delete('/api/admin/categories/:id', async (c) => {
  return await handleCategoryDelete(c)
})
app.delete('/admin/categories/:id', async (c) => {
  return await handleCategoryDelete(c)
})

async function handleCategoryDelete(c: any) {
  const token = getAuthToken(c, 'admin_session')
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const id = c.req.param('id')
    const supabase = createSupabase()
    const { error } = await supabase.from('categories').delete().eq('id', id)
    if (error) return c.json({ error: error.message }, 500)
    return c.json({ success: true })
  } catch (e) { return c.json({ error: 'Erro interno' }, 500) }
}

// --- VIDEO TUTORIALS ENDPOINTS ---

const VideoTutorialSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional().nullable(),
  video_url: z.string().min(1),
  thumbnail_url: z.string().optional().nullable(),
  order_index: z.number().int().optional().default(0),
  is_active: z.boolean().optional().default(true),
})

// 1. PUBLIC: List Active Video Tutorials
app.get('/api/video-tutorials', async (c) => {
  try {
    const supabase = createSupabase()
    const { data: tutorials, error } = await supabase
      .from('video_tutorials')
      .select('*')
      .eq('is_active', true)
      .order('order_index', { ascending: true })
      .order('created_at', { ascending: false })
    if (error) return c.json({ error: error.message }, 500)
    return c.json({ tutorials })
  } catch (e) {
    return c.json({ error: 'Erro interno' }, 500)
  }
})

app.get('/video-tutorials', async (c) => {
  try {
    const supabase = createSupabase()
    const { data: tutorials, error } = await supabase
      .from('video_tutorials')
      .select('*')
      .eq('is_active', true)
      .order('order_index', { ascending: true })
      .order('created_at', { ascending: false })
    if (error) return c.json({ error: error.message }, 500)
    return c.json({ tutorials })
  } catch (e) {
    return c.json({ error: 'Erro interno' }, 500)
  }
})

// 2. ADMIN: List All Video Tutorials (Including Inactive)
app.get('/api/admin/video-tutorials', async (c) => {
  const token = getAuthToken(c, 'admin_session')
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: tutorials, error } = await supabase
      .from('video_tutorials')
      .select('*')
      .order('order_index', { ascending: true })
      .order('created_at', { ascending: false })
    if (error) return c.json({ error: error.message }, 500)
    return c.json({ tutorials })
  } catch (e) {
    return c.json({ error: 'Erro interno' }, 500)
  }
})

app.get('/admin/video-tutorials', async (c) => {
  const token = getAuthToken(c, 'admin_session')
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const supabase = createSupabase()
    const { data: tutorials, error } = await supabase
      .from('video_tutorials')
      .select('*')
      .order('order_index', { ascending: true })
      .order('created_at', { ascending: false })
    if (error) return c.json({ error: error.message }, 500)
    return c.json({ tutorials })
  } catch (e) {
    return c.json({ error: 'Erro interno' }, 500)
  }
})

// 3. ADMIN: Create Video Tutorial
app.post('/api/admin/video-tutorials', async (c) => {
  return await handleVideoTutorialCreate(c)
})
app.post('/admin/video-tutorials', async (c) => {
  return await handleVideoTutorialCreate(c)
})

async function handleVideoTutorialCreate(c: any) {
  const token = getAuthToken(c, 'admin_session')
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const body = await c.req.json()
    const parsed = VideoTutorialSchema.safeParse(body)
    if (!parsed.success) return c.json({ error: 'Dados inválidos', details: parsed.error.format() }, 400)

    const supabase = createSupabase()
    const { data, error } = await supabase
      .from('video_tutorials')
      .insert(parsed.data)
      .select()
      .maybeSingle()
    if (error) return c.json({ error: error.message }, 500)
    return c.json({ success: true, tutorial: data })
  } catch (e) {
    return c.json({ error: 'Erro interno' }, 500)
  }
}

// 4. ADMIN: Update Video Tutorial
app.put('/api/admin/video-tutorials/:id', async (c) => {
  return await handleVideoTutorialUpdate(c)
})
app.put('/admin/video-tutorials/:id', async (c) => {
  return await handleVideoTutorialUpdate(c)
})

async function handleVideoTutorialUpdate(c: any) {
  const token = getAuthToken(c, 'admin_session')
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const id = c.req.param('id')
    const body = await c.req.json()
    const parsed = VideoTutorialSchema.safeParse(body)
    if (!parsed.success) return c.json({ error: 'Dados inválidos', details: parsed.error.format() }, 400)

    const supabase = createSupabase()
    const { data, error } = await supabase
      .from('video_tutorials')
      .update(parsed.data)
      .eq('id', id)
      .select()
      .maybeSingle()
    if (error) return c.json({ error: error.message }, 500)
    return c.json({ success: true, tutorial: data })
  } catch (e) {
    return c.json({ error: 'Erro interno' }, 500)
  }
}

// 5. ADMIN: Delete Video Tutorial
app.delete('/api/admin/video-tutorials/:id', async (c) => {
  return await handleVideoTutorialDelete(c)
})
app.delete('/admin/video-tutorials/:id', async (c) => {
  return await handleVideoTutorialDelete(c)
})

async function handleVideoTutorialDelete(c: any) {
  const token = getAuthToken(c, 'admin_session')
  if (!token) return c.json({ error: 'Não autenticado' }, 401)
  try {
    const id = c.req.param('id')
    const supabase = createSupabase()
    const { error } = await supabase
      .from('video_tutorials')
      .delete()
      .eq('id', id)
    if (error) return c.json({ error: error.message }, 500)
    return c.json({ success: true })
  } catch (e) {
    return c.json({ error: 'Erro interno' }, 500)
  }
}

app.notFound((c: any) => {
  return c.json({
    error: 'Not found by Hono Catch-all',
    version: 'v20-header-fix',
    path: c.req.path,
    method: c.req.method,
    url: c.req.url,
    info: 'If you see 401 on /me, it means the token was NOT FOUND or is INVALID in the database.'
  }, 404)
})



Deno.serve(app.fetch)
