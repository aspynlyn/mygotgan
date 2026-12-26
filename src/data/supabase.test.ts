import { describe, expect, it } from 'vitest'
import type { Account, Settlement, Tx } from '../lib/types'
import { SupabaseAdapter } from './supabase'

// 정리 묶음 7 정산 확정. 계약: SupabaseAdapter.upsert(table, rows)
// - 'settlements' 는 upsert(body, { onConflict: 'household_id,period,member_id' }) 로 보낸다.
//   다른 기기에서 먼저 확정해 같은 기간·구성원 줄이 이미 있어도 unique 제약에 부딪히지 않고 그 줄을 덮는다.
// - 다른 표는 지금처럼 옵션 없이 보낸다. 'accounts' 는 balance, balance_at 을 빼고 보낸다.

type Call = { table: string; body: Record<string, unknown>[]; opts: unknown }

function fakeAdapter() {
  const calls: Call[] = []
  const a = new SupabaseAdapter('http://localhost:54321', 'anon-key')
  const sb = {
    from: (table: string) => ({
      upsert: async (body: Record<string, unknown>[], opts?: unknown) => {
        calls.push({ table, body, opts })
        return { error: null }
      },
    }),
  }
  ;(a as unknown as { sb: unknown }).sb = sb
  return { a, calls }
}

const settlement: Settlement = { id: 's1', householdId: 'h', period: '2026-12', memberId: 'm', confirmedAt: '2026-12-31T10:00:00.000Z' }
const tx: Tx = {
  id: 't1', householdId: 'h', date: '2026-12-20', kind: 'expense', accountId: 'toss', toAccountId: null, categoryId: 'food', amount: 1000,
  merchant: '', canceledAt: null, offsetOf: null, review: false, memberId: 'm', payMethod: 'card', payMemberId: null, memo: '',
  source: 'manual', raw: null, excluded: false, createdAt: '',
}
const account: Account = {
  id: 'a1', householdId: 'h', memberId: 'm', name: '토스', role: 'living', bank: '토스뱅크', matchText: '', balance: 1000, balanceAt: '2026-12-20T00:00:00Z',
  sort: 0, archived: false, createdAt: '',
}

describe('SupabaseAdapter.upsert', () => {
  it('정산 확정은 (household_id, period, member_id) 충돌 시 덮어쓴다', async () => {
    const { a, calls } = fakeAdapter()
    await a.upsert('settlements', [settlement])
    expect(calls).toHaveLength(1)
    expect(calls[0].table).toBe('settlements')
    expect(calls[0].body).toEqual([{ id: 's1', household_id: 'h', period: '2026-12', member_id: 'm', confirmed_at: '2026-12-31T10:00:00.000Z' }])
    expect(calls[0].opts).toEqual({ onConflict: 'household_id,period,member_id' })
  })
  it('다른 표는 옵션 없이 보낸다', async () => {
    const { a, calls } = fakeAdapter()
    await a.upsert('transactions', [tx])
    expect(calls[0].table).toBe('transactions')
    expect(calls[0].opts).toBeUndefined()
  })
  it('계좌는 잔액과 잔액 시각을 빼고 보낸다', async () => {
    const { a, calls } = fakeAdapter()
    await a.upsert('accounts', [account])
    expect(calls[0].body[0]).not.toHaveProperty('balance')
    expect(calls[0].body[0]).not.toHaveProperty('balance_at')
    expect(calls[0].body[0]).toMatchObject({ id: 'a1', name: '토스' })
    expect(calls[0].opts).toBeUndefined()
  })
  it('빈 목록이면 부르지 않는다', async () => {
    const { a, calls } = fakeAdapter()
    await a.upsert('settlements', [])
    expect(calls).toHaveLength(0)
  })
})
