import { uid } from '../lib/format'
import type { AuthUser, Household, Snapshot, TableName, Tables } from '../lib/types'
import type { DataAdapter, NewHousehold } from './adapter'

const USER_KEY = 'budget.user'
const DATA_KEY = 'budget.data.v1'

const read = <T>(k: string): T | null => {
  try {
    const s = localStorage.getItem(k)
    return s ? (JSON.parse(s) as T) : null
  } catch {
    return null
  }
}
const write = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v))

/** 브라우저 저장 어댑터. Supabase 를 연결하기 전까지 화면을 돌려보는 용도. */
export class LocalAdapter implements DataAdapter {
  mode = 'local' as const

  async getUser() {
    return read<AuthUser>(USER_KEY)
  }
  async signIn({ name }: { name?: string }) {
    const user = read<AuthUser>(USER_KEY) ?? { id: uid(), name: name?.trim() || '나' }
    write(USER_KEY, user)
    return user
  }
  async signOut() {
    // 데이터는 남기고 로그인 상태만 푼다.
    const u = read<AuthUser>(USER_KEY)
    if (u) write(USER_KEY + '.last', u)
    localStorage.removeItem(USER_KEY)
  }
  async load() {
    const s = read<Snapshot>(DATA_KEY)
    // 규칙이 생기기 전에 저장된 데이터에는 rules 가 없다.
    return s && { ...s, rules: s.rules ?? [], accounts: s.accounts ?? [], settlements: s.settlements ?? [] }
  }
  async createHousehold(user: AuthUser, init: NewHousehold) {
    const household: Household = {
      id: uid(),
      appName: init.appName,
      startDay: init.startDay,
      createdAt: new Date().toISOString(),
    }
    const memberId = uid()
    const snap: Snapshot = {
      household,
      members: [{ id: memberId, householdId: household.id, name: init.memberName, kind: 'person', sort: 0, userId: user.id }],
      categories: [],
      budgets: [],
      transactions: [],
      rules: [],
      accounts: [],
      settlements: [],
    }
    write(DATA_KEY, snap)
    return { household, memberId }
  }
  async saveHousehold(h: Household) {
    const s = read<Snapshot>(DATA_KEY)
    if (s) write(DATA_KEY, { ...s, household: h })
  }
  async upsert<T extends TableName>(table: T, rows: Tables[T][]) {
    const s = read<Snapshot>(DATA_KEY)
    if (!s) return
    const list = (s[table] ?? []) as Tables[T][]
    const byId = new Map(list.map((r) => [r.id, r]))
    for (const r of rows) byId.set(r.id, r)
    write(DATA_KEY, { ...s, [table]: [...byId.values()] })
  }
  async remove(table: TableName, ids: string[]) {
    const s = read<Snapshot>(DATA_KEY)
    if (!s) return
    const gone = new Set(ids)
    write(DATA_KEY, { ...s, [table]: ((s[table] ?? []) as { id: string }[]).filter((r) => !gone.has(r.id)) })
  }
  async setBalance(id: string, balance: number, at: string) {
    const s = read<Snapshot>(DATA_KEY)
    if (!s) return
    write(DATA_KEY, { ...s, accounts: (s.accounts ?? []).map((a) => (a.id === id ? { ...a, balance, balanceAt: at } : a)) })
  }
  async reset() {
    localStorage.removeItem(DATA_KEY)
  }
}
