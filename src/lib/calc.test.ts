import { describe, expect, it } from 'vitest'
import { dailyAllowance, livingBudget, savedIn, spentByCategory } from './calc'
import { periodByKey, periodOf, shiftKey } from './period'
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

describe('오늘 쓸 돈', () => {
  const h = 'h'
  const cats: Category[] = [
    { id: 'food', householdId: h, groupKey: 'living', name: '식비', sort: 0, archived: false },
    { id: 'rent', householdId: h, groupKey: 'fixed', name: '주거', sort: 0, archived: false },
    { id: 'couple', householdId: h, groupKey: 'couple', name: '커플통장', sort: 0, archived: false },
  ]
  const acc = (id: string, role: Account['role']): Account => ({
    id, householdId: h, memberId: 'm', name: id, role, bank: '', matchText: '', balance: null, balanceAt: null, sort: 0, archived: false, createdAt: '',
  })
  const accounts = [acc('nh', 'salary'), acc('toss', 'living'), acc('moim', 'couple'), acc('park', 'emergency')]
  const ctx = { categories: cats, accounts }
  const budgets: Budget[] = [
    { id: 'b1', householdId: h, period: '2026-12', categoryId: 'food', accountId: null, memberId: 'm', amount: 310000 },
    { id: 'b2', householdId: h, period: '2026-12', categoryId: 'rent', accountId: null, memberId: 'm', amount: 600000 },
  ]
  const tx = (date: string, categoryId: string | null, amount: number, more: Partial<Tx> = {}): Tx => ({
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
    expect(spentByCategory(txs, ctx, p).size).toBe(0)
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
