import { describe, expect, it } from 'vitest'
import * as calc from './calc'
import {
  assetAccounts,
  BALANCE_STALE_DAYS,
  countedUntil,
  coupleLedger,
  dailyAllowance,
  groupOf,
  inPeriod,
  isMyIncome,
  isMySpend,
  netAmounts,
  periodSummary,
  roleOf,
  spendGroupOf,
  yearSummary,
  estimatedBalance,
  FREQUENT_DAYS,
  FREQUENT_LIMIT,
  frequentItems,
  isEventCategory,
  isManualBalance,
  keptToAccount,
  lastPeriodSameRange,
  livingAnalysis,
  livingBudget,
  livingByCategory,
  merchantRanking,
  netWorth,
  rankByMerchant,
  savedIn,
  spentByCategory,
  spentByDate,
  yearlyEvents,
} from './calc'
import { resolveInbox } from './inbox'
import { kstDate, periodByKey, periodOf, shiftKey } from './period'
import type { Account, Budget, Category, Tx } from './types'

describe('예산 기간', () => {
  it('시작일 1일은 달력 한 달', () => {
    const p = periodOf('2026-12-16', 1)
    expect(p).toMatchObject({ key: '2026-12', start: '2026-12-01', end: '2026-12-31', days: 31 })
  })
  it('시작일 25일: 12/25~1/24 는 다음 달 키', () => {
    expect(periodOf('2026-12-25', 25)).toMatchObject({ key: '2027-01', start: '2026-12-25', end: '2027-01-24' })
    expect(periodOf('2026-12-24', 25)).toMatchObject({ key: '2026-12', start: '2026-11-25', end: '2026-12-24' })
    expect(periodOf('2027-01-24', 25).key).toBe('2027-01')
  })
  it('시작일 10일: 1/10~2/9 는 시작하는 달 키', () => {
    expect(periodOf('2027-01-09', 10)).toMatchObject({ key: '2026-12', start: '2026-12-10', end: '2027-01-09' })
    expect(periodOf('2027-01-10', 10)).toMatchObject({ key: '2027-01', start: '2027-01-10', end: '2027-02-09' })
  })
  it('키로 만든 기간과 날짜로 찾은 기간이 같다', () => {
    for (const sd of [1, 10, 15, 16, 20, 25, 28]) {
      let key = '2026-01'
      for (let i = 0; i < 30; i++) {
        const p = periodByKey(key, sd)
        expect(periodOf(p.start, sd).key).toBe(key)
        expect(periodOf(p.end, sd).key).toBe(key)
        expect(p.days).toBeGreaterThanOrEqual(28)
        expect(p.days).toBeLessThanOrEqual(31)
        key = shiftKey(key, 1)
      }
    }
  })
})

// 공통 도구
const h = 'h'
const cats: Category[] = [
  { id: 'food', householdId: h, groupKey: 'living', name: '식비', sort: 0, archived: false },
  { id: 'cafe', householdId: h, groupKey: 'living', name: '카페·간식', sort: 0, archived: false },
  { id: 'rent', householdId: h, groupKey: 'fixed', name: '주거', sort: 0, archived: false },
  { id: 'couple', householdId: h, groupKey: 'couple', name: '커플통장', sort: 0, archived: false },
]
const acc = (id: string, role: Account['role'], balance: number | null = null, balanceAt: string | null = null): Account => ({
  id, householdId: h, memberId: 'm', name: id, role, bank: '', matchText: '', balance, balanceAt, sort: 0, archived: false, createdAt: '',
})
const accounts = [acc('nh', 'salary'), acc('toss', 'living'), acc('moim', 'couple'), acc('park', 'emergency')]
const ctx = { categories: cats, accounts }
/** toss 계좌에 잔액을 넣은 ctx */
const withToss = (balance: number | null, balanceAt: string | null) => ({
  categories: cats,
  accounts: [acc('nh', 'salary'), acc('toss', 'living', balance, balanceAt), acc('moim', 'couple'), acc('park', 'emergency')],
})
const budgets: Budget[] = [
  { id: 'b1', householdId: h, period: '2026-12', categoryId: 'food', accountId: null, memberId: 'm', amount: 310000 },
  { id: 'b2', householdId: h, period: '2026-12', categoryId: 'rent', accountId: null, memberId: 'm', amount: 600000 },
]
const baseTx = (date: string, categoryId: string | null, amount: number, more: Partial<Tx> = {}): Tx => ({
  id: date + categoryId + amount + JSON.stringify(more),
  householdId: h,
  date,
  kind: 'expense',
  accountId: 'toss',
  toAccountId: null,
  categoryId,
  amount,
  merchant: '',
  canceledAt: null,
  offsetOf: null,
  review: false,
  memberId: 'm',
  payMethod: 'card',
  payMemberId: 'm',
  memo: '',
  source: 'manual',
  raw: null,
  excluded: false,
  createdAt: '',
  ...more,
})
const tx = baseTx

describe('오늘 쓸 돈', () => {
  const p = periodByKey('2026-12', 1)

  it('아무것도 안 썼으면 예산을 남은 날로 나눈다', () => {
    const a = dailyAllowance([], ctx, budgets, p, '2026-12-01')
    expect(a).toMatchObject({ budget: 310000, budgetSource: 'category', daysLeft: 31, perDay: 10000, todayLeft: 10000 })
  })
  it('어제까지 쓴 돈으로 하루치를 다시 나누고, 오늘 쓴 돈을 뺀다', () => {
    const txs = [tx('2026-12-10', 'food', 90000), tx('2026-12-16', 'food', 4000)]
    const a = dailyAllowance(txs, ctx, budgets, p, '2026-12-16')
    // (310000 - 90000) / 16일 = 13750
    expect(a).toMatchObject({ daysLeft: 16, perDay: 13750, spentToday: 4000, todayLeft: 9750, left: 216000 })
  })
  it('고정비와 예산 제외 건은 세지 않는다', () => {
    const txs = [tx('2026-12-05', 'rent', 600000, { accountId: 'nh' }), tx('2026-12-06', 'food', 200000, { excluded: true })]
    expect(dailyAllowance(txs, ctx, budgets, p, '2026-12-16').spent).toBe(0)
  })
  it('예산을 넘기면 하루치는 0, 오늘 남은 돈은 음수', () => {
    const txs = [tx('2026-12-10', 'food', 400000), tx('2026-12-16', 'food', 5000)]
    expect(dailyAllowance(txs, ctx, budgets, p, '2026-12-16')).toMatchObject({ perDay: 0, todayLeft: -5000, left: -95000 })
  })
  it('지난 기간은 남은 날이 0', () => {
    expect(dailyAllowance([], ctx, budgets, p, '2027-01-03')).toMatchObject({ state: 'after', daysLeft: 0 })
  })
  it('취소된 결제는 세지 않는다', () => {
    const txs = [tx('2026-12-10', 'food', 9000, { canceledAt: '2026-12-11T00:00:00Z' })]
    expect(dailyAllowance(txs, ctx, budgets, p, '2026-12-16').spent).toBe(0)
  })
  it('카테고리 없이 생활비 계좌에서 나간 돈은 생활비로 센다', () => {
    const txs = [tx('2026-12-10', null, 7000)]
    expect(dailyAllowance(txs, ctx, budgets, p, '2026-12-16').spent).toBe(7000)
  })
  it('커플통장 안에서 쓴 돈은 내 지출이 아니다', () => {
    const txs = [tx('2026-12-10', 'food', 30000, { accountId: 'moim' })]
    expect(dailyAllowance(txs, ctx, budgets, p, '2026-12-16').spent).toBe(0)
    expect(spentByCategory(txs, ctx, p, '2026-12-16').size).toBe(0)
  })
  it('더치페이로 받은 돈은 그 지출에서 뺀다', () => {
    const meal = tx('2026-12-10', 'food', 40000)
    const back = tx('2026-12-11', null, 20000, { kind: 'income', offsetOf: meal.id })
    expect(dailyAllowance([meal, back], ctx, budgets, p, '2026-12-16').spent).toBe(20000)
  })
  it('예산을 안 세웠으면 이번 달 생활비 계좌로 넣은 돈이 예산', () => {
    const moved = tx('2026-12-01', null, 800000, { kind: 'transfer', accountId: 'nh', toAccountId: 'toss' })
    expect(livingBudget([moved], [], ctx, p)).toEqual({ amount: 800000, source: 'transfer' })
  })
  it('생활비 계좌 예산을 직접 정하면 그 값이 우선', () => {
    const direct: Budget = { id: 'b3', householdId: h, period: '2026-12', categoryId: null, accountId: 'toss', memberId: 'm', amount: 500000 }
    expect(livingBudget([], [...budgets, direct], ctx, p)).toEqual({ amount: 500000, source: 'account' })
  })
  it('비상금·적금·투자 계좌로 옮긴 돈은 저축', () => {
    const txs = [
      tx('2026-12-02', null, 300000, { kind: 'transfer', accountId: 'nh', toAccountId: 'park' }),
      tx('2026-12-02', null, 800000, { kind: 'transfer', accountId: 'nh', toAccountId: 'toss' }),
    ]
    expect(savedIn(txs, accounts, p)).toBe(300000)
  })
})

describe('한국 날짜', () => {
  it('UTC 시각을 한국 날짜로 바꾼다', () => {
    expect(kstDate('2026-12-24T14:00:00Z')).toBe('2026-12-24')
    expect(kstDate('2026-12-24T15:30:00Z')).toBe('2026-12-25')
    expect(kstDate('2026-12-25T00:30:00+09:00')).toBe('2026-12-25')
  })
})

// ── 생활비 잔액 기준 오늘 쓸 돈(단순화) ──
// 계약(dailyAllowance):
// - 생활비 남은 돈(left, balanceNow) = 생활비 계좌(role living, 숨기지 않음)들의 저장된 잔액 합 그대로.
// - 하루치(perDay) = floor((잔액 합 + 오늘 생활비 계좌에서 나간 생활비) / 오늘 포함 남은 날)
// - 오늘 쓸 돈(todayLeft) = 하루치 - 오늘 쓴 생활비 전체(현금, 다른 계좌 포함)
// - 오늘 쓴 생활비: isLivingSpend, 예산 제외 빼고, 취소 빼고, 더치페이 차감, 날짜가 오늘.
//   잔액에 더하는 건 그중 생활비 계좌에서 나간 것(현금 아님)만.
// - 기록 시각(createdAt), 출처(알림/손 입력), 잔액 시각과의 비교는 쓰지 않는다.
// - 예산 기준으로 바꾸는 경우(reason): 'no-account' 생활비 계좌 없음, 'no-balance' 잔액이 하나라도 없음,
//   'old' 잔액 한국 날짜가 3일 넘게 지남, 'before-period' 이번 기간 시작 전, 'future' 오늘보다 뒤(시계 오류), 'inactive' 기간 밖.
describe('생활비 잔액으로 오늘 쓸 돈', () => {
  const p = periodByKey('2026-12', 1)
  const today = '2026-12-22' // 오늘 포함 남은 날 10일
  const at = '2026-12-22T03:00:00Z' // 한국 12-22 12:00
  const card = (amount: number, more: Partial<Tx> = {}) => tx(today, 'food', amount, { source: 'notification', ...more })

  it('예시: 잔액 95,500, 오늘 토스 생활비 4,500 → 하루치 10,000, 오늘 쓸 돈 5,500', () => {
    const c = withToss(95500, at)
    const txs = [card(4500)]
    expect(dailyAllowance(txs, c, budgets, p, today)).toMatchObject({
      mode: 'balance', reason: 'ok', state: 'active', daysLeft: 10,
      perDay: 10000, spentToday: 4500, todayLeft: 5500, left: 95500, balanceNow: 95500, balanceAt: at,
    })
  })

  it('현금 생활비는 잔액에 더하지 않고 오늘 쓴 돈에서만 뺀다', () => {
    const c = withToss(95500, at)
    // 손으로 적은 현금 기록에도 기본 계좌(toss)가 붙는다. 현금이라 토스 잔액과는 상관없다.
    const cash = tx(today, 'food', 3000, { payMethod: 'cash', source: 'manual' })
    expect(dailyAllowance([card(4500), cash], c, budgets, p, today)).toMatchObject({
      mode: 'balance', perDay: 10000, spentToday: 7500, todayLeft: 2500, left: 95500,
    })
  })

  it('다른 계좌에서 낸 생활비도 잔액에 더하지 않고 오늘 쓴 돈에서만 뺀다', () => {
    const c = withToss(95500, at)
    const other = tx(today, 'food', 3000, { accountId: 'nh', source: 'notification' })
    expect(dailyAllowance([card(4500), other], c, budgets, p, today)).toMatchObject({
      mode: 'balance', perDay: 10000, spentToday: 7500, todayLeft: 2500, left: 95500,
    })
  })

  it('하루치는 내림', () => {
    const c = withToss(99999, at)
    expect(dailyAllowance([], c, budgets, p, today)).toMatchObject({ mode: 'balance', perDay: 9999, todayLeft: 9999, left: 99999 })
  })

  it('예산을 안 세웠어도 잔액이 있으면 잔액으로 계산한다', () => {
    const c = withToss(95500, at)
    expect(dailyAllowance([card(4500)], c, [], p, today)).toMatchObject({
      mode: 'balance', budget: 0, perDay: 10000, todayLeft: 5500, left: 95500,
    })
  })

  it('기록 시각과 출처(알림/손 입력)는 결과를 바꾸지 않는다', () => {
    const c = withToss(95500, at)
    const variants: Partial<Tx>[] = [
      { source: 'notification', createdAt: '2026-12-22T01:00:00Z' }, // 잔액 전
      { source: 'notification', createdAt: at }, // 같은 요청
      { source: 'notification', createdAt: '2026-12-22T03:01:00Z' }, // 잔액 1분 뒤
      { source: 'notification', createdAt: '2026-12-22T05:00:00Z' }, // 잔액 2시간 뒤
      { source: 'manual', createdAt: '2026-12-22T01:00:00Z' },
      { source: 'manual', createdAt: '2026-12-22T05:00:00Z' },
      { source: 'manual', createdAt: '' },
    ]
    for (const v of variants) {
      expect(dailyAllowance([card(4500, v)], c, budgets, p, today)).toMatchObject({
        mode: 'balance', perDay: 10000, spentToday: 4500, todayLeft: 5500, left: 95500,
      })
    }
  })

  it('오늘 들어온 돈(이동, 수입)은 따로 더하지 않는다. 잔액에 들어 있으면 그만큼만 반영된다', () => {
    const c = withToss(395000, at)
    const txs = [
      tx(today, null, 300000, { kind: 'transfer', accountId: 'nh', toAccountId: 'toss', source: 'notification', createdAt: '2026-12-22T05:00:00Z' }),
      tx(today, null, 20000, { kind: 'income', accountId: 'toss', source: 'notification', createdAt: '2026-12-22T05:00:00Z' }),
    ]
    expect(dailyAllowance(txs, c, budgets, p, today)).toMatchObject({ mode: 'balance', perDay: 39500, spentToday: 0, todayLeft: 39500, left: 395000 })
  })

  it('오늘 더치페이로 받은 돈은 오늘 쓴 돈에서 빼고, 잔액에 더하는 몫도 뺀 금액으로 센다', () => {
    const c = withToss(85000, at)
    const meal = card(30000)
    const back = tx(today, null, 15000, { kind: 'income', accountId: 'toss', offsetOf: meal.id, source: 'notification' })
    // (85,000 + 15,000) / 10 = 10,000, 오늘 15,000 → -5,000
    expect(dailyAllowance([meal, back], c, budgets, p, today)).toMatchObject({
      mode: 'balance', perDay: 10000, spentToday: 15000, todayLeft: -5000, left: 85000,
    })
  })

  it('예산 제외, 취소된 오늘 지출은 잔액에 더하지도 오늘 쓴 돈에 넣지도 않는다', () => {
    const c = withToss(180000, at)
    const txs = [card(20000, { excluded: true }), card(10000, { canceledAt: '2026-12-22T04:00:00Z' })]
    expect(dailyAllowance(txs, c, budgets, p, today)).toMatchObject({ mode: 'balance', perDay: 18000, spentToday: 0, todayLeft: 18000, left: 180000 })
  })

  it('고정비, 커플통장 안 지출은 생활비가 아니라 잔액에 더하지 않는다', () => {
    const c = withToss(100000, at)
    const txs = [
      tx(today, 'rent', 50000, { accountId: 'toss', source: 'notification' }),
      tx(today, 'food', 30000, { accountId: 'moim', source: 'notification' }),
    ]
    expect(dailyAllowance(txs, c, budgets, p, today)).toMatchObject({ mode: 'balance', perDay: 10000, spentToday: 0, todayLeft: 10000 })
  })

  it('어제까지 쓴 돈은 잔액에서 이미 빠졌다. 이번 달 쓴 생활비(spent)에는 그대로 들어간다', () => {
    const c = withToss(95500, at)
    const txs = [tx('2026-12-21', 'food', 50000, { source: 'notification' }), card(4500)]
    expect(dailyAllowance(txs, c, budgets, p, today)).toMatchObject({
      mode: 'balance', spent: 54500, perDay: 10000, spentToday: 4500, todayLeft: 5500, left: 95500,
    })
  })

  it('오늘보다 뒤 날짜 기록은 쓴 돈, 잔액 더하기 어디에도 넣지 않는다', () => {
    const c = withToss(100000, at)
    const txs = [tx('2026-12-25', 'food', 30000, { source: 'notification', createdAt: '2026-12-22T05:00:00Z' })]
    expect(dailyAllowance(txs, c, budgets, p, today)).toMatchObject({ mode: 'balance', spent: 0, perDay: 10000, spentToday: 0, todayLeft: 10000, left: 100000 })
  })

  it('생활비 계좌가 2개면 잔액을 합한다. 둘 사이에 옮긴 돈은 상관없다', () => {
    const c = {
      categories: cats,
      accounts: [acc('nh', 'salary'), acc('toss1', 'living', 60000, '2026-12-22T01:00:00Z'), acc('toss2', 'living', 35500, at)],
    }
    const txs = [
      tx(today, null, 20000, { kind: 'transfer', accountId: 'toss1', toAccountId: 'toss2', source: 'notification' }),
      tx(today, 'food', 4500, { accountId: 'toss2', source: 'notification' }),
    ]
    expect(dailyAllowance(txs, c, budgets, p, today)).toMatchObject({
      mode: 'balance', perDay: 10000, spentToday: 4500, todayLeft: 5500, left: 95500, balanceNow: 95500, balanceAt: at,
    })
  })

  it('숨긴 생활비 계좌는 잔액 합에 넣지 않고, 잔액이 없어도 잔액 기준을 막지 않는다', () => {
    const hidden = { ...acc('old', 'living', 500000, '2026-12-01T00:00:00Z'), archived: true }
    const c = { categories: cats, accounts: [acc('nh', 'salary'), acc('toss', 'living', 95500, at), hidden] }
    expect(dailyAllowance([card(4500)], c, budgets, p, today)).toMatchObject({ mode: 'balance', reason: 'ok', left: 95500, todayLeft: 5500 })
    const hiddenNull = { ...acc('old', 'living'), archived: true }
    const c2 = { categories: cats, accounts: [acc('nh', 'salary'), acc('toss', 'living', 95500, at), hiddenNull] }
    expect(dailyAllowance([card(4500)], c2, budgets, p, today)).toMatchObject({ mode: 'balance', reason: 'ok', left: 95500 })
  })

  describe('잔액을 안 쓰고 예산으로 계산하는 경우', () => {
    // 예산 기준 값: 생활비 예산 310,000 / 10일 = 31,000
    const budgetMode = { mode: 'budget', perDay: 31000, todayLeft: 31000, left: 310000, balanceNow: null }

    it('생활비 계좌가 없음', () => {
      const c = { categories: cats, accounts: [acc('nh', 'salary', 500000, at), acc('moim', 'couple'), acc('park', 'emergency')] }
      expect(dailyAllowance([], c, budgets, p, today)).toMatchObject({ ...budgetMode, reason: 'no-account' })
    })

    it('잔액이 없음', () => {
      expect(dailyAllowance([], withToss(null, null), budgets, p, today)).toMatchObject({ ...budgetMode, reason: 'no-balance' })
    })

    it('생활비 계좌 중 하나라도 잔액이 없음', () => {
      const c = { categories: cats, accounts: [acc('nh', 'salary'), acc('toss1', 'living', 100000, at), acc('toss2', 'living')] }
      expect(dailyAllowance([], c, budgets, p, today)).toMatchObject({ ...budgetMode, reason: 'no-balance' })
    })

    it('잔액 한국 날짜가 3일 넘게 지남(3일까지는 잔액 기준)', () => {
      expect(BALANCE_STALE_DAYS).toBe(3)
      expect(dailyAllowance([], withToss(100000, '2026-12-18T05:00:00Z'), budgets, p, today)).toMatchObject({ ...budgetMode, reason: 'old' })
      expect(dailyAllowance([], withToss(100000, '2026-12-19T05:00:00Z'), budgets, p, today)).toMatchObject({ mode: 'balance', reason: 'ok', left: 100000 })
      // UTC 로는 12-18 이지만 한국 날짜로는 12-19
      expect(dailyAllowance([], withToss(100000, '2026-12-18T15:30:00Z'), budgets, p, today)).toMatchObject({ mode: 'balance', reason: 'ok' })
    })

    it('잔액이 이번 기간 시작 전(한국 날짜 기준)', () => {
      const day2 = '2026-12-02'
      const r = (balanceAt: string) => dailyAllowance([], withToss(100000, balanceAt), budgets, p, day2)
      // 한국 11-30 23:00
      expect(r('2026-11-30T14:00:00Z')).toMatchObject({ mode: 'budget', reason: 'before-period', perDay: 10333 }) // 310,000 / 30일
      // 한국 12-01 00:30
      expect(r('2026-11-30T15:30:00Z')).toMatchObject({ mode: 'balance', reason: 'ok', left: 100000 })
    })

    it('기간 첫날 경계도 한국 날짜로 본다(시작일 25)', () => {
      const p25 = periodOf('2026-12-25', 25)
      const r = (balanceAt: string) => dailyAllowance([], withToss(80000, balanceAt), [], p25, '2026-12-25')
      expect(r('2026-12-24T14:00:00Z')).toMatchObject({ mode: 'budget', reason: 'before-period' }) // 한국 12-24 23:00
      expect(r('2026-12-24T15:30:00Z')).toMatchObject({ mode: 'balance', reason: 'ok', left: 80000 }) // 한국 12-25 00:30
    })

    it('잔액 시각이 오늘보다 뒤(시계 오류)', () => {
      expect(dailyAllowance([], withToss(100000, '2026-12-23T01:00:00Z'), budgets, p, today)).toMatchObject({ ...budgetMode, reason: 'future' })
    })

    it('잔액이 음수여도 잔액 그대로 쓴다(기록과 맞춰 보지 않는다)', () => {
      expect(dailyAllowance([], withToss(-1000, at), budgets, p, today)).toMatchObject({ mode: 'balance', reason: 'ok', left: -1000 })
    })

    it('지난 기간이면 잔액이 있어도 예산 기준', () => {
      expect(dailyAllowance([], withToss(100000, '2027-01-03T01:00:00Z'), budgets, p, '2027-01-03')).toMatchObject({
        mode: 'budget', state: 'after', daysLeft: 0, reason: 'inactive',
      })
    })

    it('예산 기준은 기존 방식 그대로: (예산 - 어제까지 쓴 돈) / 남은 날 - 오늘 쓴 돈', () => {
      const txs = [tx('2026-12-10', 'food', 90000), tx('2026-12-16', 'food', 4000)]
      expect(dailyAllowance(txs, ctx, budgets, p, '2026-12-16')).toMatchObject({
        mode: 'budget', reason: 'no-balance', perDay: 13750, spentToday: 4000, todayLeft: 9750, left: 216000,
      })
    })
  })
})

describe('없앤 잔액 복원 장치', () => {
  it('2분 여유 상수는 더 이상 내보내지 않는다', () => {
    expect(calc).not.toHaveProperty('BALANCE_GRACE_MS')
  })
})

describe('지난달 같은 날짜 범위', () => {
  // 계약: 지난 범위 = 지난 기간 시작 ~ 지난 기간 안에서 오늘과 같은 날짜(일)까지.
  // 그 날짜가 지난 기간에 없으면 지난 기간 끝까지(시작일 25, 오늘 3/30 → 2/25~3/24 전체).
  const range = (startDay: number, today: string) => lastPeriodSameRange(periodOf(today, startDay), today)

  it('시작일 1, 12월 24일', () => {
    expect(range(1, '2026-12-24')).toEqual({
      cur: { start: '2026-12-01', end: '2026-12-24' },
      prev: { start: '2026-11-01', end: '2026-11-24' },
    })
  })
  it('시작일 1, 지난달에 그 날짜가 없으면 지난 기간 끝(=지난달 말일)까지', () => {
    expect(range(1, '2027-03-30').prev).toEqual({ start: '2027-02-01', end: '2027-02-28' })
    expect(range(1, '2027-03-31').prev).toEqual({ start: '2027-02-01', end: '2027-02-28' })
  })
  it('지난 기간 안에서 오늘과 같은 날짜(일)까지. 이번 기간 마지막 날이어도 같은 날짜까지만', () => {
    expect(range(1, '2027-02-28').prev).toEqual({ start: '2027-01-01', end: '2027-01-28' })
    expect(range(1, '2027-02-27').prev).toEqual({ start: '2027-01-01', end: '2027-01-27' })
  })
  it('월급날 기간(시작일 25): 지난 기간 안의 같은 날짜까지', () => {
    expect(range(25, '2026-12-24')).toEqual({
      cur: { start: '2026-11-25', end: '2026-12-24' },
      prev: { start: '2026-10-25', end: '2026-11-24' },
    })
    expect(range(25, '2026-12-10').prev).toEqual({ start: '2026-10-25', end: '2026-11-10' })
    expect(range(25, '2026-11-30').prev).toEqual({ start: '2026-10-25', end: '2026-10-30' })
    expect(range(25, '2027-01-05').prev).toEqual({ start: '2026-11-25', end: '2026-12-05' })
  })
  it('그 날짜가 지난 기간에 없으면 지난 기간 끝까지', () => {
    // 시작일 25, 오늘 3/30. 지난 기간 2/25~3/24 에 2/30 이 없으니 지난 기간 전체
    expect(range(25, '2027-03-30')).toEqual({
      cur: { start: '2027-03-25', end: '2027-03-30' },
      prev: { start: '2027-02-25', end: '2027-03-24' },
    })
    expect(range(25, '2027-03-31').prev).toEqual({ start: '2027-02-25', end: '2027-03-24' })
    // 2/28 은 있으니 2/28 까지
    expect(range(25, '2027-03-28').prev).toEqual({ start: '2027-02-25', end: '2027-02-28' })
    // 시작일 20, 오늘 3/30 → 지난 기간 2/20~3/19 전체
    expect(range(20, '2027-03-30').prev).toEqual({ start: '2027-02-20', end: '2027-03-19' })
    // 30일 달: 시작일 25, 오늘 10/31 → 지난 기간 9/25~10/24 전체
    expect(range(25, '2026-10-31')).toEqual({
      cur: { start: '2026-10-25', end: '2026-10-31' },
      prev: { start: '2026-09-25', end: '2026-10-24' },
    })
    // 시작일 28, 오늘 12/31 → 지난 기간 11/28~12/27 전체
    expect(range(28, '2026-12-31').prev).toEqual({ start: '2026-11-28', end: '2026-12-27' })
  })
})


describe('생활비 분석', () => {
  const p = periodByKey('2026-12', 1)
  const today = '2026-12-24'
  const cur = { start: '2026-12-01', end: '2026-12-24' }

  it('카테고리 비중과 지난달 같은 기간 대비 증감', () => {
    const txs = [
      tx('2026-12-10', 'food', 30000),
      tx('2026-12-20', null, 10000), // toss, 카테고리 없음 → 미분류
      tx('2026-11-05', 'food', 20000),
      tx('2026-11-10', 'cafe', 5000),
      tx('2026-11-25', 'food', 99000), // 지난 범위(11-01~11-24) 밖
    ]
    expect(Object.fromEntries(livingByCategory(txs, ctx, cur))).toEqual({ food: 30000, '': 10000 })
    const a = livingAnalysis(txs, ctx, p, today)
    expect(a).toMatchObject({
      total: 40000,
      prevTotal: 25000,
      cur,
      prev: { start: '2026-11-01', end: '2026-11-24' },
    })
    expect(a.categories).toEqual([
      { key: 'food', amount: 30000, prev: 20000, share: 75 },
      { key: '', amount: 10000, prev: 0, share: 25 },
      { key: 'cafe', amount: 0, prev: 5000, share: 0 },
    ])
  })

  it('지난 범위가 끝나기 전 기록이 없으면 비교할 데이터가 없다고 알려준다', () => {
    // 처음 쓰는 달: 11월 기록이 하나도 없다
    const first = [tx('2026-12-10', 'food', 30000), tx('2026-12-20', 'food', 5500)]
    expect(livingAnalysis(first, ctx, p, today)).toMatchObject({ total: 35500, prevTotal: 0, hasPrev: false })
    // 지난 범위 뒤(11-25)에만 기록이 있어도 같은 기간 비교 데이터는 없다
    expect(livingAnalysis([...first, tx('2026-11-28', 'food', 1000)], ctx, p, today).hasPrev).toBe(false)
    // 지난 범위 안이나 그 전에 기록이 있으면 비교한다(생활비가 아닌 기록이어도 그때부터 쓰고 있었다)
    expect(livingAnalysis([...first, tx('2026-11-03', 'food', 1000)], ctx, p, today).hasPrev).toBe(true)
    expect(livingAnalysis([...first, tx('2026-10-15', 'rent', 600000, { accountId: 'nh' })], ctx, p, today)).toMatchObject({ prevTotal: 0, hasPrev: true })
  })

  it('취소, 커플통장 안 지출, 내 계좌 이동, 고정비, 예산 제외, 월급 계좌 미분류는 뺀다', () => {
    const txs = [
      tx('2026-12-03', 'food', 5000, { merchant: '김밥천국' }),
      tx('2026-12-04', 'food', 9000, { merchant: '씨유(CU)', canceledAt: '2026-12-04T05:00:00Z' }),
      tx('2026-12-05', 'food', 30000, { merchant: '스타벅스', accountId: 'moim' }),
      tx('2026-12-06', null, 300000, { kind: 'transfer', accountId: 'nh', toAccountId: 'park', merchant: '파킹' }),
      tx('2026-12-07', 'couple', 200000, { accountId: 'nh', toAccountId: 'moim', merchant: '커플통장' }),
      tx('2026-12-08', 'rent', 600000, { accountId: 'nh', merchant: '관리비' }),
      tx('2026-12-09', 'food', 20000, { excluded: true, merchant: '이마트' }),
      tx('2026-12-10', null, 15000, { accountId: 'nh', merchant: '쿠팡' }),
    ]
    expect(Object.fromEntries(livingByCategory(txs, ctx, cur))).toEqual({ food: 5000 })
    expect(merchantRanking(txs, ctx, cur)).toEqual([{ merchant: '김밥천국', amount: 5000, count: 1 }])
    const a = livingAnalysis(txs, ctx, p, today)
    expect(a.total).toBe(5000)
    expect(a.total).toBe(dailyAllowance(txs, ctx, budgets, p, today).spent)
  })

  it('더치페이로 전부 돌려받은 지출은 비중과 가게 순위에 넣지 않는다', () => {
    const meal = tx('2026-12-10', 'food', 20000, { merchant: '식당' })
    const back = tx('2026-12-11', null, 20000, { kind: 'income', offsetOf: meal.id })
    const coffee = tx('2026-12-12', 'cafe', 3000, { merchant: '카페' })
    const txs = [meal, back, coffee]
    expect(Object.fromEntries(livingByCategory(txs, ctx, cur))).toEqual({ cafe: 3000 })
    expect(merchantRanking(txs, ctx, cur)).toEqual([{ merchant: '카페', amount: 3000, count: 1 }])
  })

  it('가게 순위는 저장된 가게 이름(서버가 이미 정리)을 그대로 묶고 금액순으로 센다', () => {
    const txs = [
      tx('2026-12-02', 'food', 3000, { merchant: '씨유(CU)' }),
      tx('2026-12-03', 'food', 3000, { merchant: '씨유(CU)' }),
      tx('2026-12-04', 'cafe', 4500, { merchant: '스타벅스' }),
      tx('2026-12-05', null, 8000), // 가게 없는 손입력
      tx('2026-12-06', 'food', 9000, { merchant: '씨유(CU)', canceledAt: '2026-12-06T05:00:00Z' }),
      tx('2026-12-07', 'cafe', 30000, { merchant: '스타벅스', accountId: 'moim' }),
      tx('2026-12-08', null, 100000, { kind: 'transfer', accountId: 'nh', toAccountId: 'park' }),
    ]
    expect(merchantRanking(txs, ctx, cur)).toEqual([
      { merchant: '', amount: 8000, count: 1 },
      { merchant: '씨유(CU)', amount: 6000, count: 2 },
      { merchant: '스타벅스', amount: 4500, count: 1 },
    ])
    expect(livingAnalysis(txs, ctx, p, today).merchants).toEqual(merchantRanking(txs, ctx, cur))
  })

  it('가게 순위는 화면에서 가게 이름을 다시 정리하지 않는다(결정 #13)', () => {
    const txs = [
      tx('2026-12-02', 'food', 12000, { merchant: '행복 정육점' }),
      tx('2026-12-03', 'cafe', 4500, { merchant: '스타벅스 강남점' }), // 손으로 적은 이름도 그대로 보여준다
      tx('2026-12-04', 'cafe', 4000, { merchant: '스타벅스' }),
    ]
    expect(merchantRanking(txs, ctx, cur)).toEqual([
      { merchant: '행복 정육점', amount: 12000, count: 1 },
      { merchant: '스타벅스 강남점', amount: 4500, count: 1 },
      { merchant: '스타벅스', amount: 4000, count: 1 },
    ])
  })

  it('가게 순위 같은 금액이면 건수 많은 쪽, 그것도 같으면 이름순', () => {
    const txs = [
      tx('2026-12-02', 'food', 3000, { merchant: '라' }),
      tx('2026-12-03', 'food', 3000, { merchant: '다' }),
      tx('2026-12-04', 'food', 5000, { merchant: '가' }),
      tx('2026-12-05', 'food', 2500, { merchant: '나' }),
      tx('2026-12-06', 'food', 2500, { merchant: '나' }),
    ]
    expect(merchantRanking(txs, ctx, cur).map((m) => [m.merchant, m.amount, m.count])).toEqual([
      ['나', 5000, 2],
      ['가', 5000, 1],
      ['다', 3000, 1],
      ['라', 3000, 1],
    ])
  })
})

describe('손으로 적은 기록도 분석에 그대로 들어간다', () => {
  const p = periodByKey('2026-12', 1)
  const today = '2026-12-22'

  it('손으로 적은 생활비 지출은 분석 합계와 오늘 쓸 돈의 쓴 돈에 같이 들어간다', () => {
    const c = withToss(100000, '2026-12-22T03:00:00Z')
    const txs = [
      tx(today, 'food', 5000, { source: 'manual', createdAt: '2026-12-22T05:00:00Z' }),
      tx('2026-12-20', 'food', 7000, { source: 'notification', createdAt: '2026-12-20T05:00:00Z' }),
    ]
    expect(livingAnalysis(txs, c, p, today).total).toBe(12000)
    expect(dailyAllowance(txs, c, budgets, p, today).spent).toBe(12000)
  })
})

describe('미래 날짜 기록은 어디에도 넣지 않는다(#4)', () => {
  const p = periodByKey('2026-12', 1)

  it('예산 모드: 쓴 돈, 생활비 남은 돈, 하루치에서 뺀다', () => {
    const txs = [tx('2026-12-10', 'food', 90000), tx('2026-12-28', 'food', 50000)]
    // (310000 - 90000) / 16일 = 13750
    expect(dailyAllowance(txs, ctx, budgets, p, '2026-12-16')).toMatchObject({
      mode: 'budget', spent: 90000, left: 220000, perDay: 13750, spentToday: 0, todayLeft: 13750,
    })
  })

  it('오늘 쓸 돈의 이번 달 쓴 생활비와 분석 합계가 같다(둘 다 기간 시작~오늘)', () => {
    const today = '2026-12-16'
    const txs = [tx('2026-12-10', 'food', 90000), tx('2026-12-16', null, 4000), tx('2026-12-20', 'cafe', 7000)]
    const a = dailyAllowance(txs, ctx, budgets, p, today)
    const an = livingAnalysis(txs, ctx, p, today)
    expect(an.total).toBe(94000)
    expect(a.spent).toBe(an.total)
  })

  it('오늘보다 뒤 날짜로 받은 더치페이는 오늘 지출을 줄이지 않는다', () => {
    const today = '2026-12-16'
    const meal = tx(today, 'food', 10000)
    const later = tx('2026-12-17', null, 6000, { kind: 'income', offsetOf: meal.id })
    const txs = [meal, later]
    expect(dailyAllowance(txs, ctx, budgets, p, today)).toMatchObject({ spent: 10000, spentToday: 10000 })
    expect(livingAnalysis(txs, ctx, p, today).total).toBe(10000)
    // 오늘 받은 더치페이는 줄인다
    const now = [meal, tx(today, null, 6000, { kind: 'income', offsetOf: meal.id })]
    expect(dailyAllowance(now, ctx, budgets, p, today)).toMatchObject({ spent: 4000, spentToday: 4000 })
    expect(livingAnalysis(now, ctx, p, today).total).toBe(4000)
  })

  it('잔액 기준에서도 오늘보다 뒤 날짜로 받은 더치페이는 오늘 쓴 돈과 잔액에 더하는 몫을 줄이지 않는다', () => {
    const today = '2026-12-22'
    const c = withToss(90000, '2026-12-22T03:00:00Z')
    const meal = tx(today, 'food', 10000)
    const later = tx('2026-12-23', null, 6000, { kind: 'income', offsetOf: meal.id })
    // (90,000 + 10,000) / 10 = 10,000, 오늘 10,000 → 0
    expect(dailyAllowance([meal, later], c, budgets, p, today)).toMatchObject({ mode: 'balance', perDay: 10000, spentToday: 10000, todayLeft: 0 })
  })
})

describe('미래 날짜 기록은 카테고리·날짜 합계에도 넣지 않는다', () => {
  const p = periodByKey('2026-12', 1)

  it('오늘 뒤 날짜로 미리 적은 고정비는 카테고리 합계에 없다', () => {
    const txs = [tx('2026-12-05', 'rent', 300000, { accountId: 'nh' }), tx('2026-12-24', 'rent', 20000, { accountId: 'nh' })]
    expect(spentByCategory(txs, ctx, p, '2026-12-22').get('rent')).toBe(300000)
    // 그날이 되면 센다
    expect(spentByCategory(txs, ctx, p, '2026-12-24').get('rent')).toBe(320000)
  })

  it('오늘 뒤 날짜로 받은 더치페이는 카테고리 합계에서 아직 빼지 않는다', () => {
    const meal = tx('2026-12-20', 'food', 40000)
    const back = tx('2026-12-23', null, 20000, { kind: 'income', offsetOf: meal.id })
    expect(spentByCategory([meal, back], ctx, p, '2026-12-22').get('food')).toBe(40000)
    expect(spentByCategory([meal, back], ctx, p, '2026-12-23').get('food')).toBe(20000)
  })

  it('날짜별 합계도 오늘 뒤 날짜는 비운다', () => {
    const txs = [tx('2026-12-20', 'food', 5000), tx('2026-12-28', 'food', 9000)]
    const m = spentByDate(txs, ctx, p, '2026-12-22')
    expect(m.get('2026-12-20')).toBe(5000)
    expect(m.has('2026-12-28')).toBe(false)
  })

  it('지난 기간은 기간 끝까지 다 세고, 기간 끝 뒤에 받은 더치페이는 빼지 않는다', () => {
    const meal = tx('2026-12-30', 'food', 40000)
    const back = tx('2027-01-02', null, 20000, { kind: 'income', offsetOf: meal.id })
    const txs = [tx('2026-12-31', 'food', 7000), meal, back]
    expect(spentByDate(txs, ctx, p, '2027-01-05').get('2026-12-31')).toBe(7000)
    expect(spentByDate(txs, ctx, p, '2027-01-05').get('2026-12-30')).toBe(40000)
    expect(spentByCategory(txs, ctx, p, '2027-01-05').get('food')).toBe(47000)
  })
})

describe('생활비 계좌로 넣은 돈은 다른 계좌에서 들어온 것만(#7)', () => {
  const p = periodByKey('2026-12', 1)
  const two = {
    categories: cats,
    accounts: [acc('nh', 'salary'), acc('toss1', 'living'), acc('toss2', 'living'), acc('park', 'emergency')],
  }

  it('생활비 계좌끼리 옮긴 돈은 예산으로 세지 않는다', () => {
    const txs = [
      tx('2026-12-01', null, 500000, { kind: 'transfer', accountId: 'nh', toAccountId: 'toss1' }),
      tx('2026-12-03', null, 200000, { kind: 'transfer', accountId: 'toss1', toAccountId: 'toss2' }),
    ]
    expect(livingBudget(txs, [], two, p)).toEqual({ amount: 500000, source: 'transfer' })
  })

  it('숨긴 생활비 계좌에서 옮겨 온 돈도 생활비 계좌끼리 옮긴 돈이라 세지 않는다', () => {
    const hidden = {
      categories: cats,
      accounts: [acc('nh', 'salary'), acc('toss1', 'living'), { ...acc('toss2', 'living'), archived: true }],
    }
    const txs = [
      tx('2026-12-01', null, 500000, { kind: 'transfer', accountId: 'nh', toAccountId: 'toss1' }),
      tx('2026-12-03', null, 200000, { kind: 'transfer', accountId: 'toss2', toAccountId: 'toss1' }),
    ]
    expect(livingBudget(txs, [], hidden, p)).toEqual({ amount: 500000, source: 'transfer' })
  })

  it('저축은 받는 계좌가 저축 역할이면 다 센다', () => {
    const txs = [
      tx('2026-12-02', null, 300000, { kind: 'transfer', accountId: 'nh', toAccountId: 'park' }),
      tx('2026-12-03', null, 100000, { kind: 'transfer', accountId: 'toss1', toAccountId: 'park' }),
    ]
    expect(savedIn(txs, two.accounts, p)).toBe(400000)
  })

  it('저축 계좌끼리 옮긴 돈(비상금에서 적금으로)은 저축으로 세지 않는다', () => {
    const saving = { categories: cats, accounts: [...two.accounts, acc('deposit', 'saving')] }
    const txs = [tx('2026-12-04', null, 150000, { kind: 'transfer', accountId: 'park', toAccountId: 'deposit' })]
    expect(savedIn(txs, saving.accounts, p)).toBe(0)
  })

  it('오늘보다 뒤 날짜의 이동은 아직 들어온 돈이 아니라 예산에 넣지 않는다(#4)', () => {
    const today = '2026-12-24'
    const txs = [tx('2026-12-30', null, 500000, { kind: 'transfer', accountId: 'nh', toAccountId: 'toss1' })]
    expect(livingBudget(txs, [], two, p, today)).toEqual({ amount: 0, source: 'none' })
    expect(dailyAllowance(txs, two, [], p, today)).toMatchObject({ budget: 0, left: 0, perDay: 0 })
    // 오늘 날짜 이동은 들어간다
    const now = [tx(today, null, 300000, { kind: 'transfer', accountId: 'nh', toAccountId: 'toss1' }), ...txs]
    expect(livingBudget(now, [], two, p, today)).toEqual({ amount: 300000, source: 'transfer' })
    // 지난 기간을 볼 때는 기간 끝까지 센다
    expect(livingBudget(txs, [], two, p, '2027-01-05')).toEqual({ amount: 500000, source: 'transfer' })
  })

  it('생활비 계좌끼리만 옮겼으면 넣은 돈이 없다', () => {
    const txs = [tx('2026-12-03', null, 200000, { kind: 'transfer', accountId: 'toss1', toAccountId: 'toss2' })]
    expect(livingBudget(txs, [], two, p)).toEqual({ amount: 0, source: 'none' })
  })
})

// 3번 묶음 확인함. 계약:
// - inInbox(t, roles): !t.canceledAt && (t.review || (t.kind === 'expense' && !t.categoryId && 계좌 역할 ≠ couple)). 기간과 상관없다.
//   커플통장 안에서 쓴 돈은 별도 장부라 미분류여도 넣지 않는다.
// - inboxItems(txs, roles): inInbox 인 기록 전부. date 오름차순, 같은 날이면 createdAt 오름차순.
// - 확인 전 입금(review=true)은 더치페이 차감을 포함해 어떤 합계에도 넣지 않는다.
describe('확인함에 넣는 기록(inInbox)', () => {
  const inInbox = (t: Tx) => calc.inInbox(t, calc.roleOf(accounts))

  it('미분류 지출은 넣고, 취소된 미분류 지출은 뺀다', () => {
    expect(inInbox(tx('2026-12-10', null, 5000))).toBe(true)
    expect(inInbox(tx('2026-12-10', null, 5000, { canceledAt: '2026-12-11T00:00:00Z' }))).toBe(false)
  })
  it('확인 전 입금은 넣는다', () => {
    expect(inInbox(tx('2026-12-10', null, 50000, { kind: 'income', review: true }))).toBe(true)
  })
  it('처리한 더치페이 입금(카테고리 없음, review false)은 뺀다', () => {
    expect(inInbox(tx('2026-12-10', null, 10000, { kind: 'income', offsetOf: 'e1', review: false }))).toBe(false)
  })
  it('내 계좌 이동은 뺀다', () => {
    expect(inInbox(tx('2026-12-10', null, 300000, { kind: 'transfer', accountId: 'nh', toAccountId: 'toss' }))).toBe(false)
  })
  it('확인 필요 농협 출금은 넣는다', () => {
    expect(inInbox(tx('2026-12-10', null, 300000, { accountId: 'nh', payMethod: 'transfer', review: true }))).toBe(true)
  })
  it('분류된 지출은 뺀다', () => {
    expect(inInbox(tx('2026-12-10', 'food', 5000))).toBe(false)
  })
  it('커플통장 안에서 쓴 미분류 지출은 뺀다(별도 장부). 확인 필요 표시가 있으면 넣는다', () => {
    expect(inInbox(tx('2026-12-10', null, 5000, { accountId: 'moim' }))).toBe(false)
    expect(inInbox(tx('2026-12-10', null, 5000, { accountId: 'moim', payMethod: 'transfer', review: true }))).toBe(true)
    expect(inInbox(tx('2026-12-10', null, 5000, { accountId: 'toss' }))).toBe(true)
  })
})

describe('확인함 순서(inboxItems)', () => {
  it('기간이 다른 기록도 넣고 날짜, 같은 날이면 기록 시각 오름차순', () => {
    const a = tx('2026-11-20', null, 1000, { createdAt: '2026-11-20T03:00:00Z' })
    const b = tx('2026-12-24', null, 2000, { createdAt: '2026-12-24T05:00:00Z' })
    const c = tx('2026-12-24', null, 3000, { createdAt: '2026-12-24T01:00:00Z' })
    const d = tx('2026-12-01', null, 4000, { kind: 'income', review: true, createdAt: '2026-12-01T00:00:00Z' })
    const done = tx('2026-12-02', 'food', 5000)
    expect(calc.inboxItems([b, done, a, c, d], calc.roleOf(accounts)).map((t) => t.amount)).toEqual([1000, 4000, 3000, 2000])
  })
})

describe('확인 전 입금은 어떤 합계에도 넣지 않는다', () => {
  const p = periodByKey('2026-12', 1)
  const today = '2026-12-24'
  const meal = tx(today, 'food', 30000)
  const pending = tx(today, null, 10000, { kind: 'income', review: true, offsetOf: meal.id })

  it('review 입금이 더치페이로 연결돼 있어도 쓴 돈, 오늘 남은 돈, 분석, 예산이 그대로다', () => {
    const before = [meal]
    const after = [meal, pending]
    const a0 = dailyAllowance(before, ctx, budgets, p, today)
    const a1 = dailyAllowance(after, ctx, budgets, p, today)
    expect(a1.spent).toBe(a0.spent)
    expect(a1.todayLeft).toBe(a0.todayLeft)
    expect(spentByCategory(after, ctx, p, today).get('food')).toBe(spentByCategory(before, ctx, p, today).get('food'))
    expect(livingAnalysis(after, ctx, p, today).total).toBe(livingAnalysis(before, ctx, p, today).total)
    expect(livingBudget(after, budgets, ctx, p, today)).toEqual(livingBudget(before, budgets, ctx, p, today))
    expect(spentByDate(after, ctx, p, today).get(today)).toBe(30000)
  })

  it('확인해서 review 가 꺼지면 그 지출이 줄어든다', () => {
    const done = { ...pending, review: false }
    expect(dailyAllowance([meal, done], ctx, budgets, p, today).spent).toBe(20000)
    expect(spentByCategory([meal, done], ctx, p, today).get('food')).toBe(20000)
  })

  it('생활비 계좌에 들어온 review 입금은 생활비 예산(넣은 돈)에 안 들어간다', () => {
    const moved = tx('2026-12-01', null, 800000, { kind: 'transfer', accountId: 'nh', toAccountId: 'toss' })
    const dep = tx('2026-12-05', null, 50000, { kind: 'income', review: true, accountId: 'toss', payMethod: 'transfer' })
    expect(livingBudget([moved, dep], [], ctx, p, today)).toEqual({ amount: 800000, source: 'transfer' })
  })
})

describe('더치페이 차감은 수입만', () => {
  it('지출 기록에 offsetOf 가 잘못 붙어도 다른 지출을 줄이지 않는다', async () => {
    const { netAmounts } = await import('./calc')
    const base = { householdId: 'h', date: '2026-12-20', accountId: 'a', toAccountId: null, categoryId: null, merchant: '', canceledAt: null, review: false, memberId: 'm', payMethod: 'card' as const, payMemberId: null, memo: '', source: 'manual', raw: null, excluded: false, createdAt: '' }
    const meal = { ...base, id: 'e1', kind: 'expense' as const, amount: 30000, offsetOf: null }
    const wrong = { ...base, id: 'o1', kind: 'expense' as const, amount: 50000, offsetOf: 'e1' }
    const back = { ...base, id: 'd1', kind: 'income' as const, amount: 10000, offsetOf: 'e1' }
    expect(netAmounts([meal, wrong, back])(meal)).toBe(20000)
  })
})

// 4번 묶음: 자산 탭, 커플통장 장부, 파킹통장 손 잔액, 경조사
describe('자산 탭 계좌 순서(assetAccounts)', () => {
  it('숨긴 계좌는 빼고 역할 순서(월급, 생활비, 커플, 비상금, 적금, 투자, 기타), 같은 역할은 sort 순', () => {
    const list: Account[] = [
      { ...acc('pk', 'emergency'), sort: 0 },
      { ...acc('nh', 'salary'), sort: 3 },
      { ...acc('cp', 'couple'), sort: 1 },
      { ...acc('old', 'living'), archived: true },
    ]
    expect(assetAccounts(list).map((a) => a.id)).toEqual(['nh', 'cp', 'pk'])
  })
  it('같은 역할 안에서는 sort 오름차순', () => {
    const list: Account[] = [{ ...acc('s2', 'saving'), sort: 5 }, { ...acc('s1', 'saving'), sort: 2 }, { ...acc('t', 'living'), sort: 9 }]
    expect(assetAccounts(list).map((a) => a.id)).toEqual(['t', 's1', 's2'])
  })
})

describe('알림 잔액이 들어올 수 없는 계좌(isManualBalance)', () => {
  it('은행 이름이 비었고 생활비·월급 역할이 아니면 손 잔액 계좌', () => {
    expect(isManualBalance({ ...acc('a', 'emergency'), bank: '' }, [])).toBe(true)
    expect(isManualBalance({ ...acc('a', 'saving'), bank: ' ' }, [])).toBe(true)
    // 알림을 읽지 않는 은행(농협, 토스뱅크 밖)은 알림 잔액이 들어올 수 없다
    expect(isManualBalance({ ...acc('a', 'emergency'), bank: '케이뱅크' }, [])).toBe(true)
    expect(isManualBalance({ ...acc('a', 'living'), bank: '' }, [])).toBe(false)
    expect(isManualBalance({ ...acc('a', 'salary'), bank: '' }, [])).toBe(false)
  })
  it('은행이 있어도 알림이 고를 수 없는 계좌는 손 잔액 계좌(기본 계좌의 커플통장)', () => {
    const nh: Account = { ...acc('nh', 'salary'), bank: '농협' }
    const toss: Account = { ...acc('toss', 'living'), bank: '토스뱅크' }
    const cp: Account = { ...acc('cp', 'couple'), bank: '토스뱅크' }
    const pk: Account = { ...acc('pk', 'emergency'), bank: '' }
    const list = [nh, toss, cp, pk]
    expect(isManualBalance(cp, list)).toBe(true)
    expect(isManualBalance(toss, list)).toBe(false)
    // 구분 글이 있으면 알림이 그 계좌를 고를 수 있다
    expect(isManualBalance({ ...cp, matchText: '모임' }, [nh, toss, { ...cp, matchText: '모임' }, pk])).toBe(false)
    // 같은 은행 계좌가 하나뿐이면 그 은행 알림은 그 계좌로 간다
    expect(isManualBalance(cp, [nh, cp, pk])).toBe(false)
  })
  it('계좌 순서가 바뀌어도 결과가 같다(토스 알림은 생활비 역할로만 고른다)', () => {
    const nh: Account = { ...acc('nh', 'salary'), bank: '농협' }
    const toss: Account = { ...acc('toss', 'living'), bank: '토스뱅크' }
    const cp: Account = { ...acc('cp', 'couple'), bank: '토스뱅크' }
    const pk: Account = { ...acc('pk', 'emergency'), bank: '' }
    const sv: Account = { ...acc('sv', 'saving'), bank: '토스뱅크' }
    for (const list of [[nh, toss, cp, pk], [nh, cp, toss, pk], [cp, toss, nh, pk], [cp, nh, pk, toss]]) {
      expect(isManualBalance(cp, list)).toBe(true)
      expect(isManualBalance(toss, list)).toBe(false)
    }
    for (const list of [[toss, sv, cp], [sv, cp, toss], [cp, sv, toss]]) {
      expect(isManualBalance(sv, list)).toBe(true)
      expect(isManualBalance(cp, list)).toBe(true)
    }
  })
  it('농협은 계좌 알림뿐이라 월급 역할로만 고른다. 구분 글 없는 농협 파킹은 계좌 순서와 상관없이 손 잔액 계좌', () => {
    const nh: Account = { ...acc('nh', 'salary'), bank: '농협' }
    const pk: Account = { ...acc('pk', 'emergency'), bank: 'NH농협' }
    expect(isManualBalance(pk, [nh, pk])).toBe(true)
    expect(isManualBalance(pk, [pk, nh])).toBe(true)
    // 농협 계좌가 파킹 하나뿐이면 농협 알림은 그 계좌로 간다
    expect(isManualBalance(pk, [pk])).toBe(false)
  })
  it('기본 계좌의 커플통장은 손 잔액 뒤 커플 입금과 커플통장 지출로 잔액을 추정한다', () => {
    const toss: Account = { ...acc('toss', 'living'), bank: '토스뱅크' }
    const cp: Account = { ...acc('cp', 'couple', 100000, '2026-12-10T00:00:00Z'), bank: '토스뱅크' }
    const dep = tx('2026-12-15', 'couple', 300000, { accountId: 'nh', toAccountId: 'cp', createdAt: '2026-12-15T01:00:00Z' })
    const spend = tx('2026-12-16', null, 42000, { accountId: 'cp', merchant: '이마트', createdAt: '2026-12-16T01:00:00Z' })
    expect(estimatedBalance(cp, [dep, spend], { categories: cats, accounts: [toss, cp] })).toEqual({ amount: 358000, estimated: true, since: 258000 })
  })
  it('받는 계좌 없이 손으로 적은 커플 입금도 장부의 넣은 돈과 추정 잔액에 똑같이 들어간다', () => {
    const nh: Account = { ...acc('nh', 'salary'), bank: '농협' }
    const toss: Account = { ...acc('toss', 'living'), bank: '토스뱅크' }
    const cp: Account = { ...acc('cp', 'couple', 100000, '2026-12-10T00:00:00Z'), bank: '토스뱅크' }
    const c = { categories: cats, accounts: [nh, toss, cp] }
    const dep = tx('2026-12-15', 'couple', 50000, { accountId: 'nh', createdAt: '2026-12-15T01:00:00Z' })
    const spend = tx('2026-12-16', null, 30000, { accountId: 'cp', merchant: '이마트', createdAt: '2026-12-16T01:00:00Z' })
    const ledger = coupleLedger([dep, spend], c, 'cp', periodByKey('2026-12', 1), '2026-12-20')
    expect(ledger).toMatchObject({ deposited: 50000, spent: 30000 })
    expect(estimatedBalance(cp, [dep, spend], c)).toEqual({ amount: 100000 + ledger.deposited - ledger.spent, estimated: true, since: 20000 })
  })
})

describe('쌓인 돈 추정(estimatedBalance)', () => {
  const pk: Account = { ...acc('pk', 'emergency', 1000000, '2026-12-10T00:00:00Z'), bank: '' }
  const t1 = tx('2026-12-15', null, 200000, { kind: 'transfer', accountId: 'nh', toAccountId: 'pk', createdAt: '2026-12-15T01:00:00Z' })
  const t2 = tx('2026-12-16', 'event', 100000, { accountId: 'pk', createdAt: '2026-12-16T01:00:00Z' })
  const t3 = tx('2026-12-09', null, 50000, { kind: 'transfer', accountId: 'nh', toAccountId: 'pk', createdAt: '2026-12-09T01:00:00Z' })
  const t4 = tx('2026-12-17', null, 30000, { kind: 'transfer', accountId: 'pk', toAccountId: 'toss', canceledAt: '2026-12-17T02:00:00Z', createdAt: '2026-12-17T01:00:00Z' })
  const t5 = tx('2026-12-18', null, 5000, { kind: 'income', accountId: 'pk', review: true, createdAt: '2026-12-18T01:00:00Z' })
  const t6 = tx('2026-12-19', null, 1000, { kind: 'income', accountId: 'pk', createdAt: '2026-12-19T01:00:00Z' })

  it('손 잔액 뒤에 기록된 들어온 돈은 더하고 나간 돈은 뺀다. 취소, 기준 전 기록, 확인 전 입금은 뺀다', () => {
    expect(estimatedBalance(pk, [t1, t2, t3, t4, t5, t6], { categories: cats, accounts: [pk] })).toEqual({ amount: 1101000, estimated: true, since: 101000 })
  })
  it('기준 뒤 기록이 없으면 손 잔액 그대로, 추정 아님', () => {
    expect(estimatedBalance(pk, [t3], { categories: cats, accounts: [pk] })).toEqual({ amount: 1000000, estimated: false, since: 0 })
  })
  it('잔액이 없으면 null', () => {
    expect(estimatedBalance({ ...pk, balance: null, balanceAt: null }, [t1, t2], { categories: cats, accounts: [pk] })).toEqual({ amount: null, estimated: false, since: 0 })
  })
  it('알림 잔액 계좌는 추정하지 않고 저장 잔액 그대로', () => {
    const toss: Account = { ...acc('toss', 'living', 500000, '2026-12-10T00:00:00Z'), bank: '토스뱅크' }
    const move = tx('2026-12-15', null, 200000, { kind: 'transfer', accountId: 'nh', toAccountId: 'toss', createdAt: '2026-12-15T01:00:00Z' })
    expect(estimatedBalance(toss, [move], { categories: cats, accounts: [toss] })).toEqual({ amount: 500000, estimated: false, since: 0 })
  })
})

describe('순자산(netWorth)', () => {
  it('숨기지 않은 계좌 중 커플을 빼고 더한다. 잔액 모르는 계좌는 세어 알려준다', () => {
    const list: Account[] = [
      { ...acc('nh', 'salary', 2000000, '2026-12-20T00:00:00Z'), bank: '농협' },
      { ...acc('toss', 'living', 500000, '2026-12-20T00:00:00Z'), bank: '토스뱅크' },
      { ...acc('cp', 'couple', 300000, '2026-12-20T00:00:00Z'), bank: '토스뱅크' },
      { ...acc('pk', 'emergency', 1000000, '2026-12-10T00:00:00Z'), bank: '' },
      { ...acc('sv', 'saving'), bank: '' },
      { ...acc('old', 'saving', 900000, '2026-12-01T00:00:00Z'), archived: true },
    ]
    const txs = [
      tx('2026-12-15', null, 200000, { kind: 'transfer', accountId: 'nh', toAccountId: 'pk', createdAt: '2026-12-15T01:00:00Z' }),
      tx('2026-12-16', 'event', 100000, { accountId: 'pk', createdAt: '2026-12-16T01:00:00Z' }),
      tx('2026-12-19', null, 1000, { kind: 'income', accountId: 'pk', createdAt: '2026-12-19T01:00:00Z' }),
    ]
    expect(netWorth(txs, { categories: cats, accounts: list })).toEqual({ total: 3601000, unknown: 1 })
  })
})

describe('커플통장 장부(coupleLedger)', () => {
  const p = periodByKey('2026-12', 1)
  const today = '2026-12-20'
  const c = { categories: cats, accounts: [acc('nh', 'salary'), acc('toss', 'living'), acc('cp', 'couple'), acc('pk', 'emergency')] }
  const a = tx('2026-12-01', 'couple', 300000, { accountId: 'nh', toAccountId: 'cp', createdAt: '2026-12-01T01:00:00Z' })
  const b = tx('2026-12-05', 'couple', 50000, { accountId: 'toss', createdAt: '2026-12-05T01:00:00Z' })
  const cc = tx('2026-12-03', null, 42000, { accountId: 'cp', merchant: '이마트', createdAt: '2026-12-03T01:00:00Z' })
  const d = tx('2026-12-10', 'food', 18000, { accountId: 'cp', merchant: '이마트', createdAt: '2026-12-10T01:00:00Z' })
  const e = tx('2026-12-11', null, 9000, { accountId: 'cp', merchant: '스타벅스', canceledAt: '2026-12-11T02:00:00Z', createdAt: '2026-12-11T01:00:00Z' })
  const f = tx('2026-12-12', null, 9000, { accountId: 'cp', merchant: '스타벅스', createdAt: '2026-12-12T01:00:00Z' })
  const g = tx('2026-12-25', null, 30000, { accountId: 'cp', merchant: 'CGV', createdAt: '2026-12-20T01:00:00Z' })
  const hh = tx('2026-11-30', null, 20000, { accountId: 'cp', createdAt: '2026-11-30T01:00:00Z' })
  const txs = [a, b, cc, d, e, f, g, hh]

  it('넣은 돈, 쓴 돈(취소·오늘 뒤·지난 기간 제외), 쓴 기록, 가게 순위', () => {
    const r = coupleLedger(txs, c, 'cp', p, today)
    expect(r.deposited).toBe(350000)
    expect(r.spent).toBe(69000)
    expect(r.rows.map((t) => t.id)).toEqual([f.id, d.id, cc.id])
    expect(r.merchants).toEqual([
      { merchant: '이마트', amount: 60000, count: 2 },
      { merchant: '스타벅스', amount: 9000, count: 1 },
    ])
  })
  it('커플통장 안 지출은 여전히 내 지출이 아니고, 넣은 돈만 커플 카테고리로 센다', () => {
    expect(Object.fromEntries(spentByCategory(txs, c, p, today))).toEqual({ couple: 350000 })
  })
})

describe('기록을 고칠 때 남길 받는 계좌(keptToAccount)', () => {
  const c = { categories: cats, accounts: [acc('nh', 'salary'), acc('toss', 'living'), acc('cp', 'couple')] }
  const dep = tx('2026-12-01', 'couple', 300000, { accountId: 'nh', toAccountId: 'cp' })
  it('지출, 나간 계좌, 커플 카테고리가 그대로면 받는 계좌를 남긴다', () => {
    expect(keptToAccount(dep, { kind: 'expense', accountId: 'nh', categoryId: 'couple' }, c)).toBe('cp')
  })
  it('카테고리를 바꾸거나, 수입으로 바꾸거나, 나간 계좌를 바꾸면 받는 계좌를 지운다', () => {
    expect(keptToAccount(dep, { kind: 'expense', accountId: 'nh', categoryId: 'food' }, c)).toBeNull()
    expect(keptToAccount(dep, { kind: 'income', accountId: 'nh', categoryId: null }, c)).toBeNull()
    expect(keptToAccount(dep, { kind: 'expense', accountId: 'cp', categoryId: 'couple' }, c)).toBeNull()
    expect(keptToAccount(dep, { kind: 'expense', accountId: 'toss', categoryId: 'couple' }, c)).toBeNull()
  })
  it('받는 계좌가 없던 기록이나 새 기록은 null', () => {
    expect(keptToAccount(undefined, { kind: 'expense', accountId: 'nh', categoryId: 'couple' }, c)).toBeNull()
    expect(keptToAccount({ ...dep, toAccountId: null }, { kind: 'expense', accountId: 'nh', categoryId: 'couple' }, c)).toBeNull()
  })
  it('카테고리를 바꿔 받는 계좌가 지워지면 커플 장부 넣은 돈에서 빠진다', () => {
    const p = periodByKey('2026-12', 1)
    const fixed = { ...dep, categoryId: 'food', toAccountId: keptToAccount(dep, { kind: 'expense', accountId: 'nh', categoryId: 'food' }, c) }
    expect(coupleLedger([dep], c, 'cp', p, '2026-12-20').deposited).toBe(300000)
    expect(coupleLedger([fixed], c, 'cp', p, '2026-12-20').deposited).toBe(0)
  })
})

describe('가게 순위 공용 정렬(rankByMerchant)', () => {
  it('가게 이름(앞뒤 공백 정리)으로 묶어 금액, 건수, 이름순', () => {
    const rows = [
      { t: tx('2026-12-01', null, 0, { merchant: '라' }), amount: 3000 },
      { t: tx('2026-12-02', null, 0, { merchant: ' 나 ' }), amount: 2500 },
      { t: tx('2026-12-03', null, 0, { merchant: '나' }), amount: 2500 },
      { t: tx('2026-12-04', null, 0, { merchant: '가' }), amount: 5000 },
      { t: tx('2026-12-05', null, 0, { merchant: '다' }), amount: 3000 },
    ]
    expect(rankByMerchant(rows).map((m) => [m.merchant, m.amount, m.count])).toEqual([
      ['나', 5000, 2],
      ['가', 5000, 1],
      ['다', 3000, 1],
      ['라', 3000, 1],
    ])
  })
})

const eventCats: Category[] = [
  ...cats,
  { id: 'event', householdId: h, groupKey: 'irregular', name: '경조사', sort: 0, archived: false },
  { id: 'trip', householdId: h, groupKey: 'irregular', name: '여행', sort: 0, archived: false },
]

describe('경조사 카테고리(isEventCategory)', () => {
  const cat = (groupKey: Category['groupKey'], name: string, archived = false): Category => ({ id: 'x', householdId: h, groupKey, name, sort: 0, archived })
  it('비정기 묶음의 이름이 경조사인 카테고리. 숨긴 것도 포함', () => {
    expect(isEventCategory(cat('irregular', '경조사'))).toBe(true)
    expect(isEventCategory(cat('irregular', ' 경조사 '))).toBe(true)
    expect(isEventCategory(cat('irregular', '경조사', true))).toBe(true)
    expect(isEventCategory(cat('living', '경조사'))).toBe(false)
    expect(isEventCategory(cat('irregular', '여행'))).toBe(false)
  })
})

describe('올해 경조사(yearlyEvents)', () => {
  const today = '2026-12-20'
  it('이 계좌에서 올해 오늘까지 낸 경조사만, 날짜 내림차순', () => {
    const r1 = tx('2026-03-01', 'event', 100000, { accountId: 'pk' })
    const r2 = tx('2026-12-16', 'event', 50000, { accountId: 'pk' })
    const txs = [
      r1,
      r2,
      tx('2025-12-30', 'event', 70000, { accountId: 'pk' }),
      tx('2026-05-05', 'trip', 300000, { accountId: 'pk' }),
      tx('2026-06-06', 'event', 30000, { accountId: 'toss' }),
      tx('2026-07-07', 'event', 40000, { accountId: 'pk', canceledAt: '2026-07-07T05:00:00Z' }),
      tx('2026-12-28', 'event', 60000, { accountId: 'pk' }),
    ]
    const r = yearlyEvents(txs, eventCats, 'pk', today)
    expect(r.total).toBe(150000)
    expect(r.rows.map((t) => t.id)).toEqual([r2.id, r1.id])
  })
})

describe('경조사는 오늘 쓸 돈과 생활비 분석에 들어가지 않는다', () => {
  const p = periodByKey('2026-12', 1)
  const today = '2026-12-22'
  const at = '2026-12-22T03:00:00Z'
  it('잔액 모드에 파킹 경조사를 넣어도 하루치, 쓴 돈, 생활비 분석 합계가 같다', () => {
    const c = { ...withToss(95500, at), categories: eventCats }
    const base = [tx(today, 'food', 4500, { source: 'notification' })]
    const withEvent = [...base, tx(today, 'event', 100000, { accountId: 'park' })]
    const pick = (x: ReturnType<typeof dailyAllowance>) => ({ spent: x.spent, perDay: x.perDay, todayLeft: x.todayLeft })
    expect(pick(dailyAllowance(withEvent, c, budgets, p, today))).toEqual(pick(dailyAllowance(base, c, budgets, p, today)))
    expect(livingAnalysis(withEvent, c, p, today).total).toBe(livingAnalysis(base, c, p, today).total)
    expect(dailyAllowance(withEvent, c, budgets, p, today)).toMatchObject({ mode: 'balance', spent: 4500, perDay: 10000, todayLeft: 5500 })
  })
})

// 5번 묶음 정산·연간. 계약:
// - periodSummary(txs, ctx, p, today): PeriodSummary | null. 미래 기간(today < p.start)이면 null.
//   센 범위는 inPeriod 이고 date <= countedUntil(p, today) 인 기록.
//   { income, spent, saved, savingRate, left, excluded, groups: Record<SpendGroup, { spent, excluded }> }
//   income: isMyIncome 합. spent: isMySpend 의 net 합(예산 제외·확인 필요 포함, 기록 탭 쓴 돈과 같다).
//   saved: savedIn(txs, accounts, { start: p.start, end: until }). 음수가 되지 않는다. savingRate: income > 0 ? round(saved / income * 100) : null.
//   left: income - spent - saved. excluded: 예산 제외 지출 net 합.
// - spendGroupOf(t, groups, roles): 'living' | 'fixed' | 'couple' | 'irregular' | 'none'.
// - isMyIncome(t, roles): 수입, 취소 아님, review 아님, offsetOf 없음, 커플 계좌 아님.
// - savedIn: 받는 계좌가 저축 계좌인 이동. 보낸 계좌도 저축 계좌면(저축 계좌끼리) 빼고, 저축 계좌에서 꺼낸 돈은 빼지 않는다.
// - yearSummary(txs, ctx, startDay, year, today): { rows: { period, summary }[] (기간 키가 그해 1월~12월인 기간. 예산·정산·PeriodNav 와 같은 키), total: { income, spent, saved, savingRate }, groups: Record<SpendGroup, number> }
describe('정산 요약(periodSummary)', () => {
  const sCats: Category[] = [
    { id: 'food', householdId: h, groupKey: 'living', name: '식비', sort: 0, archived: false },
    { id: 'rent', householdId: h, groupKey: 'fixed', name: '주거', sort: 0, archived: false },
    { id: 'couple', householdId: h, groupKey: 'couple', name: '커플통장', sort: 0, archived: false },
    { id: 'event', householdId: h, groupKey: 'irregular', name: '경조사', sort: 0, archived: false },
    { id: 'salary', householdId: h, groupKey: 'income', name: '월급', sort: 0, archived: false },
  ]
  const sAccounts = [acc('nh', 'salary'), acc('toss', 'living'), acc('moim', 'couple'), acc('park', 'emergency'), acc('dep', 'saving')]
  const sCtx = { categories: sCats, accounts: sAccounts }
  const p = periodByKey('2026-12', 1)
  const today = '2026-12-31'
  const food = tx('2026-12-03', 'food', 50000)
  const review = tx('2026-12-02', null, 100000, { kind: 'income', review: true })
  const fixture: Tx[] = [
    tx('2026-12-01', 'salary', 3000000, { kind: 'income', accountId: 'nh' }),
    review,
    food,
    tx('2026-12-04', null, 20000, { kind: 'income', offsetOf: food.id }),
    tx('2026-12-05', 'rent', 600000, { accountId: 'nh' }),
    tx('2026-12-06', 'couple', 300000, { accountId: 'nh', toAccountId: 'moim' }),
    tx('2026-12-07', null, 40000, { accountId: 'moim' }),
    tx('2026-12-08', 'event', 100000, { accountId: 'park' }),
    tx('2026-12-09', 'food', 70000, { canceledAt: '2026-12-09T05:00:00Z' }),
    tx('2026-12-10', 'food', 10000, { excluded: true }),
    tx('2026-12-11', null, 500000, { kind: 'transfer', accountId: 'nh', toAccountId: 'park' }),
    tx('2026-12-12', null, 200000, { kind: 'transfer', accountId: 'park', toAccountId: 'dep' }),
    tx('2026-12-13', null, 800000, { kind: 'transfer', accountId: 'nh', toAccountId: 'toss' }),
    tx('2026-12-14', null, 25000, { accountId: 'nh', review: true }),
    tx('2026-12-15', 'salary', 50000, { kind: 'income', accountId: 'moim' }),
  ]

  it('예시 픽스처의 수입, 내 지출, 저축, 저축률, 남은 돈, 예산 제외', () => {
    expect(periodSummary(fixture, sCtx, p, today)).toMatchObject({
      income: 3000000,
      spent: 1065000,
      saved: 500000,
      savingRate: 17,
      left: 1435000,
      excluded: 10000,
    })
  })

  it('저축 계좌에서 바로 낸 지출은 내 지출에만 들어가고 저축에서 빼지 않는다(꺼내 옮긴 돈과 같은 규칙)', () => {
    // 파킹에 500,000 넣고 파킹에서 경조사 100,000: 내 지출 100,000, 저축 500,000
    const direct = [
      tx('2026-12-01', 'salary', 1000000, { kind: 'income', accountId: 'nh' }),
      tx('2026-12-02', null, 500000, { kind: 'transfer', accountId: 'nh', toAccountId: 'park' }),
      tx('2026-12-03', 'event', 100000, { accountId: 'park' }),
    ]
    const a = periodSummary(direct, sCtx, p, today)!
    expect(a).toMatchObject({ income: 1000000, spent: 100000, saved: 500000, savingRate: 50, left: 400000 })
    // 파킹에서 생활비통장으로 꺼낸 뒤 쓰면 같은 숫자가 나온다
    const viaToss = [
      ...direct.slice(0, 2),
      tx('2026-12-03', null, 100000, { kind: 'transfer', accountId: 'park', toAccountId: 'toss' }),
      tx('2026-12-03', 'food', 100000, { accountId: 'toss' }),
    ]
    const b = periodSummary(viaToss, sCtx, p, today)!
    expect({ spent: b.spent, saved: b.saved, left: b.left }).toEqual({ spent: a.spent, saved: a.saved, left: a.left })
    // 넣은 돈 없이 저축 계좌에서만 쓰면 저축은 0이고 남은 돈은 수입 - 지출이다
    const only = [tx('2026-12-01', 'salary', 1000000, { kind: 'income', accountId: 'nh' }), tx('2026-12-03', 'event', 100000, { accountId: 'dep' })]
    expect(periodSummary(only, sCtx, p, today)).toMatchObject({ spent: 100000, saved: 0, savingRate: 0, left: 900000 })
  })

  it('묶음별 지출: 커플통장 안 지출은 빠지고 커플통장에 넣은 돈은 커플', () => {
    const s = periodSummary(fixture, sCtx, p, today)!
    expect(s.groups.living).toEqual({ spent: 40000, excluded: 10000 })
    expect(s.groups.fixed.spent).toBe(600000)
    expect(s.groups.couple.spent).toBe(300000)
    expect(s.groups.irregular.spent).toBe(100000)
    expect(s.groups.none.spent).toBe(25000)
  })

  it('커플통장 입금을 확인함에서 내 계좌에서 온 돈으로 처리하면 커플 묶음에 들어간다', () => {
    const dep = tx('2026-12-06', null, 300000, { kind: 'income', accountId: 'moim', review: true })
    const before = periodSummary([dep], sCtx, p, today)!
    expect(before.spent).toBe(0)
    expect(before.income).toBe(0)
    const r = resolveInbox(dep, { type: 'fromMine', fromAccountId: 'nh' }, sCtx, false)
    expect(r.tx).toMatchObject({ kind: 'expense', accountId: 'nh', toAccountId: 'moim', categoryId: 'couple', review: false })
    const s = periodSummary([r.tx!], sCtx, p, today)!
    expect(s.spent).toBe(300000)
    expect(s.groups.couple.spent).toBe(300000)
    expect(s.saved).toBe(0)
    expect(s.income).toBe(0)
    expect(spentByDate([r.tx!], sCtx, p, today).get('2026-12-06')).toBe(300000)
  })

  it('확인 전 입금은 수입에 안 들어가고, 확인 처리하면 그만큼 는다', () => {
    const confirmed = fixture.map((t) => (t.id === review.id ? { ...t, review: false, categoryId: 'salary' } : t))
    expect(periodSummary(confirmed, sCtx, p, today)!.income).toBe(3100000)
  })

  it('더치페이로 받은 돈은 지출을 줄인다. 받은 날이 오늘보다 뒤면 아직 줄이지 않는다', () => {
    const f = tx('2026-12-03', 'food', 50000)
    const early = [f, tx('2026-12-04', null, 20000, { kind: 'income', offsetOf: f.id })]
    expect(periodSummary(early, sCtx, p, today)!.groups.living.spent).toBe(30000)
    const late = [f, tx('2026-12-25', null, 20000, { kind: 'income', offsetOf: f.id })]
    const s = periodSummary(late, sCtx, p, '2026-12-20')!
    expect(s.groups.living.spent).toBe(50000)
    expect(s.spent).toBe(50000)
    expect(s.income).toBe(0)
  })

  it('취소된 지출, 커플통장 안 지출, 커플 계좌로 들어온 수입은 어느 합계에도 없다', () => {
    const txs = [
      tx('2026-12-09', 'food', 70000, { canceledAt: '2026-12-09T05:00:00Z' }),
      tx('2026-12-07', null, 40000, { accountId: 'moim' }),
      tx('2026-12-15', 'salary', 50000, { kind: 'income', accountId: 'moim' }),
    ]
    expect(periodSummary(txs, sCtx, p, today)).toMatchObject({ income: 0, spent: 0, saved: 0, excluded: 0, left: 0 })
  })

  it('내 지출은 기록 탭 쓴 돈(spentByDate 합, Records 합계식)과 같다', () => {
    for (const t of ['2026-12-10', '2026-12-31']) {
      const s = periodSummary(fixture, sCtx, p, t)!
      const byDate = [...spentByDate(fixture, sCtx, p, t).values()].reduce((a, b) => a + b, 0)
      const asOf = countedUntil(p, t)
      const net = netAmounts(fixture, asOf)
      const roles = roleOf(sAccounts)
      const records = fixture.filter((x) => inPeriod(x, p) && x.date <= asOf && isMySpend(x, roles)).reduce((a, x) => a + net(x), 0)
      expect(s.spent).toBe(byDate)
      expect(s.spent).toBe(records)
    }
  })

  it('생활비(예산 제외 뺀 값)는 홈 오늘 쓸 돈의 쓴 돈, 생활비 분석 합계와 같다', () => {
    const t = '2026-12-20'
    const s = periodSummary(fixture, sCtx, p, t)!
    const living = s.groups.living.spent - s.groups.living.excluded
    expect(living).toBe(dailyAllowance(fixture, sCtx, [], p, t).spent)
    expect(living).toBe(livingAnalysis(fixture, sCtx, p, t).total)
    expect(living).toBe(30000)
  })

  it('오늘이 기간 중간이면 오늘보다 뒤 날짜로 미리 적은 지출과 수입은 세지 않는다', () => {
    const t = '2026-12-20'
    const ahead = [...fixture, tx('2026-12-25', 'food', 99000), tx('2026-12-25', 'salary', 1000000, { kind: 'income', accountId: 'nh' })]
    expect(periodSummary(ahead, sCtx, p, t)).toEqual(periodSummary(fixture, sCtx, p, t))
  })

  it('미래 기간은 요약을 만들지 않는다', () => {
    expect(periodSummary(fixture, sCtx, periodByKey('2027-01', 1), today)).toBeNull()
  })

  it('저축: 저축 계좌로 옮긴 돈만, 저축 계좌끼리와 생활비 계좌로 옮긴 돈과 취소된 이동은 빼고', () => {
    const txs = [
      tx('2026-12-11', null, 500000, { kind: 'transfer', accountId: 'nh', toAccountId: 'park' }),
      tx('2026-12-12', null, 200000, { kind: 'transfer', accountId: 'park', toAccountId: 'dep' }),
      tx('2026-12-13', null, 800000, { kind: 'transfer', accountId: 'nh', toAccountId: 'toss' }),
      tx('2026-12-14', null, 300000, { kind: 'transfer', accountId: 'nh', toAccountId: 'dep', canceledAt: '2026-12-14T05:00:00Z' }),
    ]
    expect(savedIn(txs, sAccounts, p)).toBe(500000)
    expect(savedIn(txs, sAccounts, { start: p.start, end: '2026-12-11' })).toBe(500000)
    expect(savedIn(txs, sAccounts, { start: p.start, end: '2026-12-10' })).toBe(0)
    expect(periodSummary(txs, sCtx, p, today)!.saved).toBe(500000)
  })

  it('저축 계좌에서 꺼낸 돈은 저축에서 빼지 않는다(저축 계좌끼리 옮긴 돈만 뺀다)', () => {
    const txs = [
      tx('2026-12-01', 'salary', 3000000, { kind: 'income', accountId: 'nh' }),
      tx('2026-12-02', null, 300000, { kind: 'transfer', accountId: 'nh', toAccountId: 'park' }),
      tx('2026-12-05', null, 300000, { kind: 'transfer', accountId: 'park', toAccountId: 'toss' }),
      tx('2026-12-06', 'food', 300000, { accountId: 'toss' }),
      tx('2026-12-08', null, 50000, { kind: 'transfer', accountId: 'dep', toAccountId: 'park' }),
    ]
    expect(savedIn(txs, sAccounts, p)).toBe(300000)
    const s = periodSummary(txs, sCtx, p, today)!
    expect(s.saved).toBe(300000)
    expect(s.spent).toBe(300000)
    expect(s.left).toBe(2400000)
    expect(s.savingRate).toBe(10)
  })

  it('저축 계좌에서 꺼내기만 하면 저축은 0이고 음수가 되지 않는다', () => {
    const txs = [
      tx('2026-12-01', 'salary', 1000000, { kind: 'income', accountId: 'nh' }),
      tx('2026-12-03', null, 400000, { kind: 'transfer', accountId: 'park', toAccountId: 'toss' }),
    ]
    const s = periodSummary(txs, sCtx, p, today)!
    expect(s.saved).toBe(0)
    expect(s.left).toBe(1000000)
    expect(s.savingRate).toBe(0)
  })

  it('수입이 0이면 저축률은 null, 남은 돈은 -(지출 + 저축)', () => {
    const txs = [
      tx('2026-12-05', 'rent', 600000, { accountId: 'nh' }),
      tx('2026-12-11', null, 500000, { kind: 'transfer', accountId: 'nh', toAccountId: 'park' }),
    ]
    const s = periodSummary(txs, sCtx, p, today)!
    expect(s.savingRate).toBeNull()
    expect(s.left).toBe(-1100000)
  })

  it('미분류: 카테고리 없이 월급 계좌에서 나간 지출은 none, 생활비 계좌에서 나간 지출은 living', () => {
    const groups = groupOf(sCats)
    const roles = roleOf(sAccounts)
    expect(spendGroupOf(tx('2026-12-14', null, 25000, { accountId: 'nh', review: true }), groups, roles)).toBe('none')
    expect(spendGroupOf(tx('2026-12-14', null, 7000), groups, roles)).toBe('living')
    expect(spendGroupOf(tx('2026-12-14', 'rent', 600000, { accountId: 'nh' }), groups, roles)).toBe('fixed')
    expect(spendGroupOf(tx('2026-12-14', 'couple', 300000, { accountId: 'nh', toAccountId: 'moim' }), groups, roles)).toBe('couple')
    expect(spendGroupOf(tx('2026-12-14', 'event', 100000, { accountId: 'park' }), groups, roles)).toBe('irregular')
    const s = periodSummary([tx('2026-12-14', null, 7000)], sCtx, p, today)!
    expect(s.groups.living.spent).toBe(7000)
  })

  it('지운 카테고리나 수입 카테고리를 가진 지출은 none', () => {
    const groups = groupOf(sCats)
    const roles = roleOf(sAccounts)
    expect(spendGroupOf(tx('2026-12-14', 'gone', 9000), groups, roles)).toBe('none')
    expect(spendGroupOf(tx('2026-12-14', 'salary', 9000), groups, roles)).toBe('none')
    expect(periodSummary([tx('2026-12-14', 'gone', 9000)], sCtx, p, today)!.groups.none.spent).toBe(9000)
  })

  it('isMyIncome: 확인 전, 더치페이, 취소, 커플 계좌 수입은 내 수입이 아니다', () => {
    const roles = roleOf(sAccounts)
    expect(isMyIncome(tx('2026-12-01', 'salary', 1, { kind: 'income', accountId: 'nh' }), roles)).toBe(true)
    expect(isMyIncome(tx('2026-12-01', null, 1, { kind: 'income', review: true }), roles)).toBe(false)
    expect(isMyIncome(tx('2026-12-01', null, 1, { kind: 'income', offsetOf: 'x' }), roles)).toBe(false)
    expect(isMyIncome(tx('2026-12-01', 'salary', 1, { kind: 'income', canceledAt: '2026-12-02T00:00:00Z' }), roles)).toBe(false)
    expect(isMyIncome(tx('2026-12-01', 'salary', 1, { kind: 'income', accountId: 'moim' }), roles)).toBe(false)
    expect(isMyIncome(tx('2026-12-01', 'food', 1), roles)).toBe(false)
  })

  describe('연간(yearSummary)', () => {
    it('시작일 25, 2027년, 오늘 3/10: 기간 키가 2027-01~12인 12행, 1월 행은 12/25~1/24, 3월 행은 오늘까지만, 4월 행부터 비움', () => {
      // 2027-03-15 는 오늘 뒤라 세지 않는다
      const txs = [tx('2026-12-28', 'food', 3000), tx('2027-02-01', 'food', 5000), tx('2027-03-05', 'food', 10000), tx('2027-03-15', 'food', 20000)]
      const y = yearSummary(txs, sCtx, 25, 2027, '2027-03-10')
      expect(y.rows).toHaveLength(12)
      expect(y.rows.map((r) => r.period.key)).toEqual(Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}`))
      expect(y.rows[0].period).toMatchObject({ key: '2027-01', start: '2026-12-25', end: '2027-01-24' })
      expect(y.rows[0].summary!.spent).toBe(3000)
      expect(y.rows[1].period).toMatchObject({ key: '2027-02', start: '2027-01-25', end: '2027-02-24' })
      expect(y.rows[1].summary!.spent).toBe(5000)
      expect(y.rows[2].period).toMatchObject({ key: '2027-03', start: '2027-02-25', end: '2027-03-24' })
      expect(y.rows[2].summary!.spent).toBe(10000)
      for (const r of y.rows.slice(3)) expect(r.summary).toBeNull()
      expect(y.total.spent).toBe(18000)
    })

    it('시작일 15와 16 경계: 행은 늘 기간 키 그해 1~12월이고, 16일부터는 1월 기간이 지난해 12월에 시작한다', () => {
      const y15 = yearSummary([], sCtx, 15, 2026, '2026-12-31')
      expect(y15.rows[0].period).toMatchObject({ key: '2026-01', start: '2026-01-15', end: '2026-02-14' })
      expect(y15.rows[11].period).toMatchObject({ key: '2026-12', start: '2026-12-15', end: '2027-01-14' })
      const y16 = yearSummary([], sCtx, 16, 2026, '2026-12-31')
      expect(y16.rows[0].period).toMatchObject({ key: '2026-01', start: '2025-12-16', end: '2026-01-15' })
      expect(y16.rows[11].period).toMatchObject({ key: '2026-12', start: '2026-11-16', end: '2026-12-15' })
      // 2026-12-20 지출은 시작일 16이면 키 2027-01 기간이라 2027 연간 1월 행에 있고 2026 연간에는 없다
      const txs = [tx('2026-12-20', 'food', 7000)]
      expect(yearSummary(txs, sCtx, 16, 2026, '2026-12-31').total.spent).toBe(0)
      expect(yearSummary(txs, sCtx, 16, 2027, '2027-03-10').rows[0].summary!.spent).toBe(7000)
    })

    it('연간 행은 같은 날짜의 periodOf 와 같은 기간이다(정산·계획 머리와 같은 이름)', () => {
      for (const sd of [1, 15, 16, 25, 28]) {
        const y = yearSummary([], sCtx, sd, 2027, '2027-12-31')
        for (const r of y.rows) expect(periodOf(r.period.start, sd)).toEqual(r.period)
      }
    })

    it('시작일 1, 2026년, 오늘 12/31: 합계는 12행 합, 저축률은 합계 기준, 묶음은 행별 합', () => {
      const txs = [
        tx('2026-01-25', 'salary', 3000000, { kind: 'income', accountId: 'nh' }),
        tx('2026-06-25', 'salary', 3000000, { kind: 'income', accountId: 'nh' }),
        tx('2026-01-26', null, 100000, { kind: 'transfer', accountId: 'nh', toAccountId: 'park' }),
        tx('2026-06-26', null, 900000, { kind: 'transfer', accountId: 'nh', toAccountId: 'dep' }),
        tx('2026-01-10', 'food', 40000),
        tx('2026-06-10', 'food', 60000),
        tx('2026-06-05', 'rent', 600000, { accountId: 'nh' }),
        tx('2026-12-06', 'couple', 300000, { accountId: 'nh', toAccountId: 'moim' }),
        tx('2026-09-08', 'event', 100000, { accountId: 'park' }),
      ]
      const y = yearSummary(txs, sCtx, 1, 2026, '2026-12-31')
      const sum = (k: 'income' | 'spent' | 'saved') => y.rows.reduce((a, r) => a + (r.summary?.[k] ?? 0), 0)
      // 9월 파킹에서 낸 경조사 100,000 은 내 지출에만 들어가고 저축에서 빼지 않는다
      expect(y.total).toEqual({ income: 6000000, spent: 1100000, saved: 1000000, savingRate: 17 })
      expect(y.total.income).toBe(sum('income'))
      expect(y.total.spent).toBe(sum('spent'))
      expect(y.total.saved).toBe(sum('saved'))
      // 행별 저축률: 1월 100000/3000000 = 3, 6월 900000/3000000 = 30. 합계는 행 저축률 평균이 아니라 합계로 다시 계산한다
      expect(y.rows[0].summary!.savingRate).toBe(3)
      expect(y.rows[5].summary!.savingRate).toBe(30)
      expect(y.rows[1].summary!.savingRate).toBeNull()
      expect(y.rows[8].summary!.saved).toBe(0)
      expect(y.groups).toMatchObject({ living: 100000, fixed: 600000, couple: 300000, irregular: 100000, none: 0 })
    })

    it('수입이 하나도 없으면 합계 저축률은 null', () => {
      expect(yearSummary([tx('2026-03-03', 'food', 1000)], sCtx, 1, 2026, '2026-12-31').total.savingRate).toBeNull()
    })

    it('연도가 바뀌는 기간: 시작일 25면 2026-12-28 지출은 2027 연간 1월 행에 있고 2026 연간에는 없다', () => {
      const txs = [tx('2026-12-28', 'food', 10000)]
      const y27 = yearSummary(txs, sCtx, 25, 2027, '2027-03-10')
      expect(y27.rows[0].period).toMatchObject({ key: '2027-01', start: '2026-12-25', end: '2027-01-24' })
      expect(y27.rows[0].summary!.spent).toBe(10000)
      expect(yearSummary(txs, sCtx, 25, 2026, '2027-03-10').total.spent).toBe(0)
    })
  })
})

describe('자주 쓰는 항목(frequentItems)', () => {
  const today = '2026-12-26'
  const named = (id: string, name: string, role: Account['role'], archived = false): Account => ({ ...acc(id, role), name, archived })
  const fCtx = {
    categories: [
      { id: 'food', householdId: h, groupKey: 'living', name: '식비', sort: 0, archived: false },
      { id: 'cafe', householdId: h, groupKey: 'living', name: '카페', sort: 0, archived: false },
      { id: 'gone', householdId: h, groupKey: 'living', name: '지운카테', sort: 0, archived: true },
      { id: 'salary', householdId: h, groupKey: 'income', name: '월급', sort: 0, archived: false },
      // 기본 카테고리처럼 생활 기타와 고정 기타, 커플 계좌와 이름이 같은 커플 카테고리
      { id: 'etcL', householdId: h, groupKey: 'living', name: '기타', sort: 0, archived: false },
      { id: 'etcF', householdId: h, groupKey: 'fixed', name: '기타', sort: 0, archived: false },
      { id: 'coupleCat', householdId: h, groupKey: 'couple', name: '커플통장', sort: 0, archived: false },
    ] as Category[],
    accounts: [named('toss', '토스', 'living'), named('nh', '농협', 'salary'), named('moim', '커플통장', 'couple'), named('old', '숨긴', 'living', true)],
  }
  /** 손 입력 지출. 기본은 식비/토스 */
  const m = (date: string, memo: string, amount: number, more: Partial<Tx> = {}) =>
    baseTx(date, 'food', amount, { memo, ...more })
  const run = (txs: Tx[]) => frequentItems(txs, fCtx, today)

  it('기간 90일, 최대 6개', () => {
    expect(FREQUENT_DAYS).toBe(90)
    expect(FREQUENT_LIMIT).toBe(6)
  })

  it('같은 묶음 3건은 1개로, 금액은 가장 최근 기록', () => {
    const r = run([m('2026-12-01', '점심', 9000), m('2026-12-20', '점심', 9500), m('2026-12-10', '점심', 8000)])
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ label: '점심', amount: 9500, count: 3, groupKey: 'living', categoryId: 'food', accountId: 'toss', memo: '점심' })
    expect(r[0].key).toBe('food|toss|점심')
  })

  it('기록이 없으면 빈 배열', () => {
    expect(run([])).toEqual([])
  })

  it('알림으로 들어온 기록만 있으면 빈 배열', () => {
    expect(run([m('2026-12-20', '점심', 9000, { source: 'notification' }), m('2026-12-21', '점심', 9000, { source: 'notification' })])).toEqual([])
  })

  it('오늘 포함 90일: 9-28 은 넣고 9-27 은 뺀다', () => {
    // 9-28 ~ 12-26 이 오늘 포함 90일이다
    expect(run([m('2026-09-28', '점심', 9000)])).toHaveLength(1)
    expect(run([m('2026-09-27', '점심', 9000)])).toEqual([])
  })

  it('앞날짜로 적은 기록도 넣는다', () => {
    expect(run([m('2026-12-30', '점심', 9000)])).toHaveLength(1)
  })

  it('취소된 기록과 확인 전 기록은 뺀다', () => {
    expect(run([m('2026-12-20', '점심', 9000, { canceledAt: '2026-12-20T03:00:00Z' })])).toEqual([])
    expect(run([m('2026-12-20', '점심', 9000, { review: true })])).toEqual([])
  })

  it('손 입력 수입과 이동은 뺀다', () => {
    expect(run([baseTx('2026-12-20', 'salary', 3000000, { kind: 'income', accountId: 'nh', memo: '월급' })])).toEqual([])
    expect(run([baseTx('2026-12-20', null, 100000, { kind: 'transfer', accountId: 'nh', toAccountId: 'toss', memo: '생활비' })])).toEqual([])
  })

  it('숨긴 계좌, 지운 카테고리, 없는 카테고리 id 는 뺀다', () => {
    expect(run([m('2026-12-20', '점심', 9000, { accountId: 'old' })])).toEqual([])
    expect(run([baseTx('2026-12-20', 'gone', 9000, { memo: '점심' })])).toEqual([])
    expect(run([baseTx('2026-12-20', 'nope', 9000, { memo: '점심' })])).toEqual([])
  })

  it('수입 카테고리가 붙은 지출은 뺀다', () => {
    expect(run([baseTx('2026-12-20', 'salary', 9000, { memo: '점심' })])).toEqual([])
  })

  it('카테고리 없음: 생활비 계좌면 빼고, 커플통장 계좌면 넣는다', () => {
    expect(run([baseTx('2026-12-20', null, 9000, { accountId: 'toss' })])).toEqual([])
    const r = run([baseTx('2026-12-20', null, 30000, { accountId: 'moim' })])
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ groupKey: 'living', categoryId: null, accountId: 'moim', label: '커플통장에서 쓴 돈', amount: 30000 })
  })

  it('계좌 없음 + 식비는 넣는다', () => {
    const r = run([m('2026-12-20', '점심', 9000, { accountId: null })])
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ accountId: null, categoryId: 'food', label: '점심' })
  })

  it('많이 쓴 순: A 2건, B 3건이면 B 가 앞', () => {
    const r = run([
      m('2026-12-24', 'A', 1000), m('2026-12-25', 'A', 1000),
      m('2026-12-01', 'B', 2000), m('2026-12-02', 'B', 2000), m('2026-12-03', 'B', 2000),
    ])
    expect(r.map((i) => i.memo)).toEqual(['B', 'A'])
  })

  it('횟수가 같으면 가장 최근 기록이 늦은 쪽이 앞', () => {
    const r = run([m('2026-12-10', 'A', 1000), m('2026-12-01', 'B', 2000), m('2026-12-20', 'B', 2000), m('2026-12-15', 'A', 1000)])
    expect(r.map((i) => i.memo)).toEqual(['B', 'A'])
  })

  it('서로 다른 묶음 8개면 6개만', () => {
    const txs = Array.from({ length: 8 }, (_, i) => m(`2026-12-${String(10 + i)}`, `항목${i}`, 1000 + i))
    expect(run(txs)).toHaveLength(6)
  })

  it('같은 날 2건이면 createdAt 이 늦은 기록의 금액', () => {
    const r = run([
      m('2026-12-20', '점심', 7000, { createdAt: '2026-12-20T05:00:00Z' }),
      m('2026-12-20', '점심', 8000, { createdAt: '2026-12-20T01:00:00Z' }),
    ])
    expect(r[0].amount).toBe(7000)
  })

  it('결제수단은 가장 최근 기록 값', () => {
    const r = run([m('2026-12-01', '점심', 9000, { payMethod: 'card' }), m('2026-12-20', '점심', 9000, { payMethod: 'cash' })])
    expect(r[0].payMethod).toBe('cash')
  })

  it("메모 ' 점심 ' 과 '점심' 은 같은 묶음", () => {
    const r = run([m('2026-12-01', ' 점심 ', 9000), m('2026-12-20', '점심', 9500)])
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ memo: '점심', count: 2, label: '점심' })
  })

  it('같은 메모가 카테고리만 다르면 카테고리 이름으로 구분', () => {
    const r = run([m('2026-12-20', '점심', 9000), m('2026-12-21', '점심', 5000, { categoryId: 'cafe' })])
    expect(r.map((i) => i.label).sort()).toEqual(['점심 · 식비', '점심 · 카페'])
  })

  it('같은 메모·카테고리가 계좌만 다르면 계좌 이름으로 구분', () => {
    const r = run([m('2026-12-20', '점심', 9000), m('2026-12-21', '점심', 9000, { accountId: 'nh' })])
    expect(r.map((i) => i.label).sort()).toEqual(['점심 · 농협', '점심 · 토스'])
  })

  it('메모 없는 식비/토스는 카테고리 이름', () => {
    expect(run([m('2026-12-20', '', 9000)])[0].label).toBe('식비')
  })

  it('카테고리 이름이 같으면(생활 기타, 고정 기타) 묶음 이름까지 붙여 구분', () => {
    const r = run([m('2026-12-20', '점심', 9000, { categoryId: 'etcL' }), m('2026-12-21', '점심', 9000, { categoryId: 'etcF' })])
    expect(r.map((i) => i.label).sort()).toEqual(['점심 · 고정비 기타', '점심 · 생활비 기타'])
  })

  it('카테고리 2개 x 계좌 2개면 카테고리와 계좌 이름을 함께 붙인다', () => {
    const r = run([
      m('2026-12-20', '점심', 9000),
      m('2026-12-20', '점심', 9000, { accountId: 'nh' }),
      m('2026-12-20', '점심', 5000, { categoryId: 'cafe' }),
      m('2026-12-20', '점심', 5000, { categoryId: 'cafe', accountId: 'nh' }),
    ])
    expect(r.map((i) => i.label).sort()).toEqual(['점심 · 식비 · 농협', '점심 · 식비 · 토스', '점심 · 카페 · 농협', '점심 · 카페 · 토스'])
  })

  it('커플통장 입금과 커플통장 안 지출은 이름이 다르다', () => {
    const r = run([baseTx('2026-12-20', 'coupleCat', 300000), baseTx('2026-12-21', null, 30000, { accountId: 'moim' })])
    expect(r.map((i) => i.label).sort()).toEqual(['커플통장', '커플통장에서 쓴 돈'])
  })

  it('메모가 같아도 커플통장 안 지출은 구분된다', () => {
    const r = run([m('2026-12-20', '점심', 9000), m('2026-12-21', '점심', 20000, { categoryId: null, accountId: 'moim' })])
    expect(r.map((i) => i.label).sort()).toEqual(['점심 · 식비', '점심 · 커플통장에서 쓴 돈'])
  })

  it('계좌·카테고리 이름까지 같아도 라벨은 겹치지 않는다', () => {
    const ctx = { ...fCtx, accounts: [...fCtx.accounts, named('toss2', '토스', 'living')] }
    const r = frequentItems([m('2026-12-20', '점심', 9000), m('2026-12-21', '점심', 9000, { accountId: 'toss2' })], ctx, today)
    expect(new Set(r.map((i) => i.label)).size).toBe(2)
  })

  it('라벨 구분은 6개로 자른 뒤 결과 안에서만 따진다', () => {
    const txs: Tx[] = []
    // 2건씩 쓴 묶음 6개
    for (let i = 0; i < 6; i++) {
      txs.push(m('2026-12-20', `항목${i}`, 1000), m('2026-12-21', `항목${i}`, 1000))
    }
    // '항목0' 과 이름이 같지만 1건뿐이라 7번째로 밀려나는 카페 묶음
    txs.push(m('2026-12-22', '항목0', 3000, { categoryId: 'cafe' }))
    const r = run(txs)
    expect(r).toHaveLength(6)
    expect(r.every((i) => i.categoryId === 'food')).toBe(true)
    expect(r.find((i) => i.memo === '항목0')!.label).toBe('항목0')
  })
})

describe('자주 쓰는 항목 이름이 갈리지 않을 때', () => {
  it('긴 접미사 대신 번호로 가른다', async () => {
    const { frequentItems } = await import('./calc')
    const cats = [{ id: 'food', householdId: 'h', name: '식비', groupKey: 'living', sort: 0, archived: false }]
    const accounts = [{ id: 'toss', householdId: 'h', name: '토스', role: 'living', bank: '토스뱅크', matchText: '', balance: null, balanceAt: null, archived: false, sort: 0 }]
    const base = { householdId: 'h', kind: 'expense', accountId: 'toss', toAccountId: null, categoryId: 'food', merchant: '', canceledAt: null, review: false, memberId: 'm', payMethod: 'card', payMemberId: null, source: 'manual', raw: null, excluded: false, offsetOf: null, amount: 9000, date: '2026-12-20' }
    const txs = [{ ...base, id: 'a', memo: '식비', createdAt: '2026-12-20T01:00:00Z' }, { ...base, id: 'b', memo: '', createdAt: '2026-12-20T02:00:00Z' }]
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const labels = frequentItems(txs as any, { accounts, categories: cats, members: [] } as any, '2026-12-26').map((i) => i.label)
    expect(labels.sort()).toEqual(['식비', '식비 2'])
  })
})

// 정리 묶음 6: 커플통장은 별도 장부라 커플통장에서 저축 계좌로 옮긴 돈은 저축에서 뺀다(넣을 때 이미 커플 지출로 셈).
// savedIn = transferredTo(txs, p, 저축 계좌, 저축 계좌 ∪ 커플 계좌). 숨긴 계좌도 역할로 본다.
describe('저축에서 커플통장에서 옮긴 돈 빼기(savedIn)', () => {
  const p = periodByKey('2026-12', 1)
  const sCats: Category[] = [...cats, { id: 'salary', householdId: h, groupKey: 'income', name: '월급', sort: 0, archived: false }]
  const sAccounts = [acc('nh', 'salary'), acc('toss', 'living'), acc('moim', 'couple'), acc('park', 'emergency'), acc('dep', 'saving')]
  const sCtx = { categories: sCats, accounts: sAccounts }
  const moves = [
    tx('2026-12-02', null, 100000, { kind: 'transfer', accountId: 'toss', toAccountId: 'park' }),
    tx('2026-12-03', null, 50000, { kind: 'transfer', accountId: 'moim', toAccountId: 'park' }),
    tx('2026-12-04', null, 30000, { kind: 'transfer', accountId: 'park', toAccountId: 'dep' }),
  ]

  it('생활비→비상금 100,000, 커플→비상금 50,000, 비상금→적금 30,000 이면 100,000', () => {
    expect(savedIn(moves, sAccounts, p)).toBe(100000)
  })
  it('숨긴 커플통장에서 옮긴 돈도 뺀다', () => {
    const hidden = sAccounts.map((a) => (a.id === 'moim' ? { ...a, archived: true } : a))
    expect(savedIn(moves, hidden, p)).toBe(100000)
  })
  it('정산 요약의 저축과 남은 돈도 같은 규칙', () => {
    const txs = [tx('2026-12-01', 'salary', 1000000, { kind: 'income', accountId: 'nh' }), ...moves]
    expect(periodSummary(txs, sCtx, p, '2026-12-31')).toMatchObject({ income: 1000000, spent: 0, saved: 100000, savingRate: 10, left: 900000 })
  })
})

// 정리 묶음 9(현재 동작 고정, DESIGN.md 4장 한계 문장의 근거). 코드는 바꾸지 않는다.
// 농협(월급 계좌)으로 받은 더치페이를 오늘 토스에서 낸 지출에 연결하면, 오늘 쓴 돈과 하루치에 되돌리는 금액에서 같이 빠진다.
describe('농협으로 받은 더치페이와 오늘 쓸 돈(한계)', () => {
  const p = periodByKey('2026-12', 1)
  const today = '2026-12-22' // 오늘 포함 남은 날 10일
  const at = '2026-12-22T03:00:00Z'
  const meal = tx(today, 'food', 30000, { source: 'notification' })
  const back = tx(today, null, 15000, { kind: 'income', accountId: 'nh', offsetOf: meal.id, payMethod: 'transfer' })

  it('더치페이가 있으면 하루치 8,500, 오늘 쓴 돈 15,000, 오늘 쓸 돈 -6,500', () => {
    expect(dailyAllowance([meal, back], withToss(70000, at), budgets, p, today)).toMatchObject({
      mode: 'balance', perDay: 8500, spentToday: 15000, todayLeft: -6500,
    })
  })
  it('더치페이가 없으면 하루치 10,000, 오늘 쓸 돈 -20,000(오늘 쓸 돈은 낮아지지 않는다)', () => {
    expect(dailyAllowance([meal], withToss(70000, at), budgets, p, today)).toMatchObject({
      mode: 'balance', perDay: 10000, spentToday: 30000, todayLeft: -20000,
    })
  })
})
