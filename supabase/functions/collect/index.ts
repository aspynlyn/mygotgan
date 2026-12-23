// 단축어가 보낸 알림을 받아 inbox 에 저장하고, 읽을 수 있는 지출은 소비 기록으로 만든다.
// 요청: POST, 헤더 Authorization: Bearer <수집 키>, 본문 JSON {"text": "..."} 또는 글 그대로.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { parseNotification } from '../_shared/parse.ts'
import { matchRule } from '../_shared/rules.ts'
import { paymentNotice } from '../_shared/notice.ts'
import { periodOf } from '../../../src/lib/period.ts'

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const DUP_WINDOW_MS = 2 * 60 * 1000

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** 한국 날짜 'YYYY-MM-DD' */
const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10)

async function readText(req: Request): Promise<string> {
  const raw = await req.text()
  try {
    const body = JSON.parse(raw)
    if (typeof body?.text === 'string') return body.text
  } catch {
    // JSON 이 아니면 글 그대로 쓴다
  }
  return raw
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' })

  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return json(401, { error: 'missing token' })
  const { data: key, error: keyErr } = await sb
    .from('collect_tokens')
    .select('id, household_id, member_id')
    .eq('token_hash', await sha256(token))
    .maybeSingle()
  if (keyErr) return json(500, { error: keyErr.message })
  if (!key) return json(401, { error: 'invalid token' })

  const text = (await readText(req)).trim()
  if (!text) return json(400, { error: 'empty text' })

  await sb.from('collect_tokens').update({ last_used_at: new Date().toISOString() }).eq('id', key.id)

  const since = new Date(Date.now() - DUP_WINDOW_MS).toISOString()
  const { data: dup, error: dupErr } = await sb
    .from('inbox')
    .select('id')
    .eq('household_id', key.household_id)
    .eq('text', text)
    .gte('received_at', since)
    .limit(1)
  if (dupErr) return json(500, { error: dupErr.message })

  const base = { household_id: key.household_id, member_id: key.member_id, text }
  if (dup?.length) {
    await sb.from('inbox').insert({ ...base, status: 'duplicate' })
    return json(200, { status: 'duplicate' })
  }

  const parsed = parseNotification(text, kstToday())
  if (parsed.kind !== 'spend') {
    const status = parsed.kind === 'deposit' ? 'deposit' : parsed.kind
    const { error } = await sb.from('inbox').insert({ ...base, status })
    if (error) return json(500, { error: error.message })
    return json(200, { status })
  }

  // 자동 분류 규칙이 맞으면 카테고리를 붙이고, 없으면 미분류로 둔다.
  const { data: rules, error: rulesErr } = await sb.from('rules').select('keyword, category_id').eq('household_id', key.household_id)
  if (rulesErr) return json(500, { error: rulesErr.message })
  const rule = matchRule(parsed.memo, (rules ?? []).map((r) => ({ keyword: r.keyword as string, categoryId: r.category_id as string })))

  const { data: tx, error: txErr } = await sb
    .from('transactions')
    .insert({
      household_id: key.household_id,
      date: parsed.date,
      category_id: rule?.categoryId ?? null,
      amount: parsed.amount,
      member_id: key.member_id,
      pay_method: parsed.payMethod,
      memo: parsed.memo,
      source: 'notification',
      raw: text,
      excluded: false,
    })
    .select('id')
    .single()
  if (txErr) {
    await sb.from('inbox').insert({ ...base, status: 'unparsed' })
    return json(500, { error: txErr.message })
  }
  const { error } = await sb.from('inbox').insert({ ...base, status: 'recorded', transaction_id: tx.id })
  if (error) return json(500, { error: error.message })

  const categoryId = rule?.categoryId ?? null
  let message: string
  try {
    message = await buildNotice(key.household_id, { amount: parsed.amount, memo: parsed.memo, categoryId, date: parsed.date })
  } catch (e) {
    // 알림 문장을 못 만들어도 기록은 이미 됐으니 짧은 문장으로 대신한다.
    console.error(e)
    message = `${parsed.amount.toLocaleString('ko-KR')}원 기록했어요.`
  }
  return json(200, { status: 'recorded', amount: parsed.amount, memo: parsed.memo, categorized: !!rule, message })
})

/** 단축어가 띄울 결제 직후 알림 한 줄. 앱 홈과 같은 "오늘 쓸 돈" 계산을 쓴다. */
async function buildNotice(householdId: string, tx: { amount: number; memo: string; categoryId: string | null; date: string }) {
  const today = kstToday()
  const { data: h, error: hErr } = await sb.from('households').select('start_day').eq('id', householdId).single()
  if (hErr) throw hErr
  const p = periodOf(today, h.start_day as number)
  const [cats, buds, txs] = await Promise.all([
    sb.from('categories').select('id, name, group_key').eq('household_id', householdId),
    sb.from('budgets').select('*').eq('household_id', householdId).eq('period', p.key),
    sb.from('transactions').select('*').eq('household_id', householdId).gte('date', p.start).lte('date', p.end),
  ])
  for (const r of [cats, buds, txs]) if (r.error) throw r.error
  return paymentNotice({
    tx,
    startDay: h.start_day as number,
    today,
    categories: (cats.data ?? []).map((c) => ({ id: c.id, name: c.name, groupKey: c.group_key })),
    budgets: (buds.data ?? []).map((b) => ({ id: b.id, householdId, period: b.period, categoryId: b.category_id, memberId: b.member_id, amount: Number(b.amount) })),
    transactions: (txs.data ?? []).map((t) => ({
      id: t.id,
      householdId,
      date: t.date,
      categoryId: t.category_id,
      amount: Number(t.amount),
      memberId: t.member_id,
      payMethod: t.pay_method,
      payMemberId: t.pay_member_id,
      memo: t.memo,
      source: t.source,
      raw: t.raw,
      excluded: t.excluded,
      createdAt: t.created_at,
    })),
  })
}
