import { describe, expect, it } from 'vitest'
import type { Account, Budget, Category, Tx } from '../../../src/lib/types'
import { dailyAllowance } from '../../../src/lib/calc'
import { periodOf } from '../../../src/lib/period'
import { withAlertBalance } from './collect'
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

// 결제 직후 알림: 이 알림에서 읽은 잔액을 그 계좌 잔액으로 쓰고 앱 홈과 같은 공식(dailyAllowance)으로 계산한다.
describe('paymentNotice: 잔액 기준', () => {
  const at = '2026-12-22T03:00:00.000Z'
  const stored = accounts.map((a) => (a.id === 'toss' ? { ...a, balance: 200000, balanceAt: '2026-12-21T12:00:00Z' } : a))

  it('예시: 이 알림 잔액 95,500, 결제 4,500 → 오늘 쓸 돈 5,500', () => {
    const t = tx(4500, 'cafe', { createdAt: at })
    const accs = withAlertBalance(stored, 'toss', 95500, at)
    expect(paymentNotice({ ...base, budgets: [], accounts: accs, tx: t, transactions: [t] })).toBe('카페·간식 4,500원 기록했어요. 오늘 쓸 돈 5,500원 남았어요.')
  })

  it('오늘 현금으로 낸 생활비는 잔액에 더하지 않고 빼기만 한다', () => {
    const cash = tx(3000, 'cafe', { payMethod: 'cash', source: 'manual', createdAt: '2026-12-22T01:00:00Z' })
    const t = tx(4500, 'cafe', { createdAt: at })
    const accs = withAlertBalance(stored, 'toss', 95500, at)
    // 하루치 (95,500 + 4,500) / 10 = 10,000, 오늘 7,500 → 2,500
    expect(paymentNotice({ ...base, budgets: [], accounts: accs, tx: t, transactions: [cash, t] })).toBe('카페·간식 4,500원 기록했어요. 오늘 쓸 돈 2,500원 남았어요.')
  })

  it('기록 시각과 상관없이 오늘 기록을 다 센다(앱 홈과 같은 숫자)', () => {
    const t = tx(4500, 'cafe', { createdAt: at })
    const later = tx(1000, 'cafe', { createdAt: '2026-12-22T03:00:05.000Z' })
    const accs = withAlertBalance(stored, 'toss', 94500, at)
    const home = dailyAllowance([t, later], { categories, accounts: accs }, [], periodOf(today, 1), today)
    expect(home).toMatchObject({ mode: 'balance', todayLeft: 4500 })
    expect(paymentNotice({ ...base, budgets: [], accounts: accs, tx: t, transactions: [t, later] })).toBe('카페·간식 4,500원 기록했어요. 오늘 쓸 돈 4,500원 남았어요.')
  })

  it('잔액을 저장하지 못했어도(UPDATE 실패) 이 알림의 잔액으로 계산한다', () => {
    // 저장된 값은 200,000 그대로지만, 알림 문장은 이 알림에서 읽은 95,500 을 쓴다
    const t = tx(4500, 'cafe', { createdAt: at })
    const accs = withAlertBalance(stored, 'toss', 95500, at)
    expect(stored.find((a) => a.id === 'toss')).toMatchObject({ balance: 200000 })
    expect(paymentNotice({ ...base, budgets: [], accounts: accs, tx: t, transactions: [t] })).toContain('오늘 쓸 돈 5,500원 남았어요.')
  })

  it('잔액이 3일 넘게 지났으면 예산으로 계산한다', () => {
    const old = accounts.map((a) => (a.id === 'toss' ? { ...a, balance: 50000, balanceAt: '2026-12-18T05:00:00Z' } : a))
    const t = tx(4500, 'cafe', { createdAt: at })
    // 예산 10만 원 / 10일 = 1만 원, 오늘 4,500원 → 5,500원 (잔액 50,000 이면 500원이 된다)
    expect(paymentNotice({ ...base, accounts: old, tx: t, transactions: [t] })).toBe('카페·간식 4,500원 기록했어요. 오늘 쓸 돈 5,500원 남았어요.')
  })

  it('잔액이 없고 예산도 없으면 기록만 알린다', () => {
    const t = tx(4500, 'cafe', { createdAt: at })
    expect(paymentNotice({ ...base, budgets: [], tx: t, transactions: [t] })).toBe('카페·간식 4,500원 기록했어요.')
  })
})
