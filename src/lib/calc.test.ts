import { describe, expect, it } from 'vitest'
import { dailyAllowance } from './calc'
import { periodByKey, periodOf, shiftKey } from './period'
import type { Budget, Category, Tx } from './types'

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
    { id: 'food', householdId: h, groupKey: 'variable', name: '식비', sort: 0, archived: false },
    { id: 'rent', householdId: h, groupKey: 'fixed', name: '주거', sort: 0, archived: false },
  ]
  const budgets: Budget[] = [
    { id: 'b1', householdId: h, period: '2026-12', categoryId: 'food', memberId: 'm', amount: 310000 },
    { id: 'b2', householdId: h, period: '2026-12', categoryId: 'rent', memberId: 'm', amount: 600000 },
  ]
  const tx = (date: string, categoryId: string, amount: number, excluded = false): Tx => ({
    id: date + categoryId + amount,
    householdId: h,
    date,
    categoryId,
    amount,
    memberId: 'm',
    payMethod: 'card',
    payMemberId: 'm',
    memo: '',
    source: 'manual',
    raw: null,
    excluded,
    createdAt: '',
  })
  const p = periodByKey('2026-12', 1)

  it('아무것도 안 썼으면 예산을 남은 날로 나눈다', () => {
    const a = dailyAllowance([], cats, budgets, p, '2026-12-01')
    expect(a).toMatchObject({ budget: 310000, daysLeft: 31, perDay: 10000, todayLeft: 10000 })
  })
  it('어제까지 쓴 돈으로 하루치를 다시 나누고, 오늘 쓴 돈을 뺀다', () => {
    const txs = [tx('2026-12-10', 'food', 90000), tx('2026-12-16', 'food', 4000)]
    const a = dailyAllowance(txs, cats, budgets, p, '2026-12-16')
    // (310000 - 90000) / 16일 = 13750
    expect(a).toMatchObject({ daysLeft: 16, perDay: 13750, spentToday: 4000, todayLeft: 9750, left: 216000 })
  })
  it('고정지출과 예산 제외 건은 세지 않는다', () => {
    const txs = [tx('2026-12-05', 'rent', 600000), tx('2026-12-06', 'food', 200000, true)]
    const a = dailyAllowance(txs, cats, budgets, p, '2026-12-16')
    expect(a.spent).toBe(0)
  })
  it('예산을 넘기면 하루치는 0, 오늘 남은 돈은 음수', () => {
    const txs = [tx('2026-12-10', 'food', 400000), tx('2026-12-16', 'food', 5000)]
    const a = dailyAllowance(txs, cats, budgets, p, '2026-12-16')
    expect(a).toMatchObject({ perDay: 0, todayLeft: -5000, left: -95000 })
  })
  it('지난 기간은 남은 날이 0', () => {
    expect(dailyAllowance([], cats, budgets, p, '2027-01-03')).toMatchObject({ state: 'after', daysLeft: 0 })
  })
})
