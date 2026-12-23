import { createClient } from 'npm:@supabase/supabase-js@2'

const supabaseUrl = Deno.env.get('SUPABASE_URL')!
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!

const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const authClient = createClient(supabaseUrl, anonKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const body = await req.json()
    const action = String(body.action ?? '')

    if (action === 'login') return await login(body)
    if (action === 'get_match') return await getMatch(body)
    return json({ error: 'Unknown action' }, 400)
  } catch {
    return json({ error: 'Request failed' }, 400)
  }
})

async function login(body: Record<string, unknown>) {
  const username = String(body.username ?? '').trim().toLowerCase()
  const password = String(body.password ?? '')

  if (!/^[a-z0-9_]{2,20}$/.test(username) || !password) {
    return json({ error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' }, 401)
  }

  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('id')
    .eq('username', username)
    .maybeSingle()
  if (profileError || !profile) return json({ error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' }, 401)

  const { data: userResult, error: userError } = await admin.auth.admin.getUserById(profile.id)
  const email = userResult.user?.email
  if (userError || !email) return json({ error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' }, 401)

  const { data, error } = await authClient.auth.signInWithPassword({ email, password })
  if (error || !data.session) return json({ error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' }, 401)

  return json({
    session: {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    },
  })
}

async function getMatch(body: Record<string, unknown>) {
  const matchCode = String(body.match_code ?? '').trim().toUpperCase()
  if (!/^[A-HJ-NP-Z2-9]{16}$/.test(matchCode)) {
    return json({ error: 'รหัสแมตช์ไม่ถูกต้อง' }, 400)
  }

  const { data, error } = await admin
    .from('match_state')
    .select('player1_name, player2_name, player1_score, player2_score, player1_frames, player2_frames, current_turn, current_break, theme')
    .eq('match_code', matchCode)
    .maybeSingle()

  if (error) return json({ error: 'อ่านข้อมูลแมตช์ไม่สำเร็จ' }, 500)
  return json({ match: data })
}
