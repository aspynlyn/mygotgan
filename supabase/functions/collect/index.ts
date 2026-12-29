// 단축어가 보낸 알림을 받아 inbox 에 저장하고, 계좌와 종류를 가려 거래로 기록한다.
// 요청: POST, 헤더 Authorization: Bearer <수집 키>, 본문 JSON {"text": "..."} 또는 글 그대로.
// 바로 분류: 같은 키로 본문 JSON {"classify": {"transactionId": "...", "categoryId": "..."}}. 수집함에는 남기지 않는다.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { fetchAll } from '../../../src/lib/paging.ts'
import { kstDate, periodOf } from '../../../src/lib/period.ts'
import type { Account, AccountRole, Budget, Category, Tx } from '../../../src/lib/types.ts'
import { alertFallbackRole, pickAccount, pickDepositAccount, pickMoimAccount } from '../_shared/accounts.ts'
import { alreadyMessage, classifyChoices, classifyMessage, pickClassifyCategory, sameShopPending } from '../_shared/classify.ts'
import { balanceOverwriteFilter, MERGE_WINDOW_MS, pickMergeTarget, planDeposit, requestClock, sameSender, withAlertBalance } from '../_shared/collect.ts'
import { normalizeMerchant } from '../_shared/merchant.ts'
import { paymentNotice } from '../_shared/notice.ts'
import { depositReviewMessage, pushUrl } from '../_shared/push.ts'
import { sendPush } from './push.ts'
import { parseNotification } from '../_shared/parse.ts'
import { canReplaceRule, matchRule, ruleForDirection } from '../_shared/rules.ts'

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const DUP_WINDOW_MS = 2 * 60 * 1000

type Row = Record<string, unknown>
const json = (status: number, body: Row) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** 바로 분류 요청 본문. 값 모양은 받은 뒤에 확인한다 */
type ClassifyBody = { transactionId?: unknown; categoryId?: unknown }

/** 본문을 한 번만 읽는다. classify 가 있으면 바로 분류 요청, 아니면 알림 글 */
async function readBody(req: Request): Promise<{ text: string; classify: ClassifyBody | null }> {
  const raw = await req.text()
  try {
    const body = JSON.parse(raw)
    if (body && typeof body === 'object' && 'classify' in body) {
      const c = body.classify
      return { text: '', classify: c && typeof c === 'object' ? (c as ClassifyBody) : {} }
    }
    if (typeof body?.text === 'string') return { text: body.text, classify: null }
  } catch {
    // JSON 이 아니면 글 그대로 쓴다
  }
  return { text: raw, classify: null }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const toAccount = (r: Row): Account => ({
  id: r.id as string,
  householdId: r.household_id as string,
  memberId: r.member_id as string,
  name: r.name as string,
  role: r.role as Account['role'],
  bank: r.bank as string,
  matchText: r.match_text as string,
  balance: r.balance === null ? null : Number(r.balance),
  balanceAt: r.balance_at as string | null,
  sort: r.sort as number,
  archived: r.archived as boolean,
  createdAt: r.created_at as string,
})
const toTx = (r: Row): Tx => ({
  id: r.id as string,
  householdId: r.household_id as string,
  date: r.date as string,
  kind: r.kind as Tx['kind'],
  accountId: r.account_id as string | null,
  toAccountId: r.to_account_id as string | null,
  categoryId: r.category_id as string | null,
  amount: Number(r.amount),
  merchant: r.merchant as string,
  canceledAt: r.canceled_at as string | null,
  offsetOf: r.offset_of as string | null,
  review: r.review as boolean,
  memberId: r.member_id as string,
  payMethod: r.pay_method as Tx['payMethod'],
  payMemberId: r.pay_member_id as string | null,
  memo: r.memo as string,
  source: r.source as string,
  raw: r.raw as string | null,
  excluded: r.excluded as boolean,
  createdAt: r.created_at as string,
})
const toCategory = (r: Row): Category => ({
  id: r.id as string,
  householdId: r.household_id as string,
  groupKey: r.group_key as Category['groupKey'],
  name: r.name as string,
  sort: r.sort as number,
  archived: r.archived as boolean,
})
const toBudget = (r: Row): Budget => ({
  id: r.id as string,
  householdId: r.household_id as string,
  period: r.period as string,
  categoryId: r.category_id as string | null,
  accountId: r.account_id as string | null,
  memberId: r.member_id as string,
  amount: Number(r.amount),
})

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' })
  // 이 요청의 시각과 한국 날짜는 여기서 한 번만 정한다(거래 날짜, 잔액 시각, 기간 계산이 같은 날을 보게)
  const nowMs = Date.now()
  const clock = requestClock(nowMs)

  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return json(401, { error: 'missing token' })
  const { data: key, error: keyErr } = await sb
    .from('collect_tokens')
    .select('id, household_id, member_id')
    .eq('token_hash', await sha256(token))
    .maybeSingle()
  if (keyErr) return json(500, { error: keyErr.message })
  if (!key) return json(401, { error: 'invalid token' })
  const hid = key.household_id as string

  const body = await readBody(req)
  if (body.classify) {
    await sb.from('collect_tokens').update({ last_used_at: clock.at }).eq('id', key.id)
    try {
      return await classify(body.classify)
    } catch (e) {
      console.error(e)
      return json(500, { error: e instanceof Error ? e.message : String(e), message: '분류하지 못했어요. 앱에서 골라 주세요.' })
    }
  }

  const text = body.text.trim()
  if (!text) return json(400, { error: 'empty text' })

  await sb.from('collect_tokens').update({ last_used_at: clock.at }).eq('id', key.id)

  // received_at 은 이 요청 시각(잔액 시각과 같은 값)으로 넣는다
  const inbox = async (status: string, transactionId: string | null = null) => {
    const { error } = await sb
      .from('inbox')
      .insert({ household_id: hid, member_id: key.member_id, text, status, transaction_id: transactionId, received_at: clock.at })
    if (error) throw error
  }

  // 기록 결과를 마이곳간 앱 알림(웹 푸시)으로도 보낸다. 응답 뒤에 보내면 함수가 먼저 끝나 푸시가 사라질 수 있어서
  // 응답 전에 보내고, 단축어가 오래 기다리지 않게 3초까지만 기다린다. 실패해도 기록에는 영향이 없다.
  const notify = async (body: string, url: string) => {
    try {
      await Promise.race([sendPush(sb, hid, key.member_id as string, { title: body, body: '', url }), new Promise((r) => setTimeout(r, 3000))])
    } catch (e) {
      console.error('notify failed', e)
    }
  }

  try {
    const since = new Date(nowMs - DUP_WINDOW_MS).toISOString()
    const { data: dup, error: dupErr } = await sb.from('inbox').select('id').eq('household_id', hid).eq('text', text).gte('received_at', since).limit(1)
    if (dupErr) throw dupErr
    if (dup?.length) {
      await inbox('duplicate')
      return json(200, { status: 'duplicate' })
    }

    const today = clock.today
    const parsed = parseNotification(text, today)
    if (parsed.kind === 'ignored' || parsed.kind === 'unparsed') {
      await inbox(parsed.kind)
      return json(200, { status: parsed.kind })
    }

    const [accRes, catRes, ruleRes] = await Promise.all([
      sb.from('accounts').select('*').eq('household_id', hid),
      sb.from('categories').select('*').eq('household_id', hid),
      sb.from('rules').select('keyword, action, category_id, to_account_id').eq('household_id', hid),
    ])
    for (const r of [accRes, catRes, ruleRes]) if (r.error) throw r.error
    let accounts = (accRes.data ?? []).map(toAccount)
    const categories = (catRes.data ?? []).map(toCategory)
    const groups = new Map(categories.map((c) => [c.id, c.groupKey]))
    const rules = (ruleRes.data ?? []).map((r) => ({
      keyword: r.keyword as string,
      action: r.action as 'category' | 'transfer' | 'ignore',
      categoryId: r.category_id as string | null,
      toAccountId: r.to_account_id as string | null,
    }))

    // 모임통장 알림톡은 찍힌 통장 이름으로, 카드 결제는 카드 이름만 보고 고른다. 알림 전체를 보면 가게·상대 이름이나
    // 알림톡 제목('체크카드 국내 결제')에 잘못 걸린다.
    const depositTo = parsed.kind === 'bank' && parsed.target ? pickDepositAccount(accounts, parsed.target) : null
    const { account, guessed: accountGuessed } = parsed.kind === 'bank' && parsed.account
      ? { account: pickMoimAccount(accounts, parsed.account), guessed: false }
      : depositTo
      // 토스 입금의 받는 통장 글로 계좌가 정해지면 짐작이 아니다(내 토스뱅크 통장 = 생활비)
      ? { account: depositTo, guessed: false }
      : pickAccount(
        accounts,
        parsed.bank,
        parsed.kind === 'card' ? parsed.card : text,
        alertFallbackRole(parsed.bank, parsed.kind === 'card'),
        parsed.kind === 'card',
      )
    if (account && parsed.balance !== null) {
      // 저장된 잔액 시각이 이 요청보다 오래됐을 때만 바꾼다. 늦게 끝난 옛 요청이 최신 잔액을 덮지 않게.
      const { error: balErr } = await sb
        .from('accounts')
        .update({ balance: parsed.balance, balance_at: clock.at })
        .eq('id', account.id)
        .or(balanceOverwriteFilter(clock.at))
      if (balErr) console.error(balErr)
      // 저장 결과와 상관없이 결제 직후 알림은 이 알림에서 읽은 잔액으로 계산한다
      accounts = withAlertBalance(accounts, account.id, parsed.balance, clock.at)
    }

    // 카드 결제 취소: 같은 계좌·금액·가게로 31일 안에 알림 기록한 결제에 취소 표시
    if (parsed.kind === 'card' && parsed.cancel) {
      const merchant = normalizeMerchant(parsed.merchant)
      let q = sb
        .from('transactions')
        .select('id')
        .eq('household_id', hid)
        .eq('source', 'notification')
        .eq('kind', 'expense')
        .eq('pay_method', 'card')
        .eq('amount', parsed.amount)
        .eq('merchant', merchant)
        .is('canceled_at', null)
        .gte('date', kstDate(new Date(nowMs - 31 * 86400 * 1000).toISOString()))
        .order('created_at', { ascending: false })
        .limit(1)
      if (account) q = q.eq('account_id', account.id)
      const { data: hit, error } = await q
      if (error) throw error
      if (!hit?.length) {
        await inbox('unparsed')
        const message = `${won(parsed.amount)}(${merchant}) 취소 알림을 받았는데 취소할 결제를 못 찾았어요.`
        await notify(message, '/#/records')
        return json(200, { status: 'unparsed', message })
      }
      const { error: upErr } = await sb.from('transactions').update({ canceled_at: clock.at }).eq('id', hit[0].id)
      if (upErr) throw upErr
      // 이 결제에 더치페이로 연결한 입금은 연결을 풀고 확인함으로 되돌린다(받은 돈이 어느 합계에도 안 잡히고 사라지지 않게)
      const { error: dutchErr } = await sb
        .from('transactions')
        .update({ offset_of: null, review: true })
        .eq('household_id', hid)
        .eq('offset_of', hit[0].id)
      if (dutchErr) console.error('dutch unlink failed', dutchErr)
      await inbox('canceled', hit[0].id as string)
      const message = `${won(parsed.amount)}(${merchant}) 결제가 취소돼서 합계에서 뺐어요.`
      await notify(message, '/')
      return json(200, { status: 'canceled', message })
    }

    // 입금: 같은 금액의 내 계좌 이동 반대편이면 먼저 합친다. 짝이 없을 때만 규칙(수입)을 본다.
    // 규칙에 안 걸린 생활비·월급 계좌 입금은 확인 필요 수입으로 기록하고 확인함에서 처리한다.
    if (parsed.kind === 'bank' && parsed.direction === 'in') {
      let pair: { id: string } | null = null
      // 같은 금액·계좌·30분 안의 아직 안 합친 이동은 있는데 보낸 곳 이름만 안 맞은 경우
      let nearPair = false
      if (account) {
        const { data: pairs, error } = await sb
          .from('transactions')
          .select('id, created_at, merchant, account_id')
          .eq('household_id', hid)
          .eq('kind', 'transfer')
          .eq('to_account_id', account.id)
          .eq('amount', parsed.amount)
          .gte('created_at', new Date(nowMs - MERGE_WINDOW_MS).toISOString())
        if (error) throw error
        if (pairs?.length) {
          // 수집할 때 이동 규칙으로 기록한 이동(inbox 'recorded')만 합친다. 앱 확인함에서 이동으로 바꾼 기록은 합친 표시가
          // 남지 않아서, 자동으로 합치면 남이 보낸 같은 금액 입금까지 사라질 수 있다. 그런 입금은 확인함에서 사람이 합친다.
          // 이미 다른 입금 알림이 합쳐진 이동(inbox 'merged')도 빼고 고른다(같은 금액 이동이 30분 안에 두 번 일어날 때).
          const { data: marks, error: markErr } = await sb
            .from('inbox')
            .select('transaction_id, status')
            .eq('household_id', hid)
            .in('status', ['recorded', 'merged'])
            .in('transaction_id', pairs.map((r) => r.id as string))
          if (markErr) throw markErr
          const idsWith = (status: string) => new Set((marks ?? []).filter((r) => r.status === status).map((r) => r.transaction_id as string))
          const recorded = idsWith('recorded')
          const merged = idsWith('merged')
          // 보낸 곳이 이동의 받는 곳(내 이름)이나 보낸 계좌 이름과 맞을 때만 짝으로 본다. 남이 보낸 같은 금액 입금을 합치지 않게.
          const sender = normalizeMerchant(parsed.counterparty)
          const fromName = (id: unknown) => accounts.find((a) => a.id === id)?.name ?? ''
          pair = pickMergeTarget(
            pairs
              .filter((r) => recorded.has(r.id as string) && sameSender(sender, [(r.merchant as string) ?? '', fromName(r.account_id)]))
              .map((r) => ({ id: r.id as string, createdAt: r.created_at as string })),
            merged,
          )
          nearPair = !pair && pairs.some((r) => recorded.has(r.id as string) && !merged.has(r.id as string))
        }
      }
      // 입금에는 수입 카테고리 규칙만 쓴다(무시 규칙은 나간 돈에만). 저장된 이름(정리한 이름)으로 만든 규칙도 걸리게 정리한 이름부터 맞춘다.
      // 이름만 안 맞은 이동이 있으면 수입 규칙을 쓰지 않고 확인함으로 보낸다(이동과 수입으로 두 번 잡히지 않게).
      const rule = nearPair ? null : ruleForDirection(matchRule(normalizeMerchant(parsed.counterparty), rules) ?? matchRule(parsed.counterparty, rules), 'in', groups)
      const plan = planDeposit({
        hasPair: !!pair,
        rule: rule ? 'income' : null,
        role: account?.role ?? null,
        // 기본 계좌 그대로면 토스 생활비통장과 커플통장이 구분 글 없이 겹쳐서 커플통장 입금도 생활비로 잡힌다. 짐작이면 수집함에만 남긴다.
        accountGuessed,
      })
      if (plan === 'merged') {
        await inbox('merged', pair!.id)
        return json(200, { status: 'merged' })
      }
      if (plan === 'income') {
        const tx = await insertTx({
          kind: 'income', account_id: account?.id ?? null, category_id: rule!.categoryId, amount: parsed.amount, date: parsed.date,
          merchant: normalizeMerchant(parsed.counterparty), pay_method: 'transfer',
        })
        await inbox('recorded', tx.id)
        const message = `수입 ${won(parsed.amount)} 기록했어요.`
        await notify(message, '/')
        return json(200, { status: 'recorded', message })
      }
      if (plan === 'review') {
        // 월급인지 더치페이인지 내 계좌에서 온 돈인지는 확인함에서 고른다. 확인 전에는 어떤 합계에도 넣지 않는다(calc.ts).
        const tx = await insertTx({
          kind: 'income', account_id: account?.id ?? null, category_id: null, amount: parsed.amount, date: parsed.date,
          merchant: normalizeMerchant(parsed.counterparty), pay_method: 'transfer', review: true,
        })
        await inbox('review', tx.id)
        // 확인함에서 골라야 하는 입금이라 알림으로 알려 준다(누르면 확인함)
        const message = depositReviewMessage(parsed.amount, normalizeMerchant(parsed.counterparty))
        await notify(message, '/#/records?inbox=1')
        return json(200, { status: 'review', message })
      }
      await inbox('deposit')
      return json(200, { status: 'deposit' })
    }

    // 여기부터 돈이 나간 알림: 카드 결제 또는 계좌 출금
    const counterparty = parsed.kind === 'card' ? parsed.merchant : parsed.counterparty
    const merchant = normalizeMerchant(counterparty)
    // 수입 카테고리 규칙은 출금에 쓰지 않는다(지출에 수입 카테고리가 붙지 않게)
    const rule = ruleForDirection(matchRule(merchant, rules) ?? matchRule(counterparty, rules), 'out', groups)
    if (rule?.action === 'ignore') {
      await inbox('ignored')
      return json(200, { status: 'ignored' })
    }

    const row: Row = {
      kind: 'expense',
      account_id: account?.id ?? null,
      category_id: null,
      amount: parsed.amount,
      date: parsed.date,
      merchant,
      pay_method: parsed.kind === 'card' ? 'card' : 'transfer',
      review: false,
    }
    // 이동 규칙은 계좌 출금에만 쓴다. 키워드가 부분 일치라 카드 결제(예: '카카오T택시')에 걸려 지출이 이동으로 빠지지 않게 한다.
    // 받는 계좌가 보낸 계좌와 같아도 이동으로 바꾸지 않는다.
    const to = rule?.action === 'transfer' && parsed.kind === 'bank'
      ? accounts.find((a) => a.id === rule.toAccountId && a.id !== account?.id)
      : undefined
    if (to) {
      // 커플통장으로 보낸 돈은 넣는 순간 내 지출(커플 카테고리), 그 밖의 내 계좌로 보낸 돈은 이동
      row.to_account_id = to.id
      if (to.role === 'couple') row.category_id = categories.find((c) => c.groupKey === 'couple' && !c.archived)?.id ?? null
      else row.kind = 'transfer'
    } else if (rule?.action === 'category') {
      row.category_id = rule.categoryId
    } else if (parsed.kind === 'bank' && account?.role !== 'couple') {
      // 처음 보는 받는 곳으로 나간 계좌 출금은 지출인지 내 계좌 이동인지 사람이 골라야 한다.
      // 커플통장에서 나간 돈은 별도 장부라 확인함에 올리지 않고 커플통장 지출로 둔다.
      row.review = true
    }

    // 이동 규칙으로 정한 이동인데 받는 계좌의 입금 알림이 먼저 와서 확인 전 입금으로 기록됐으면 그 입금을 지운다
    // (입금 쪽에서 이동을 찾아 합치는 것과 같은 짝, 순서만 반대). 확인 필요 출금은 짝을 찾지 않고 확인함에서 고른다.
    // 입금의 보낸 곳이 이 출금의 받는 곳(내 이름)이나 보낸 계좌 이름과 맞을 때만 짝으로 본다.
    let twinId: string | null = null
    if (row.kind === 'transfer') {
      const { data: deps, error } = await sb
        .from('transactions')
        .select('id, merchant')
        .eq('household_id', hid)
        .eq('kind', 'income')
        .eq('review', true)
        .is('offset_of', null)
        .is('canceled_at', null)
        .eq('account_id', row.to_account_id as string)
        .eq('amount', parsed.amount)
        .gte('created_at', new Date(nowMs - MERGE_WINDOW_MS).toISOString())
        .order('created_at', { ascending: true })
      if (error) throw error
      const twin = (deps ?? []).find((d) => sameSender((d.merchant as string) ?? '', [merchant, account?.name ?? '']))
      if (twin) twinId = twin.id as string
    }

    const tx = await insertTx(row)
    await inbox(row.review ? 'review' : 'recorded', tx.id)
    if (twinId) {
      // 지우기 전에 앞선 입금 알림 줄을 이 이동에 합친 것으로 바꾼다. 안 바꾸면 이 이동이 합친 기록 없는 이동으로 남아
      // 30분 안에 같은 계좌로 같은 금액의 다른 입금이 오면 그 입금을 이 이동의 짝으로 합쳐 버린다.
      // (거래를 지우면 inbox.transaction_id 는 on delete set null 로 끊기니 지우기 전에 바꾼다)
      const { error: mergeErr } = await sb
        .from('inbox')
        .update({ status: 'merged', transaction_id: tx.id })
        .eq('household_id', hid)
        .eq('status', 'review')
        .eq('transaction_id', twinId)
      if (mergeErr) console.error(mergeErr)
      const { error: delErr } = await sb.from('transactions').delete().eq('id', twinId).eq('household_id', hid).eq('review', true)
      if (delErr) console.error(delErr)
    }

    let message: string
    try {
      message = await buildNotice(hid, tx, accounts, categories, today)
    } catch (e) {
      // 알림 문장을 못 만들어도 기록은 이미 됐으니 짧은 문장으로 대신한다.
      console.error(e)
      message = `${won(parsed.amount)} 기록했어요.`
    }
    const res: Row = { status: row.review ? 'review' : 'recorded', kind: tx.kind, amount: tx.amount, merchant, categorized: !!tx.categoryId, message }
    // 미분류 카드 결제면 단축어가 바로 고를 수 있게 거래 id 와 생활비 카테고리(이름 → id)를 준다. 커플통장 안에서 쓴 돈은 뺀다.
    if (parsed.kind === 'card' && tx.kind === 'expense' && !tx.categoryId && account?.role !== 'couple') {
      const choices = classifyChoices(categories)
      if (Object.keys(choices).length) {
        res.transactionId = tx.id
        res.choices = choices
      }
    }
    await notify(message, pushUrl({ review: !!row.review, expense: tx.kind === 'expense', categorized: !!tx.categoryId, inCouple: account?.role === 'couple' }))
    return json(200, res)
  } catch (e) {
    console.error(e)
    return json(500, { error: e instanceof Error ? e.message : String(e) })
  }

  /**
   * 결제 직후 바로 분류. 이 키의 가계부에서 카테고리 없는 지출만 바꾼다(앱에서 먼저 고친 기록은 덮지 않는다).
   * 다른 가계부의 거래는 찾지 못한 것으로 답한다. 가게 이름이 있으면 그 가게로 규칙을 저장한다.
   */
  async function classify(c: ClassifyBody): Promise<Response> {
    const { transactionId, categoryId } = c
    if (typeof transactionId !== 'string' || typeof categoryId !== 'string') {
      return json(400, { error: 'transactionId and categoryId required', message: '분류할 기록과 카테고리를 보내 주세요.' })
    }
    if (!UUID.test(transactionId)) return json(404, { error: 'not found', message: '기록을 찾지 못했어요.' })

    // categoryId 자리에 id 대신 메뉴에서 고른 이름이 와도 받는다(pickClassifyCategory)
    const { data: catRows, error: catErr } = await sb.from('categories').select('*').eq('household_id', hid)
    if (catErr) throw catErr
    const cat = pickClassifyCategory((catRows ?? []).map(toCategory), categoryId)
    if (!cat) return json(400, { error: 'bad category', message: '고를 수 없는 카테고리예요.' })

    const { data: done, error: upErr } = await sb
      .from('transactions')
      .update({ category_id: cat.id, review: false })
      .eq('id', transactionId)
      .eq('household_id', hid)
      .eq('kind', 'expense')
      .is('category_id', null)
      .is('canceled_at', null)
      .select('id, merchant')
    if (upErr) throw upErr
    if (!done?.length) {
      const { data: found, error: findErr } = await sb
        .from('transactions')
        .select('id, category_id, canceled_at, kind')
        .eq('id', transactionId)
        .eq('household_id', hid)
        .maybeSingle()
      if (findErr) throw findErr
      if (!found) return json(404, { error: 'not found', message: '기록을 찾지 못했어요.' })
      const reason = alreadyMessage({
        categoryId: found.category_id as string | null,
        canceledAt: found.canceled_at as string | null,
        kind: found.kind as string,
      })
      return json(200, { status: 'already', message: reason })
    }

    const merchant = ((done[0].merchant as string | null) ?? '').trim()
    let ruleSaved = false
    if (merchant) {
      // 같은 키워드에 반대쪽 규칙(수입 규칙)이 있으면 덮지 않는다(canReplaceRule). 같은 쪽이면 바꾸고, 없으면 만든다.
      const groups = new Map((catRows ?? []).map(toCategory).map((x) => [x.id, x.groupKey]))
      const next = { keyword: merchant, action: 'category' as const, categoryId: cat.id }
      const { data: had, error: hadErr } = await sb
        .from('rules')
        .select('id, action, category_id')
        .eq('household_id', hid)
        .eq('keyword', merchant)
        .maybeSingle()
      // 규칙을 못 저장해도 분류는 됐으니 문장에서 규칙 이야기만 뺀다
      if (hadErr) console.error(hadErr)
      else if (!had) {
        const { error } = await sb.from('rules').insert({ household_id: hid, keyword: merchant, action: 'category', category_id: cat.id, to_account_id: null })
        if (error) console.error(error)
        else ruleSaved = true
      } else if (canReplaceRule({ keyword: merchant, action: had.action, categoryId: had.category_id }, next, groups)) {
        const { error } = await sb
          .from('rules')
          .update({ action: 'category', category_id: cat.id, to_account_id: null })
          .eq('id', had.id)
          .eq('household_id', hid)
        if (error) console.error(error)
        else ruleSaved = true
      }
    }
    // 규칙을 저장했으면 같은 가게의 확인함 지출에도 같은 카테고리를 넣는다(앱 확인함의 같은 곳 같이 처리와 같은 규칙).
    // 반대쪽 규칙이라 저장하지 않았으면 다른 기록은 건드리지 않는다. 같은 가게 처리가 실패해도 이 기록은 분류됐으니 건수만 0으로 둔다.
    let others = 0
    if (ruleSaved) {
      try {
        others = await classifySameShop(merchant, cat.id)
      } catch (e) {
        console.error('same shop classify failed', e)
      }
    }
    return json(200, { status: 'classified', message: classifyMessage(cat.name, merchant, ruleSaved, others) })
  }

  /** 같은 가게의 카테고리 없는 확인함 지출에 이 카테고리를 넣고 바꾼 건수를 돌려준다. 앱에서 먼저 고친 기록은 덮지 않는다. */
  async function classifySameShop(keyword: string, categoryId: string): Promise<number> {
    const [accRes, ruleRes, rows] = await Promise.all([
      sb.from('accounts').select('id, role').eq('household_id', hid),
      sb.from('rules').select('keyword').eq('household_id', hid),
      fetchAll<Row>((from, to) =>
        sb
          .from('transactions')
          .select('*')
          .eq('household_id', hid)
          .eq('kind', 'expense')
          .is('category_id', null)
          .is('canceled_at', null)
          .order('id')
          .range(from, to),
      ),
    ])
    if (accRes.error) throw accRes.error
    if (ruleRes.error) throw ruleRes.error
    const roles = new Map((accRes.data ?? []).map((a) => [a.id as string, a.role as AccountRole]))
    const rules = (ruleRes.data ?? []).map((r) => ({ keyword: r.keyword as string }))
    const ids = sameShopPending(rows.map(toTx), roles, rules, keyword).map((t) => t.id)
    if (!ids.length) return 0
    const { data, error } = await sb
      .from('transactions')
      .update({ category_id: categoryId, review: false })
      .in('id', ids)
      .eq('household_id', hid)
      .is('category_id', null)
      .is('canceled_at', null)
      .select('id')
    if (error) throw error
    return data?.length ?? 0
  }

  // created_at 은 이 요청 시각으로 넣는다(입금 알림을 합칠 이동을 30분 안에서 찾을 때 쓴다)
  async function insertTx(r: Row): Promise<Tx> {
    const { data, error } = await sb
      .from('transactions')
      .insert({ household_id: hid, member_id: key!.member_id, source: 'notification', raw: text, memo: '', excluded: false, created_at: clock.at, ...r })
      .select('*')
      .single()
    if (error) throw error
    return toTx(data)
  }
})

/**
 * 단축어가 띄울 결제 직후 알림 한 줄. 앱 홈과 같은 "오늘 쓸 돈" 계산을 쓴다.
 * accounts 는 이 알림에서 읽은 잔액을 넣은 목록, today 는 이 요청의 한국 날짜다.
 */
async function buildNotice(hid: string, tx: Tx, accounts: Account[], categories: Category[], today: string) {
  const { data: h, error: hErr } = await sb.from('households').select('start_day').eq('id', hid).single()
  if (hErr) throw hErr
  const startDay = h.start_day as number
  const p = periodOf(today, startDay)
  const [buds, txs] = await Promise.all([
    sb.from('budgets').select('*').eq('household_id', hid).eq('period', p.key),
    // 한 번에 1,000건까지만 오니 id 순으로 끝까지 나눠 받는다
    fetchAll<Row>((from, to) =>
      sb
        .from('transactions')
        .select('*')
        .eq('household_id', hid)
        .gte('date', p.start)
        .lte('date', p.end)
        .order('id')
        .range(from, to),
    ),
  ])
  if (buds.error) throw buds.error
  return paymentNotice({
    tx,
    startDay,
    today,
    categories,
    accounts,
    budgets: (buds.data ?? []).map(toBudget),
    transactions: txs.map(toTx),
  })
}
