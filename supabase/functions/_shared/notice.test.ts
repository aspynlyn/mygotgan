import { describe, expect, it } from 'vitest'
import type { Budget, Category, Tx } from '../../../src/lib/types'
import { paymentNotice } from './notice'

const today = '2026-12-22' // 12월 기간(1일 시작)에서 오늘 포함 남은 날 10일
const categories: Category[] = [
  { id: 'cafe', householdId: 'h', groupKey: 'variable', name: '카페', sort: 0, archived: false },
  { id: 'park', householdId: 'h', groupKey: 'saving', name: '파킹통장', sort: 0, archived: false },
]
const budgets: Budget[] = [{ id: 'b', householdId: 'h', period: '2026-12', categoryId: 'cafe', memberId: 'm', amount: 100000 }]
const tx = (amount: number, categoryId: string | null, memo = ''): Tx => ({
  id: crypto.randomUUID(),
  householdId: 'h',
  date: today,
  categoryId,
  amount,
  memberId: 'm',
  payMethod: 'transfer',
  payMemberId: null,
  memo,
  source: 'notification',
  raw: null,
  excluded: false,
  createdAt: '',
})
const base = { startDay: 1, categories, budgets, today }

describe('paymentNotice', () => {
  it('변동지출이면 오늘 쓸 돈을 같이 알려준다', () => {
    const t = tx(4500, 'cafe')
    // 예산 10만 원 / 남은 10일 = 하루 1만 원, 오늘 4,500원 → 5,500원 남음
    expect(paymentNotice({ ...base, tx: t, transactions: [t] })).toBe('카페 4,500원 기록했어요. 오늘 쓸 돈 5,500원 남았어요.')
  })

  it('오늘 쓸 돈을 넘으면 넘은 만큼 알려준다', () => {
    const t = tx(12000, 'cafe')
    expect(paymentNotice({ ...base, tx: t, transactions: [t] })).toBe('카페 12,000원 기록했어요. 오늘 쓸 돈보다 2,000원 더 썼어요.')
  })

  it('저축처럼 변동지출이 아니면 기록만 알린다', () => {
    const t = tx(300000, 'park')
    expect(paymentNotice({ ...base, tx: t, transactions: [t] })).toBe('파킹통장 300,000원 기록했어요.')
  })

  it('미분류면 메모와 함께 미분류라고 알린다', () => {
    const t = tx(2, null, '홍길동')
    expect(paymentNotice({ ...base, tx: t, transactions: [t] })).toBe('2원(홍길동) 기록했어요. 아직 미분류예요.')
  })
})
