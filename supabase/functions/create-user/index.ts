// ============================================================
//  Edge Function: create-user
//  จัดการบัญชีผู้ใช้ + แมตช์/แต้มทั้งหมดจากหน้า /adminpanel (ต้องเป็นแอดมินเท่านั้น)
// ------------------------------------------------------------
//  action ที่รองรับ (ส่งใน body):
//    { action: 'create',           email, username, password, full_name? } -> สร้างบัญชีใหม่
//    { action: 'list' }                                                    -> รายชื่อผู้ใช้ทั้งหมด
//    { action: 'reset_password',   user_id, password }                     -> รีเซ็ตรหัสผ่าน
//    { action: 'delete',           user_id }                               -> ลบบัญชี
//    { action: 'update_username',  user_id, username }                     -> เปลี่ยน/ตั้งชื่อผู้ใช้
//    { action: 'list_matches' }                                            -> ดูแมตช์และแต้มทุกโต๊ะ
//    { action: 'update_match',     match_id, patch }                       -> แก้ไขคะแนน/เฟรม/เบรก/แต้มลูกสีของแมตช์
//    { action: 'apply_points_all', settings }                              -> ใช้ค่าแต้มลูกสี/ฟาวล์/พลาดกับทุกแมตช์
// ------------------------------------------------------------
//  วิธี deploy / อัปเดต (ไม่ต้องใช้ CLI):
//  - เปิด function create-user ใน Supabase Dashboard > Edge Functions
//  - วางโค้ดใหม่ทับทั้งหมด > กด "Deploy updates"
// ============================================================

import { createClient } from 'npm:@supabase/supabase-js@2'

const supabaseAdmin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } }
)

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

async function requireAdmin(req: Request): Promise<
  { caller: { id: string } } | { error: Response }
> {
  const authHeader = req.headers.get('Authorization') ?? ''
  const token = authHeader.replace('Bearer ', '').trim()
  if (!token) {
    return { error: json({ error: 'ไม่พบ token — กรุณา Login ก่อน' }, 401) }
  }

  const { data: { user: caller }, error: userErr } = await supabaseAdmin.auth.getUser(token)
  if (userErr || !caller) {
    return { error: json({ error: 'Session ไม่ถูกต้อง — กรุณา Login ใหม่' }, 401) }
  }

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('role')
    .eq('id', caller.id)
    .maybeSingle()

  if (profile?.role !== 'admin') {
    return { error: json({ error: 'คุณไม่มีสิทธิ์ใช้งานนี้ (ต้องเป็นแอดมิน)' }, 403) }
  }

  return { caller }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405)
  }

  try {
    const auth = await requireAdmin(req)
    if ('error' in auth) return auth.error
    const caller = auth.caller

    const body = await req.json()
    const action = String(body.action ?? 'create')

    switch (action) {
      case 'create':
        return await createUser(body)
      case 'list':
        return await listUsers()
      case 'reset_password':
        return await resetPassword(body)
      case 'delete':
        return await deleteUser(caller, body)
      case 'update_username':
        return await updateUsername(body)
      case 'list_matches':
        return await listMatches()
      case 'update_match':
        return await updateMatch(body)
      case 'apply_points_all':
        return await applyPointsAll(body)
      default:
        return json({ error: 'ไม่รู้จัก action: ' + action }, 400)
    }
  } catch (e) {
    return json({ error: 'เกิดข้อผิดพลาด: ' + ((e as Error)?.message ?? String(e)) }, 500)
  }
})

// ---------- สร้างบัญชีใหม่ ----------
async function createUser(body: Record<string, unknown>) {
  const email = String(body.email ?? '').trim().toLowerCase()
  const password = String(body.password ?? '')
  const fullName = String(body.full_name ?? '').trim()
  const username = String(body.username ?? '').trim().toLowerCase()

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: 'อีเมลไม่ถูกต้อง' }, 400)
  }
  if (!/^[a-z0-9_]{2,20}$/.test(username)) {
    return json({ error: 'ชื่อผู้ใช้ต้องเป็นตัวอักษร/ตัวเลข/_(2-20 ตัว)' }, 400)
  }
  if (password.length < 6) {
    return json({ error: 'รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร' }, 400)
  }

  const { data: dup } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .ilike('username', username)
    .maybeSingle()
  if (dup) {
    return json({ error: 'ชื่อผู้ใช้นี้ถูกใช้แล้ว' }, 409)
  }

  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: fullName ? { full_name: fullName } : {},
  })

  if (error) {
    const msg = error.message ?? ''
    if (msg.toLowerCase().includes('already registered') || msg.includes('already exists')) {
      return json({ error: 'อีเมลนี้ถูกใช้งานแล้ว' }, 409)
    }
    return json({ error: msg }, 400)
  }

  const { error: profErr } = await supabaseAdmin
    .from('profiles')
    .update({ username })
    .eq('id', data.user.id)
  if (profErr) {
    return json({ error: 'สร้างบัญชีแล้วแต่ตั้งชื่อผู้ใช้ไม่สำเร็จ: ' + profErr.message }, 400)
  }

  return json({ ok: true, id: data.user.id, email: data.user.email, username }, 200)
}

// ---------- รายชื่อผู้ใช้ทั้งหมด ----------
async function listUsers() {
  let result = await supabaseAdmin.auth.admin.listUsers({
    perPage: 1000,
    sortBy: { column: 'created_at', order: 'desc' },
  })
  if (result.error) {
    result = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 })
  }
  if (result.error) {
    return json({ error: result.error.message }, 400)
  }

  const { data: profiles, error: profErr } = await supabaseAdmin
    .from('profiles')
    .select('id, role, username')
  if (profErr) {
    return json({ error: profErr.message }, 400)
  }
  const profileMap: Record<string, { role: string; username: string | null }> = {}
  for (const p of profiles ?? []) profileMap[p.id] = p

  const users = (result.data?.users ?? []).map((u: {
    id: string
    email: string | null
    user_metadata?: Record<string, unknown> | null
    created_at?: string | null
    last_sign_in_at?: string | null
  }) => ({
    id: u.id,
    email: u.email ?? '',
    name: u.user_metadata?.full_name ?? '',
    username: profileMap[u.id]?.username ?? '',
    role: profileMap[u.id]?.role ?? 'referee',
    created_at: u.created_at ?? '',
    last_sign_in_at: u.last_sign_in_at ?? '',
  }))

  return json({ users }, 200)
}

// ---------- รีเซ็ตรหัสผ่าน ----------
async function resetPassword(body: Record<string, unknown>) {
  const userId = String(body.user_id ?? '')
  const password = String(body.password ?? '')

  if (!userId) {
    return json({ error: 'ไม่พบ user_id' }, 400)
  }
  if (password.length < 6) {
    return json({ error: 'รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร' }, 400)
  }

  const { data, error } = await supabaseAdmin.auth.admin.updateUserById(userId, { password })
  if (error) {
    return json({ error: error.message }, 400)
  }

  return json({ ok: true, email: data.user.email }, 200)
}

// ---------- เปลี่ยน/ตั้งชื่อผู้ใช้ ----------
async function updateUsername(body: Record<string, unknown>) {
  const userId = String(body.user_id ?? '')
  const username = String(body.username ?? '').trim().toLowerCase()

  if (!userId) {
    return json({ error: 'ไม่พบ user_id' }, 400)
  }
  if (!/^[a-z0-9_]{2,20}$/.test(username)) {
    return json({ error: 'ชื่อผู้ใช้ต้องเป็นตัวอักษร/ตัวเลข/_(2-20 ตัว)' }, 400)
  }

  const { data: existing } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .ilike('username', username)
    .maybeSingle()
  if (existing && existing.id !== userId) {
    return json({ error: 'ชื่อผู้ใช้นี้ถูกใช้แล้ว' }, 409)
  }

  const { error } = await supabaseAdmin
    .from('profiles')
    .update({ username })
    .eq('id', userId)
  if (error) {
    return json({ error: error.message }, 400)
  }

  return json({ ok: true }, 200)
}

// ---------- ลบบัญชี ----------
async function deleteUser(caller: { id: string }, body: Record<string, unknown>) {
  const userId = String(body.user_id ?? '')

  if (!userId) {
    return json({ error: 'ไม่พบ user_id' }, 400)
  }
  if (caller.id === userId) {
    return json({ error: 'ไม่สามารถลบบัญชีตัวเองได้' }, 400)
  }

  const { error } = await supabaseAdmin.auth.admin.deleteUser(userId)
  if (error) {
    return json({ error: error.message }, 400)
  }

  return json({ ok: true }, 200)
}

// ---------- ดูแมตช์และแต้มทุกโต๊ะ ----------
async function listMatches() {
  const { data: matches, error: matchErr } = await supabaseAdmin
    .from('match_state')
    .select('*')
    .order('updated_at', { ascending: false })
  if (matchErr) {
    return json({ error: matchErr.message }, 400)
  }

  const { data: profiles } = await supabaseAdmin
    .from('profiles')
    .select('id, username, role')
  const profMap: Record<string, { username: string | null; role: string }> = {}
  for (const p of profiles ?? []) profMap[p.id] = p

  const { data: userRes } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 })
  const userMap: Record<string, { email: string; name: string }> = {}
  for (const u of userRes?.users ?? []) {
    userMap[u.id] = {
      email: u.email ?? '',
      name: String(u.user_metadata?.full_name ?? ''),
    }
  }

  const enriched = (matches ?? []).map((m) => ({
    ...m,
    owner_username: m.owner_id ? (profMap[m.owner_id]?.username ?? '') : '',
    owner_role: m.owner_id ? (profMap[m.owner_id]?.role ?? 'referee') : '',
    owner_email: m.owner_id ? (userMap[m.owner_id]?.email ?? '') : '',
    owner_name: m.owner_id ? (userMap[m.owner_id]?.name ?? '') : '',
  }))

  return json({ matches: enriched }, 200)
}

// ---------- ตรวจสอบและจัดรูป settings แต้ม ----------
function sanitizeSettings(raw: unknown) {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const mode = obj.mode === 'electric' ? 'electric' : 'competition'

  const rawBalls = (obj.ball_points && typeof obj.ball_points === 'object')
    ? (obj.ball_points as Record<string, unknown>)
    : {}
  const ball_points: Record<number, number> = {}
  for (let i = 1; i <= 7; i++) {
    const v = parseInt(String(rawBalls[i] ?? i), 10)
    if (isNaN(v) || v < 0 || v > 999) return null
    ball_points[i] = v
  }

  const miss_penalty = parseInt(String(obj.miss_penalty ?? 2), 10)
  if (isNaN(miss_penalty) || miss_penalty < 0 || miss_penalty > 999) return null

  const rawFouls = Array.isArray(obj.foul_points) ? obj.foul_points : [4, 5, 6, 7]
  const foul_points: number[] = []
  for (let i = 0; i < 4; i++) {
    const v = parseInt(String(rawFouls[i] ?? (i + 4)), 10)
    if (isNaN(v) || v < 0 || v > 999) return null
    foul_points.push(v)
  }

  return { mode, ball_points, miss_penalty, foul_points }
}

// ---------- แก้ไขคะแนน / เฟรม / เบรก / แต้มลูกสี ของแมตช์ ----------
async function updateMatch(body: Record<string, unknown>) {
  const matchId = parseInt(String(body.match_id ?? ''), 10)
  if (isNaN(matchId)) {
    return json({ error: 'ไม่พบ match_id' }, 400)
  }

  const rawPatch = (body.patch && typeof body.patch === 'object')
    ? (body.patch as Record<string, unknown>)
    : null
  if (!rawPatch) {
    return json({ error: 'ไม่พบข้อมูลที่ต้องการแก้ไข' }, 400)
  }

  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }

  if (typeof rawPatch.player1_name === 'string') {
    const n = rawPatch.player1_name.trim().slice(0, 30)
    if (n) update.player1_name = n
  }
  if (typeof rawPatch.player2_name === 'string') {
    const n = rawPatch.player2_name.trim().slice(0, 30)
    if (n) update.player2_name = n
  }

  const nonNegFields = ['player1_score', 'player2_score', 'player1_frames', 'player2_frames', 'current_break']
  for (const field of nonNegFields) {
    if (rawPatch[field] !== undefined) {
      const v = parseInt(String(rawPatch[field]), 10)
      if (isNaN(v) || v < 0) {
        return json({ error: 'ค่า ' + field + ' ต้องเป็นตัวเลขไม่ติดลบ' }, 400)
      }
      update[field] = v
    }
  }

  if (rawPatch.current_turn !== undefined) {
    const t = parseInt(String(rawPatch.current_turn), 10)
    if (t !== 1 && t !== 2) {
      return json({ error: 'current_turn ต้องเป็น 1 หรือ 2' }, 400)
    }
    update.current_turn = t
  }

  if (rawPatch.settings !== undefined) {
    const clean = sanitizeSettings(rawPatch.settings)
    if (!clean) {
      return json({ error: 'ค่าตั้งค่าแต้มไม่ถูกต้อง (กรุณากรอกตัวเลข 0-999)' }, 400)
    }
    update.settings = clean
  }

  const { data, error } = await supabaseAdmin
    .from('match_state')
    .update(update)
    .eq('id', matchId)
    .select('*')
    .single()

  if (error) {
    return json({ error: error.message }, 400)
  }

  return json({ ok: true, match: data }, 200)
}

// ---------- ใช้ตั้งค่าแต้มลูกสี / ฟาวล์ / พลาด กับทุกแมตช์พร้อมกัน ----------
async function applyPointsAll(body: Record<string, unknown>) {
  const clean = sanitizeSettings(body.settings)
  if (!clean) {
    return json({ error: 'ค่าตั้งค่าแต้มไม่ถูกต้อง (กรุณากรอกตัวเลข 0-999)' }, 400)
  }

  const { data, error } = await supabaseAdmin
    .from('match_state')
    .update({
      settings: clean,
      updated_at: new Date().toISOString(),
    })
    .not('id', 'is', null)
    .select('id')

  if (error) {
    return json({ error: error.message }, 400)
  }

  return json({ ok: true, updated_count: (data ?? []).length }, 200)
}
