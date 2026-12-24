import { describe, expect, it } from 'vitest'
import * as calc from './calc'
import {
  BALANCE_STALE_DAYS,
  dailyAllowance,
  lastPeriodSameRange,
  livingAnalysis,
  livingBudget,
  livingByCategory,
  merchantRanking,
  savedIn,
  spentByCategory,
  spentByDate,
} from './calc'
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

  it('저축 계좌끼리 옮긴 돈(비상금에서 적금으로)도 저축으로 센다', () => {
    const saving = { categories: cats, accounts: [...two.accounts, acc('deposit', 'saving')] }
    const txs = [tx('2026-12-04', null, 150000, { kind: 'transfer', accountId: 'park', toAccountId: 'deposit' })]
    expect(savedIn(txs, saving.accounts, p)).toBe(150000)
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
