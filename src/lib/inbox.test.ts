import { describe, expect, it } from 'vitest'
import { applyTransfer, dutchCandidates, inboxOptions, mergeByDefault, moveTwin, orphanedDutch, resolveInbox, type InboxChoice } from './inbox'
import type { Account, Category, Tx } from './types'

// 3번 묶음 확인함 처리(src/lib/inbox.ts). 계약:
// - InboxChoice: 고른 처리. type 으로 가른다.
//   { type: 'expense', categoryId } 지출 / { type: 'transfer', toAccountId } 내 계좌로 옮김(커플통장도 이것) /
//   { type: 'income', categoryId } 월급·수입 / { type: 'dutch', expenseId } 더치페이 /
//   { type: 'fromMine', fromAccountId } 내 계좌에서 온 돈 / { type: 'skip' } 기록 안 함
// - resolveInbox(t, choice, ctx, learn) → { tx: Tx | null(지움), rule: { keyword, target: RuleTarget } | null }
//   learn=false 이거나 merchant 가 비면 rule 은 null. keyword 는 t.merchant.
//   나간 돈 기록 안 함은 무시 규칙(ignore). 더치페이, 내 계좌에서 온 돈, 들어온 돈 기록 안 함은 규칙을 만들지 않는다.
// - moveTwin(txs, t, choice, ctx): 같은 이동(같은 날·같은 금액)의 반대쪽 기록이 있으면 { put, remove }, 없으면 null.
// - inboxOptions(t, accounts) → { options, moveTo, couple, fromAccounts }
//   options: 'expense' | 'transfer' | 'couple' | 'skip' | 'income' | 'dutch' | 'fromMine' 를 화면 순서대로.
//   나간 돈(expense) 이체: expense, transfer, couple(숨기지 않은 couple 계좌가 있을 때만), skip / 카드: expense, skip
//   들어온 돈(income): income, dutch, fromMine(입금 계좌가 있을 때만), skip
//   moveTo: 숨기지 않은 계좌 중 출금 계좌와 couple 역할 뺀 것(sort 순). couple: 숨기지 않은 couple 계좌 중 sort 첫 계좌, 없으면 null.
//   fromAccounts: 숨기지 않은 계좌 중 입금 계좌 뺀 것(sort 순).
// - dutchCandidates(txs, deposit, ctx, startDay): 내 지출(isMySpend)이고 입금 날짜의 예산 기간 안이고 입금 날짜 이전(같은 날 포함)인 지출.
//   date 내림차순, 같은 날이면 createdAt 내림차순.
//   정리 묶음: 남은 금액 netAmounts(txs)(t) 가 입금 금액 이상인 것만(같으면 고를 수 있다).
// - applyTransfer 는 store.ts 에서 이리로 옮긴다(store 는 다시 내보낸다).

const h = 'h'
const acc = (id: string, role: Account['role'], sort: number, more: Partial<Account> = {}): Account => ({
  id, householdId: h, memberId: 'm', name: id, role, bank: '', matchText: '', balance: null, balanceAt: null, sort, archived: false, createdAt: '', ...more,
})
const nh = acc('nh', 'salary', 0)
const toss = acc('toss', 'living', 1)
const moim = acc('moim', 'couple', 2)
const park = acc('park', 'emergency', 3)
const old = acc('old', 'saving', 4, { archived: true })
const accounts = [nh, toss, moim, park, old]
const cats: Category[] = [
  { id: 'food', householdId: h, groupKey: 'living', name: '식비', sort: 0, archived: false },
  { id: 'rent', householdId: h, groupKey: 'fixed', name: '주거', sort: 0, archived: false },
  { id: 'couple', householdId: h, groupKey: 'couple', name: '커플통장', sort: 0, archived: false },
  { id: 'salary', householdId: h, groupKey: 'income', name: '월급', sort: 0, archived: false },
]
const ctx = { categories: cats, accounts }

const tx = (id: string, more: Partial<Tx> = {}): Tx => ({
  id, householdId: h, date: '2026-12-20', kind: 'expense', accountId: 'toss', toAccountId: null, categoryId: null, amount: 10000,
  merchant: '', canceledAt: null, offsetOf: null, review: false, memberId: 'm', payMethod: 'card', payMemberId: null, memo: '',
  source: 'notification', raw: null, excluded: false, createdAt: '2026-12-20T01:00:00.000Z', ...more,
})
const cu = tx('cu', { merchant: '씨유(CU)' })
const out = tx('out', { accountId: 'nh', payMethod: 'transfer', merchant: '홍길동', review: true, amount: 300000 })
const dep = tx('dep', { kind: 'income', accountId: 'toss', payMethod: 'transfer', merchant: '회사', review: true, amount: 2500000 })

describe('resolveInbox: 나간 돈', () => {
  it('지출로 고르면 카테고리를 붙이고 review 를 끈다. 자동이면 카테고리 규칙', () => {
    const r = resolveInbox(cu, { type: 'expense', categoryId: 'food' }, ctx, true)
    expect(r.tx).toMatchObject({ id: 'cu', kind: 'expense', categoryId: 'food', review: false })
    expect(r.rule).toEqual({ keyword: '씨유(CU)', target: { action: 'category', categoryId: 'food' } })
  })
  it('자동을 끄거나 가게 이름이 없으면 규칙을 만들지 않는다', () => {
    expect(resolveInbox(cu, { type: 'expense', categoryId: 'food' }, ctx, false).rule).toBeNull()
    const noName = resolveInbox({ ...cu, merchant: '' }, { type: 'expense', categoryId: 'food' }, ctx, true)
    expect(noName.tx).toMatchObject({ categoryId: 'food', review: false })
    expect(noName.rule).toBeNull()
  })
  it('내 계좌로 옮김: 이동으로 바꾸고 이동 규칙', () => {
    const r = resolveInbox(out, { type: 'transfer', toAccountId: 'toss' }, ctx, true)
    expect(r.tx).toMatchObject({ id: 'out', kind: 'transfer', accountId: 'nh', toAccountId: 'toss', categoryId: null, review: false })
    expect(r.rule).toEqual({ keyword: '홍길동', target: { action: 'transfer', toAccountId: 'toss' } })
  })
  it('커플통장: 커플 카테고리 지출로 남기고 받는 곳을 적는다', () => {
    const r = resolveInbox(out, { type: 'transfer', toAccountId: 'moim' }, ctx, true)
    expect(r.tx).toMatchObject({ kind: 'expense', categoryId: 'couple', toAccountId: 'moim', review: false })
    expect(r.rule).toEqual({ keyword: '홍길동', target: { action: 'transfer', toAccountId: 'moim' } })
  })
  it('기록 안 함: 지우고 자동이면 무시 규칙', () => {
    expect(resolveInbox(out, { type: 'skip' }, ctx, true)).toEqual({ tx: null, rule: { keyword: '홍길동', target: { action: 'ignore' } } })
    expect(resolveInbox(cu, { type: 'skip' }, ctx, true)).toEqual({ tx: null, rule: { keyword: '씨유(CU)', target: { action: 'ignore' } } })
    expect(resolveInbox(out, { type: 'skip' }, ctx, false)).toEqual({ tx: null, rule: null })
    expect(resolveInbox({ ...out, merchant: '' }, { type: 'skip' }, ctx, true)).toEqual({ tx: null, rule: null })
  })
})

describe('resolveInbox: 들어온 돈', () => {
  it('월급으로 고르면 수입 카테고리를 붙이고 자동이면 수입 규칙', () => {
    const r = resolveInbox(dep, { type: 'income', categoryId: 'salary' }, ctx, true)
    expect(r.tx).toMatchObject({ id: 'dep', kind: 'income', categoryId: 'salary', review: false })
    expect(r.rule).toEqual({ keyword: '회사', target: { action: 'category', categoryId: 'salary' } })
  })
  it('더치페이: 지출에 연결하고 규칙은 만들지 않는다', () => {
    const r = resolveInbox(dep, { type: 'dutch', expenseId: 'e1' }, ctx, true)
    expect(r.tx).toMatchObject({ kind: 'income', offsetOf: 'e1', categoryId: null, review: false })
    expect(r.rule).toBeNull()
  })
  it('내 계좌에서 온 돈: 그 계좌에서 입금 계좌로 옮긴 이동. 규칙 없음', () => {
    const r = resolveInbox(dep, { type: 'fromMine', fromAccountId: 'nh' }, ctx, true)
    expect(r.tx).toMatchObject({ kind: 'transfer', accountId: 'nh', toAccountId: 'toss', categoryId: null, review: false })
    expect(r.rule).toBeNull()
  })
  it('내 계좌에서 온 돈이 커플통장에 들어온 것이면 보낸 계좌의 커플 카테고리 지출로 남긴다', () => {
    const toMoim = { ...dep, accountId: 'moim', amount: 300000 }
    const r = resolveInbox(toMoim, { type: 'fromMine', fromAccountId: 'nh' }, ctx, true)
    expect(r.tx).toMatchObject({ kind: 'expense', accountId: 'nh', toAccountId: 'moim', categoryId: 'couple', review: false })
    expect(r.rule).toBeNull()
  })
  it('기록 안 함: 지우고 규칙 없음(내 이름 무시 규칙이 출금 이동 규칙을 덮지 않게)', () => {
    expect(resolveInbox(dep, { type: 'skip' }, ctx, true)).toEqual({ tx: null, rule: null })
  })
})

describe('inboxOptions: 고를 수 있는 처리', () => {
  it('카드 지출은 지출, 기록 안 함만', () => {
    expect(inboxOptions(cu, accounts).options).toEqual(['expense', 'skip'])
  })
  it('이체 지출은 지출, 옮김, 커플통장, 기록 안 함', () => {
    const o = inboxOptions(out, accounts)
    expect(o.options).toEqual(['expense', 'transfer', 'couple', 'skip'])
    expect(o.couple?.id).toBe('moim')
  })
  it('숨기지 않은 커플 계좌가 없으면 커플통장이 빠진다', () => {
    const noCouple = [nh, toss, park, { ...moim, archived: true }]
    const o = inboxOptions(out, noCouple)
    expect(o.options).toEqual(['expense', 'transfer', 'skip'])
    expect(o.couple).toBeNull()
  })
  it('커플 계좌가 여럿이면 sort 첫 계좌', () => {
    const moim2 = acc('moim2', 'couple', 1)
    expect(inboxOptions(out, [moim, nh, moim2, toss]).couple?.id).toBe('moim2')
  })
  it('옮길 계좌 목록에 출금 계좌, 커플 계좌, 숨긴 계좌가 없다', () => {
    expect(inboxOptions(out, accounts).moveTo.map((a) => a.id)).toEqual(['toss', 'park'])
  })
  it('입금은 월급·수입, 더치페이, 내 계좌에서 온 돈, 기록 안 함', () => {
    const o = inboxOptions(dep, accounts)
    expect(o.options).toEqual(['income', 'dutch', 'fromMine', 'skip'])
    expect(o.fromAccounts.map((a) => a.id)).toEqual(['nh', 'moim', 'park'])
  })
  it('입금 계좌를 모르면 내 계좌에서 온 돈이 빠진다', () => {
    expect(inboxOptions({ ...dep, accountId: null }, accounts).options).toEqual(['income', 'dutch', 'skip'])
  })
})

describe('dutchCandidates: 더치페이를 연결할 지출', () => {
  const deposit = tx('d', { kind: 'income', date: '2026-12-20', review: true })
  const d19 = tx('d19', { date: '2026-12-19', categoryId: 'food' })
  const d01 = tx('d01', { date: '2026-12-01', categoryId: 'food' })
  const sameA = tx('sameA', { date: '2026-12-20', categoryId: 'food', createdAt: '2026-12-20T01:00:00.000Z' })
  const sameB = tx('sameB', { date: '2026-12-20', categoryId: 'food', createdAt: '2026-12-20T05:00:00.000Z' })
  const later = tx('later', { date: '2026-12-21', categoryId: 'food' })
  const prevMonth = tx('prev', { date: '2026-11-30', categoryId: 'food' })
  const canceled = tx('canceled', { date: '2026-12-10', categoryId: 'food', canceledAt: '2026-12-11T00:00:00Z' })
  const inCouple = tx('inCouple', { date: '2026-12-10', categoryId: 'food', accountId: 'moim' })
  // 확인 전 농협 출금과 미분류 지출은 나중에 지우거나 이동으로 바뀔 수 있어 후보에서 뺀다
  const nhOut = tx('nhOut', { date: '2026-12-15', accountId: 'nh', payMethod: 'transfer', review: true })
  const uncat = tx('uncat', { date: '2026-12-15' })
  const income = tx('income', { date: '2026-12-10', kind: 'income', categoryId: 'salary' })
  const move = tx('move', { date: '2026-12-10', kind: 'transfer', accountId: 'nh', toAccountId: 'toss' })

  it('입금 기간 안, 입금 날짜까지의 내 지출을 최근 것부터', () => {
    const all = [d01, later, d19, prevMonth, canceled, inCouple, income, move, nhOut, uncat, sameA, sameB, deposit]
    expect(dutchCandidates(all, deposit, ctx, 1).map((t) => t.id)).toEqual(['sameB', 'sameA', 'd19', 'd01'])
  })
  it('예산 기간은 시작일 기준', () => {
    const d25 = tx('d25', { date: '2026-11-25', categoryId: 'food' })
    const d24 = tx('d24', { date: '2026-11-24', categoryId: 'food' })
    expect(dutchCandidates([d25, d24], deposit, ctx, 25).map((t) => t.id)).toEqual(['d25'])
  })

  // 정리 묶음 1: 남은 금액(netAmounts, 지출 - 확인한 더치페이)이 받은 돈보다 작은 지출은 후보에서 뺀다. 같으면 고를 수 있다.
  describe('남은 금액이 받은 돈 이상인 지출만', () => {
    const e1 = tx('e1', { date: '2026-12-19', categoryId: 'food', amount: 30000 })
    const d0 = tx('d0', { date: '2026-12-19', kind: 'income', offsetOf: 'e1', amount: 15000, review: false })
    const dep = (amount: number) => tx('newDep', { kind: 'income', date: '2026-12-20', review: true, amount })

    it('확인한 더치페이 15,000이 걸린 30,000 지출: 20,000은 못 고르고 15,000·10,000은 고른다', () => {
      expect(dutchCandidates([e1, d0, dep(20000)], dep(20000), ctx, 1).map((t) => t.id)).toEqual([])
      expect(dutchCandidates([e1, d0, dep(15000)], dep(15000), ctx, 1).map((t) => t.id)).toEqual(['e1'])
      expect(dutchCandidates([e1, d0, dep(10000)], dep(10000), ctx, 1).map((t) => t.id)).toEqual(['e1'])
    })
    it('확인 전이거나 취소된 더치페이는 남은 금액에서 빼지 않는다', () => {
      const pending = { ...d0, review: true }
      const canceled = { ...d0, canceledAt: '2026-12-19T05:00:00Z' }
      expect(dutchCandidates([e1, pending, dep(20000)], dep(20000), ctx, 1).map((t) => t.id)).toEqual(['e1'])
      expect(dutchCandidates([e1, canceled, dep(20000)], dep(20000), ctx, 1).map((t) => t.id)).toEqual(['e1'])
    })
    it('이미 다 연결된 지출(남은 금액 0)은 1원 입금에도 없다', () => {
      const e2 = tx('e2', { date: '2026-12-18', categoryId: 'food', amount: 20000 })
      const d2 = tx('d2', { date: '2026-12-18', kind: 'income', offsetOf: 'e2', amount: 20000 })
      expect(dutchCandidates([e1, e2, d2, dep(1)], dep(1), ctx, 1).map((t) => t.id)).toEqual(['e1'])
    })
    it('기존 조건과 정렬은 그대로(받은 돈이 작으면 지금과 같은 목록)', () => {
      const sameA = tx('sameA', { date: '2026-12-20', categoryId: 'food', createdAt: '2026-12-20T01:00:00.000Z' })
      const sameB = tx('sameB', { date: '2026-12-20', categoryId: 'food', createdAt: '2026-12-20T05:00:00.000Z' })
      const later = tx('later', { date: '2026-12-21', categoryId: 'food' })
      const uncat = tx('uncat', { date: '2026-12-15' })
      const nhOut = tx('nhOut', { date: '2026-12-15', accountId: 'nh', payMethod: 'transfer', review: true, categoryId: 'food' })
      const prev = tx('prev', { date: '2026-11-30', categoryId: 'food' })
      const all = [e1, d0, sameA, sameB, later, uncat, nhOut, prev, dep(5000)]
      expect(dutchCandidates(all, dep(5000), ctx, 1).map((t) => t.id)).toEqual(['sameB', 'sameA', 'e1'])
    })
  })
})

describe('orphanedDutch: 연결한 지출이 사라진 더치페이 입금', () => {
  const meal = tx('meal', { categoryId: 'food', amount: 40000 })
  const back = tx('back', { kind: 'income', offsetOf: 'meal', amount: 20000 })
  const salary = tx('salary', { kind: 'income', categoryId: 'salary' })
  const all = [meal, back, salary]
  it('지출을 지우면 연결을 풀고 확인 필요로 되돌린다', () => {
    expect(orphanedDutch(all, [], ['meal'])).toEqual([{ ...back, offsetOf: null, review: true }])
  })
  it('지출이 이동으로 바뀌거나 취소되면 되돌린다', () => {
    expect(orphanedDutch(all, [{ ...meal, kind: 'transfer', toAccountId: 'park', categoryId: null }], []).map((t) => t.id)).toEqual(['back'])
    expect(orphanedDutch(all, [{ ...meal, canceledAt: '2026-12-21T00:00:00Z' }], []).map((t) => t.id)).toEqual(['back'])
  })
  it('지출로 남거나 카테고리만 바뀌면 그대로', () => {
    expect(orphanedDutch(all, [{ ...meal, categoryId: 'rent' }], [])).toEqual([])
    expect(orphanedDutch(all, [], ['salary'])).toEqual([])
  })
  it('입금도 같이 지우거나 고치면 건드리지 않는다', () => {
    expect(orphanedDutch(all, [], ['meal', 'back'])).toEqual([])
    expect(orphanedDutch(all, [{ ...back, offsetOf: null, categoryId: 'salary' }], ['meal'])).toEqual([])
  })
})

describe('applyTransfer(store.ts 에서 옮김)', () => {
  it('커플통장으로 보낸 돈은 커플 카테고리 지출, 그 밖은 이동', () => {
    expect(applyTransfer(out, 'moim', accounts, cats)).toMatchObject({ kind: 'expense', categoryId: 'couple', toAccountId: 'moim', review: false })
    expect(applyTransfer(out, 'park', accounts, cats)).toMatchObject({ kind: 'transfer', categoryId: null, toAccountId: 'park', review: false })
  })
})

// 타입만 쓰는 확인(값을 만들 수 있어야 한다)
const _choices: InboxChoice[] = [
  { type: 'expense', categoryId: 'food' },
  { type: 'transfer', toAccountId: 'toss' },
  { type: 'income', categoryId: 'salary' },
  { type: 'dutch', expenseId: 'e1' },
  { type: 'fromMine', fromAccountId: 'nh' },
  { type: 'skip' },
]
void _choices

describe('moveTwin: 같은 이동이 두 번 기록되지 않게', () => {
  // 농협 → 토스로 200,000 옮긴 돈. 출금은 확인 필요 지출, 입금은 확인 전 입금으로 따로 들어왔다.
  const o = tx('o', { accountId: 'nh', payMethod: 'transfer', merchant: '나', review: true, amount: 200000 })
  const d = tx('d', { kind: 'income', accountId: 'toss', payMethod: 'transfer', merchant: '나', review: true, amount: 200000 })

  it('출금을 내 계좌로 옮긴 돈(토스)으로 고르면 토스의 같은 날·같은 금액 확인 전 입금을 지운다', () => {
    const r = moveTwin([o, d], o, { type: 'transfer', toAccountId: 'toss' }, ctx)
    expect(r?.other).toBe(d)
    expect(r?.remove).toEqual(['d'])
    expect(r?.put).toHaveLength(1)
    expect(r?.put[0]).toMatchObject({ id: 'o', kind: 'transfer', accountId: 'nh', toAccountId: 'toss', review: false })
  })
  it('금액이나 날짜가 다르거나, 다른 계좌 입금이거나, 더치페이로 연결된 입금이면 건드리지 않는다', () => {
    const choice: InboxChoice = { type: 'transfer', toAccountId: 'toss' }
    expect(moveTwin([o, { ...d, amount: 199000 }], o, choice, ctx)).toBeNull()
    expect(moveTwin([o, { ...d, date: '2026-12-21' }], o, choice, ctx)).toBeNull()
    expect(moveTwin([o, { ...d, accountId: 'park' }], o, choice, ctx)).toBeNull()
    expect(moveTwin([o, { ...d, offsetOf: 'x' }], o, choice, ctx)).toBeNull()
    expect(moveTwin([o, { ...d, review: false, categoryId: 'salary' }], o, choice, ctx)).toBeNull()
  })
  it('커플통장으로 고르면 확인 전 입금은 짝으로 잡지 않는다', () => {
    expect(moveTwin([o, { ...d, accountId: 'moim' }], o, { type: 'transfer', toAccountId: 'moim' }, ctx)).toBeNull()
  })
  it('같은 날 같은 금액을 커플통장에 두 번 보내면 두 출금이 모두 커플 지출로 남는다', () => {
    // 첫 출금을 커플통장으로 처리해 커플 지출이 있어도, 두 번째 출금은 그것을 짝으로 잡지 않는다
    const first = applyTransfer(o, 'moim', accounts, cats)
    const o2 = { ...o, id: 'o2' }
    const twin = moveTwin([first, o2], o2, { type: 'transfer', toAccountId: 'moim' }, ctx)
    expect(twin).toBeNull()
    expect(mergeByDefault(twin)).toBe(false)
    const second = resolveInbox(o2, { type: 'transfer', toAccountId: 'moim' }, ctx, false).tx!
    const after = [first, second]
    expect(after.map((x) => x.id)).toEqual(['o', 'o2'])
    expect(after.every((x) => x.kind === 'expense' && x.toAccountId === 'moim' && x.categoryId === 'couple')).toBe(true)
  })
  it('출금을 먼저 커플통장으로 처리했으면 입금을 내 계좌에서 온 돈으로 고를 때 짝으로 보여 주되 기본값은 꺼 둔다', () => {
    const dm = { ...d, accountId: 'moim' }
    const coupleOut = applyTransfer(o, 'moim', accounts, cats)
    const b = moveTwin([coupleOut, dm], dm, { type: 'fromMine', fromAccountId: 'nh' }, ctx)
    expect(b).toEqual({ other: coupleOut, put: [], remove: ['d'] })
    expect(mergeByDefault(b)).toBe(false)
  })
  it('입금을 먼저 내 계좌에서 온 돈으로 처리해 이동이 있으면, 출금을 옮긴 돈으로 고를 때 출금만 지운다', () => {
    const moved = { ...d, kind: 'transfer' as const, accountId: 'nh', toAccountId: 'toss', review: false }
    expect(moveTwin([moved, o], o, { type: 'transfer', toAccountId: 'toss' }, ctx)).toEqual({ other: moved, put: [], remove: ['o'] })
    // 다른 계좌로 고르거나 금액이 다르면 그 이동과 상관없다
    expect(moveTwin([moved, o], o, { type: 'transfer', toAccountId: 'park' }, ctx)).toBeNull()
    expect(moveTwin([{ ...moved, amount: 1 }, o], o, { type: 'transfer', toAccountId: 'toss' }, ctx)).toBeNull()
  })
  it('입금을 내 계좌에서 온 돈으로 고를 때 보낸 계좌에 같은 이동이 있으면 입금만 지운다', () => {
    const moved = { ...o, kind: 'transfer' as const, toAccountId: 'toss', review: false }
    expect(moveTwin([moved, d], d, { type: 'fromMine', fromAccountId: 'nh' }, ctx)).toEqual({ other: moved, put: [], remove: ['d'] })
  })
  it('보낸 계좌에 확인 필요 출금이 있으면 그 출금을 이동으로 바꾸고 입금을 지운다', () => {
    const r = moveTwin([o, d], d, { type: 'fromMine', fromAccountId: 'nh' }, ctx)
    expect(r?.other).toBe(o)
    expect(r?.remove).toEqual(['d'])
    expect(r?.put[0]).toMatchObject({ id: 'o', kind: 'transfer', accountId: 'nh', toAccountId: 'toss', categoryId: null, review: false })
  })
  it('다른 계좌에서 고르거나, 다른 곳으로 간 이동이거나, 카드 지출이면 짝이 아니다', () => {
    expect(moveTwin([o, d], d, { type: 'fromMine', fromAccountId: 'park' }, ctx)).toBeNull()
    const elsewhere = { ...o, kind: 'transfer' as const, toAccountId: 'park', review: false }
    expect(moveTwin([elsewhere, d], d, { type: 'fromMine', fromAccountId: 'nh' }, ctx)).toBeNull()
    expect(moveTwin([{ ...o, payMethod: 'card' }, d], d, { type: 'fromMine', fromAccountId: 'nh' }, ctx)).toBeNull()
    expect(moveTwin([{ ...o, canceledAt: '2026-12-20T02:00:00.000Z' }, d], d, { type: 'fromMine', fromAccountId: 'nh' }, ctx)).toBeNull()
  })
  it('같은 날 같은 금액을 두 번 옮기면 두 번째 출금은 앞서 만든 이동이 아니라 남은 입금과 짝을 짓는다', () => {
    const choice: InboxChoice = { type: 'transfer', toAccountId: 'toss' }
    const o2 = { ...o, id: 'o2' }
    const d2 = { ...d, id: 'd2' }
    // 첫 번째: o 와 d 가 짝이 되어 o 는 이동, d 는 지워짐
    const first = moveTwin([o, d, o2, d2], o, choice, ctx)!
    expect(first.remove).toEqual(['d'])
    const after = [first.put[0], o2, d2]
    // 두 번째: 이동 o 가 있어도 확인 전 입금 d2 를 먼저 잡아 이동이 두 건 남는다
    const second = moveTwin(after, o2, choice, ctx)!
    expect(second.remove).toEqual(['d2'])
    expect(second.put[0]).toMatchObject({ id: 'o2', kind: 'transfer', toAccountId: 'toss' })
    const final = [...after.filter((x) => !second.remove.includes(x.id) && x.id !== 'o2'), ...second.put]
    expect(final.filter((x) => x.kind === 'transfer').map((x) => x.id).sort()).toEqual(['o', 'o2'])
  })
  it('입금 쪽도 같은 날 같은 금액이 두 번이면 앞서 만든 이동보다 남은 확인 필요 출금을 먼저 짝으로 잡는다', () => {
    const moved = { ...o, kind: 'transfer' as const, toAccountId: 'toss', review: false }
    const o2 = { ...o, id: 'o2' }
    const r = moveTwin([moved, o2, d], d, { type: 'fromMine', fromAccountId: 'nh' }, ctx)
    expect(r?.remove).toEqual(['d'])
    expect(r?.put[0]).toMatchObject({ id: 'o2', kind: 'transfer', toAccountId: 'toss' })
  })
  it('다른 처리(지출, 월급, 기록 안 함)는 짝을 보지 않는다', () => {
    expect(moveTwin([o, d], o, { type: 'expense', categoryId: 'food' }, ctx)).toBeNull()
    expect(moveTwin([o, d], d, { type: 'income', categoryId: 'salary' }, ctx)).toBeNull()
    expect(moveTwin([o, d], d, { type: 'skip' }, ctx)).toBeNull()
  })
})

describe('mergeByDefault: 하나만 남기기 토글의 처음 값', () => {
  const o = tx('o', { accountId: 'nh', payMethod: 'transfer', merchant: '나', review: true, amount: 300000 })
  const d = tx('d', { kind: 'income', accountId: 'toss', payMethod: 'transfer', merchant: '나', review: true, amount: 300000 })

  it('반대쪽이 이미 기록한 이동이면 켠다(그대로 확인해도 같은 이동이 두 건 생기지 않게)', () => {
    // 출금을 먼저 토스로 옮긴 돈으로 처리했고, 남은 토스 입금을 농협에서 온 돈으로 처리하는 경우
    const moved = { ...o, kind: 'transfer' as const, toAccountId: 'toss', review: false }
    expect(mergeByDefault(moveTwin([moved, d], d, { type: 'fromMine', fromAccountId: 'nh' }, ctx))).toBe(true)
    const movedIn = { ...d, kind: 'transfer' as const, accountId: 'nh', toAccountId: 'toss', review: false }
    expect(mergeByDefault(moveTwin([movedIn, o], o, { type: 'transfer', toAccountId: 'toss' }, ctx))).toBe(true)
  })
  it('확인 전 입금과 확인 필요 출금끼리는 남의 돈일 수 있어 끈다', () => {
    expect(mergeByDefault(moveTwin([o, d], o, { type: 'transfer', toAccountId: 'toss' }, ctx))).toBe(false)
    expect(mergeByDefault(moveTwin([o, d], d, { type: 'fromMine', fromAccountId: 'nh' }, ctx))).toBe(false)
  })
  it('반대쪽이 없으면 끈다', () => {
    expect(mergeByDefault(null)).toBe(false)
  })
})
