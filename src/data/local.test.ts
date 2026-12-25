import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account, Snapshot } from '../lib/types'
import { LocalAdapter } from './local'

// 4번 묶음 손 잔액. 계약: LocalAdapter.setBalance(id, balance, at) 는 스냅샷 accounts 에서 그 행의 balance/balanceAt 만 바꾼다.
const DATA_KEY = 'budget.data.v1'
const mem = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
})

const account = (id: string, more: Partial<Account> = {}): Account => ({
  id, householdId: 'h', memberId: 'm', name: id, role: 'emergency', bank: '', matchText: '', balance: null, balanceAt: null, sort: 0, archived: false, createdAt: '', ...more,
})
const pk = account('pk', { name: '파킹통장', balance: 1000000, balanceAt: '2026-12-10T00:00:00.000Z' })
const toss = account('toss', { role: 'living', bank: '토스뱅크', balance: 395000, balanceAt: '2026-12-25T01:01:00.000Z', sort: 1 })

describe('LocalAdapter.setBalance', () => {
  beforeEach(() => {
    mem.clear()
    const snap: Snapshot = {
      household: { id: 'h', appName: '마이곳간', startDay: 1, createdAt: '' },
      members: [], categories: [], budgets: [], transactions: [], rules: [], accounts: [pk, toss], settlements: [],
    }
    mem.set(DATA_KEY, JSON.stringify(snap))
  })

  it('그 계좌의 잔액과 시각만 바꾸고 다른 계좌와 다른 칸은 그대로', async () => {
    const db = new LocalAdapter()
    await db.setBalance('pk', 1200000, '2026-12-25T03:00:00.000Z')
    const s = (await db.load())!
    expect(s.accounts.find((a) => a.id === 'pk')).toEqual({ ...pk, balance: 1200000, balanceAt: '2026-12-25T03:00:00.000Z' })
    expect(s.accounts.find((a) => a.id === 'toss')).toEqual(toss)
    expect(s.household.appName).toBe('마이곳간')
  })
})
