import { describe, expect, it } from 'vitest'
import type { Account, Budget, Category, Tx } from '../../../src/lib/types'
import { paymentNotice } from './notice'

const today = '2026-12-22' // 12월 기간(1일 시작)에서 오늘 포함 남은 날 10일
const categories: Category[] = [
  { id: 'cafe', householdId: 'h', groupKey: 'living', name: '카페·간식', sort: 0, archived: false },
  { id: 'rent', householdId: 'h', groupKey: 'fixed', name: '주거', sort: 0, archived: false },
]
const acc = (id: string, role: Account['role'], name = id): Account => ({
  id, householdId: 'h', memberId: 'm', name, role, bank: '', matchText: '', balance: null, balanceAt: null, sort: 0, archived: false, createdAt: '',
})
const accounts = [acc('nh', 'salary'), acc('toss', 'living'), acc('moim', 'couple'), acc('park', 'emergency', '파킹통장')]
const budgets: Budget[] = [{ id: 'b', householdId: 'h', period: '2026-12', categoryId: 'cafe', accountId: null, memberId: 'm', amount: 100000 }]
const tx = (amount: number, categoryId: string | null, more: Partial<Tx> = {}): Tx => ({
  id: crypto.randomUUID(),
  householdId: 'h',
  date: today,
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
  payMemberId: null,
  memo: '',
  source: 'notification',
  raw: null,
  excluded: false,
  createdAt: '',
  ...more,
})
const base = { startDay: 1, categories, accounts, budgets, today }

describe('paymentNotice', () => {
  it('생활비면 오늘 쓸 돈을 같이 알려준다', () => {
    const t = tx(4500, 'cafe')
    // 예산 10만 원 / 남은 10일 = 하루 1만 원, 오늘 4,500원 → 5,500원 남음
    expect(paymentNotice({ ...base, tx: t, transactions: [t] })).toBe('카페·간식 4,500원 기록했어요. 오늘 쓸 돈 5,500원 남았어요.')
  })
  it('오늘 쓸 돈을 넘으면 넘은 만큼 알려준다', () => {
    const t = tx(12000, 'cafe')
    expect(paymentNotice({ ...base, tx: t, transactions: [t] })).toBe('카페·간식 12,000원 기록했어요. 오늘 쓸 돈보다 2,000원 더 썼어요.')
  })
  it('생활비 통장에서 나간 미분류는 오늘 쓸 돈과 미분류를 같이 알린다', () => {
    const t = tx(3000, null, { merchant: '씨유(CU)' })
    expect(paymentNotice({ ...base, tx: t, transactions: [t] })).toBe('3,000원(씨유(CU)) 기록했어요. 오늘 쓸 돈 7,000원 남았어요. 아직 미분류예요.')
  })
  it('고정비는 기록만 알린다', () => {
    const t = tx(600000, 'rent', { accountId: 'nh' })
    expect(paymentNotice({ ...base, tx: t, transactions: [t] })).toBe('주거 600,000원 기록했어요.')
  })
  it('내 계좌 이동은 옮긴 곳을 알린다', () => {
    const t = tx(300000, null, { kind: 'transfer', accountId: 'nh', toAccountId: 'park' })
    expect(paymentNotice({ ...base, tx: t, transactions: [t] })).toBe('300,000원 파킹통장(으)로 옮긴 돈으로 기록했어요.')
  })
  it('커플통장 안에서 쓴 돈은 커플통장으로 알린다', () => {
    const t = tx(30000, 'cafe', { accountId: 'moim' })
    expect(paymentNotice({ ...base, tx: t, transactions: [t] })).toBe('커플통장 카페·간식 30,000원 기록했어요.')
  })
})
