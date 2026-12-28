// 설정의 "시험 알림 보내기". 로그인한 본인의 기기들로 푸시를 보내고 결과를 돌려준다.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { sendPush } from '../collect/push.ts'

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json(405, { error: 'POST only' })
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  const { data: u, error: uErr } = await sb.auth.getUser(jwt)
  if (uErr || !u.user) return json(401, { error: 'not signed in' })
  const { data: m, error: mErr } = await sb.from('members').select('id, household_id').eq('user_id', u.user.id).maybeSingle()
  if (mErr) return json(500, { error: mErr.message })
  if (!m) return json(404, { error: 'no household' })
  const results = await sendPush(sb, m.household_id as string, m.id as string, { title: '마이곳간', body: '시험 알림이에요.', url: '/#/settings' })
  return json(200, { results })
})
