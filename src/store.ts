import { create } from 'zustand'
import { db } from './data'
import { DEFAULT_APP_NAME, DEFAULT_START_DAY, newAccount, PRESET_ACCOUNTS, seedCategories } from './lib/defaults'
import { canReplaceRule, matchRule } from '../supabase/functions/_shared/rules'
import { applyTransfer, moveTwin, orphanedDutch, resolveInbox as resolveInboxTx, type InboxChoice, type RuleTarget } from './lib/inbox'
import { uid } from './lib/format'
import { inInbox, roleOf } from './lib/calc'
import { shiftKey, type Period } from './lib/period'
import type { Account, AccountRole, AuthUser, Budget, Category, GroupKey, Household, Member, Rule, Settlement, Snapshot, TableName, Tables, Tx } from './lib/types'

export { applyTransfer }
export type { RuleTarget }

type Status = 'loading' | 'signedOut' | 'ready'

/** 손으로 적거나 고칠 때 화면이 넘기는 값 */
export type TxInput = Pick<Tx, 'amount' | 'date' | 'categoryId' | 'memberId' | 'payMethod' | 'payMemberId' | 'memo' | 'excluded'> &
  Partial<Pick<Tx, 'kind' | 'accountId' | 'toAccountId' | 'review' | 'canceledAt' | 'offsetOf'>> & { id?: string }

interface State extends Partial<Snapshot> {
  status: Status
  user: AuthUser | null
  /** 저장 실패 같은 알림 한 줄 */
  notice: string | null

  init(): Promise<void>
  /**
   * 로그인 상태면 데이터를 다시 받아 바꾼다. 받는 동안 화면은 그대로 둔다(status 를 바꾸지 않음).
   * 받은 데이터를 화면에 넣었으면 true, 실패했거나 버렸으면 false(부른 쪽이 나중에 다시 시도한다).
   */
  refresh(): Promise<boolean>
  signIn(a: Parameters<typeof db.signIn>[0]): Promise<string | null>
  signOut(): Promise<void>
  resetLocal(): Promise<void>
  clearNotice(): void

  updateHousehold(patch: Partial<Pick<Household, 'appName' | 'startDay'>>): void
  saveTx(tx: TxInput): void
  deleteTx(id: string): void
  setBudget(period: string, categoryId: string, memberId: string, amount: number): void
  setAccountBudget(period: string, accountId: string, memberId: string, amount: number): void
  copyBudgetFromPrev(period: string): number
  addMember(name: string): void
  renameMember(id: string, name: string): void
  removeMember(id: string): string | null
  addCategory(groupKey: GroupKey, name: string): void
  updateCategory(id: string, patch: Partial<Pick<Category, 'name' | 'archived'>>): void
  removeCategory(id: string): void
  /**
   * 규칙을 만들거나(같은 키워드면 하는 일만 바꿈) 아직 분류 안 된 기록 중 맞는 것에 바로 적용한다. 적용한 기록 수를 돌려준다.
   * auto: 확인함·기록 고치기에서 자동으로 배우는 규칙. 같은 키워드에 반대쪽(수입 규칙과 그 밖의 규칙) 규칙이 있으면 덮지 않고 0을 돌려준다.
   */
  saveRule(keyword: string, target: RuleTarget, auto?: boolean): number
  /** 확인함 기록 하나를 고른 처리로 고치거나 지운다. learn 이면 받는 곳 이름으로 규칙도 저장한다(같은 받는 곳 다른 기록도 같이 처리됨). */
  /** merge: 같은 이동으로 보이는 반대쪽 기록(moveTwin)을 사람이 같은 이동이라고 골랐을 때만 true */
  resolveInbox(id: string, choice: InboxChoice, learn: boolean, merge?: boolean): void
  removeRule(id: string): void
  addAccount(a: { name: string; role: AccountRole; bank: string; matchText?: string }): void
  addPresetAccounts(): void
  /** 계좌 정보만 바꾼다. 잔액은 setBalance 로만 바꾼다(supabase upsert 는 잔액을 빼고 보낸다). */
  updateAccount(id: string, patch: Partial<Pick<Account, 'name' | 'role' | 'bank' | 'matchText' | 'archived'>>): void
  /** 손으로 넣은 잔액을 지금 시각으로 저장한다 */
  setBalance(id: string, balance: number): void
  removeAccount(id: string): void
  /** 이 기간을 본인 이름으로 확정한다(정산 키는 예산과 같은 기간 키). 이미 확정했으면 아무것도 안 한다. 금액은 저장하지 않는다. */
  confirmSettlement(p: Period): void
  /** 이 기간 본인 확정 줄을 지운다 */
  reopenSettlement(p: Period): void
}

export const useStore = create<State>((set, get) => {
  /** 화면에서 바꾼 횟수. refresh 가 받는 사이에 바뀌었는지 본다. */
  let writes = 0
  /** refresh 를 부른 횟수. 겹쳐 부르면 마지막 것만 반영한다. */
  let refreshes = 0
  /** 아직 끝나지 않은 저장 */
  const inflight = new Set<Promise<unknown>>()
  /** 화면은 먼저 바꾸고 저장은 뒤에서 한다. 실패하면 알림만 띄운다. */
  const bg = (p: Promise<unknown>) => {
    writes++
    const q: Promise<unknown> = p
      .catch((e) => {
        console.error(e)
        set({ notice: '저장하지 못했어요. 잠시 후 다시 해 주세요.' })
      })
      .finally(() => inflight.delete(q))
    inflight.add(q)
    return q
  }
  const put = <T extends TableName>(table: T, rows: Tables[T][]) => {
    const cur = (get()[table] ?? []) as Tables[T][]
    const byId = new Map(cur.map((r) => [r.id, r]))
    for (const r of rows) byId.set(r.id, r)
    set({ [table]: [...byId.values()] } as Partial<State>)
    bg(db.upsert(table, rows))
    if (table === 'transactions') unlinkDutch(cur as Tx[], rows as Tx[], [])
  }
  const del = (table: TableName, ids: string[]) => {
    if (!ids.length) return
    const gone = new Set(ids)
    const cur = get()[table] as { id: string }[]
    set({ [table]: cur.filter((r) => !gone.has(r.id)) } as Partial<State>)
    bg(db.remove(table, ids))
    if (table === 'transactions') unlinkDutch(cur as Tx[], [], ids)
  }
  /** 연결한 지출이 사라진 더치페이 입금은 확인함으로 되돌린다(어느 합계에도 안 잡히고 사라지지 않게) */
  function unlinkDutch(before: Tx[], changed: Tx[], removed: string[]) {
    const back = orphanedDutch(before, changed, removed)
    if (back.length) put('transactions', back)
  }

  async function open(user: AuthUser) {
    let snap = await db.load(user)
    if (!snap) {
      // 첫 로그인: 가계부, 본인 구성원, 임시 카테고리와 예산을 만든다.
      const { household } = await db.createHousehold(user, {
        appName: DEFAULT_APP_NAME,
        startDay: DEFAULT_START_DAY,
        memberName: user.name,
      })
      await db.upsert('categories', seedCategories(household.id))
      snap = await db.load(user)
      if (!snap) throw new Error('가계부를 만들지 못했어요.')
    }
    set({ ...snap, user, status: 'ready' })
  }

  return {
    status: 'loading',
    user: null,
    notice: null,

    async init() {
      try {
        const user = await db.getUser()
        if (user) await open(user)
        else set({ status: 'signedOut' })
      } catch (e) {
        console.error(e)
        set({ status: 'signedOut', notice: '불러오지 못했어요. 다시 로그인해 주세요.' })
      }
    },
    async refresh() {
      const { status, user } = get()
      if (status !== 'ready' || !user) return false
      // 겹쳐 부르면 마지막에 부른 것만 반영한다(늦게 끝난 오래된 응답이 새 응답을 덮지 않게)
      const my = ++refreshes
      try {
        // 저장 중인 것이 다 끝난 뒤에 받는다. 받는 사이에 화면에서 바꾼 것이 있으면 받은 값이 오래된 것이라 버리고 다시 받는다.
        // 몇 번 해도 안 되면 지금 데이터를 그대로 둔다.
        for (let i = 0; i < 3; i++) {
          // 기다리는 사이에 새 저장이 시작될 수 있으니 빌 때까지 기다린다
          while (inflight.size) await Promise.all([...inflight])
          if (my !== refreshes) return false
          const v = writes
          const snap = await db.load(user)
          // 받는 사이 로그아웃했거나 다른 사람으로 바뀌었거나 더 늦게 부른 refresh 가 있으면 버린다
          if (!snap || my !== refreshes || get().status !== 'ready' || get().user?.id !== user.id) return false
          if (writes === v && inflight.size === 0) {
            set({ ...snap })
            return true
          }
        }
      } catch (e) {
        // 다시 불러오기에 실패해도 지금 데이터로 계속 쓴다
        console.error(e)
      }
      return false
    },
    async signIn(a) {
      const r = await db.signIn(a)
      if ('pending' in r) return r.pending
      await open(r)
      return null
    },
    async signOut() {
      await db.signOut()
      set({ status: 'signedOut', user: null })
    },
    async resetLocal() {
      await db.reset?.()
      const { user } = get()
      if (user) await open(user)
    },
    clearNotice: () => set({ notice: null }),

    updateHousehold(patch) {
      const h = { ...get().household!, ...patch }
      set({ household: h })
      bg(db.saveHousehold(h))
    },

    saveTx(input) {
      const s = get()
      const prev = input.id ? s.transactions!.find((t) => t.id === input.id) : undefined
      const living = s.accounts!.find((a) => a.role === 'living' && !a.archived)
      const tx: Tx = {
        kind: 'expense',
        accountId: living?.id ?? null,
        toAccountId: null,
        merchant: '',
        canceledAt: null,
        offsetOf: null,
        review: false,
        source: 'manual',
        raw: null,
        createdAt: new Date().toISOString(),
        ...prev,
        ...input,
        id: input.id ?? uid(),
        householdId: s.household!.id,
      }
      put('transactions', [tx])
    },
    deleteTx: (id) => del('transactions', [id]),

    setBudget(period, categoryId, memberId, amount) {
      const s = get()
      const cur = s.budgets!.find((b) => b.period === period && b.categoryId === categoryId && b.memberId === memberId)
      if (amount <= 0) {
        if (cur) del('budgets', [cur.id])
        return
      }
      if (cur?.amount === amount) return
      put('budgets', [{ id: cur?.id ?? uid(), householdId: s.household!.id, period, categoryId, accountId: null, memberId, amount }])
    },
    setAccountBudget(period, accountId, memberId, amount) {
      const s = get()
      const cur = s.budgets!.find((b) => b.period === period && b.accountId === accountId && b.memberId === memberId)
      if (amount <= 0) {
        if (cur) del('budgets', [cur.id])
        return
      }
      if (cur?.amount === amount) return
      put('budgets', [{ id: cur?.id ?? uid(), householdId: s.household!.id, period, categoryId: null, accountId, memberId, amount }])
    },
    copyBudgetFromPrev(period) {
      const s = get()
      const prev = s.budgets!.filter((b) => b.period === shiftKey(period, -1))
      const keyOf = (b: Budget) => `${b.categoryId ?? ''}|${b.accountId ?? ''}|${b.memberId}`
      const has = new Set(s.budgets!.filter((b) => b.period === period).map(keyOf))
      const rows: Budget[] = prev
        .filter((b) => !has.has(keyOf(b)))
        .map((b) => ({ ...b, id: uid(), period }))
      if (rows.length) put('budgets', rows)
      return rows.length
    },

    addMember(name) {
      const s = get()
      const members = s.members!
      const rows: Member[] = [
        {
          id: uid(),
          householdId: s.household!.id,
          name,
          kind: 'person',
          sort: Math.max(0, ...members.filter((m) => m.kind === 'person').map((m) => m.sort)) + 1,
          userId: null,
        },
      ]
      // 사람이 2명이 되는 순간 "공동"을 같이 만든다.
      if (!members.some((m) => m.kind === 'shared'))
        rows.push({ id: uid(), householdId: s.household!.id, name: '공동', kind: 'shared', sort: 999, userId: null })
      put('members', rows)
    },
    renameMember(id, name) {
      const m = get().members!.find((x) => x.id === id)
      if (m && name.trim()) put('members', [{ ...m, name: name.trim() }])
    },
    removeMember(id) {
      const s = get()
      const m = s.members!.find((x) => x.id === id)
      if (!m) return null
      if (m.userId) return '로그인한 본인은 지울 수 없어요.'
      const used = (ids: string[]) =>
        s.transactions!.some((t) => ids.includes(t.memberId) || (t.payMemberId && ids.includes(t.payMemberId))) ||
        s.budgets!.some((b) => ids.includes(b.memberId))
      if (used([id])) return '이 사람으로 적은 기록이나 예산이 있어서 지울 수 없어요.'
      const ids = [id]
      // 다시 혼자가 되면 쓰지 않은 "공동"도 같이 지운다.
      const peopleLeft = s.members!.filter((x) => x.kind === 'person' && x.id !== id).length
      const shared = s.members!.find((x) => x.kind === 'shared')
      if (peopleLeft <= 1 && shared && !used([shared.id])) ids.push(shared.id)
      del('members', ids)
      return null
    },

    addCategory(groupKey, name) {
      const s = get()
      const same = s.categories!.filter((c) => c.groupKey === groupKey)
      put('categories', [
        {
          id: uid(),
          householdId: s.household!.id,
          groupKey,
          name,
          sort: Math.max(-1, ...same.map((c) => c.sort)) + 1,
          archived: false,
        },
      ])
    },
    updateCategory(id, patch) {
      const c = get().categories!.find((x) => x.id === id)
      if (c) put('categories', [{ ...c, ...patch }])
    },
    removeCategory(id) {
      const s = get()
      const used = s.transactions!.some((t) => t.categoryId === id) || s.budgets!.some((b) => b.categoryId === id) || s.rules!.some((r) => r.categoryId === id)
      // 쓰인 적이 있으면 숨기기만 한다(지난 기록이 깨지지 않게).
      if (used) get().updateCategory(id, { archived: true })
      else del('categories', [id])
    },

    saveRule(keyword, target, auto = false) {
      const s = get()
      const k = keyword.trim()
      if (!k) return 0
      const cur = s.rules!.find((r) => r.keyword === k)
      const rule: Rule = {
        id: cur?.id ?? uid(),
        householdId: s.household!.id,
        keyword: k,
        action: target.action,
        categoryId: target.action === 'category' ? target.categoryId : null,
        toAccountId: target.action === 'transfer' ? target.toAccountId : null,
        createdAt: cur?.createdAt ?? new Date().toISOString(),
      }
      if (auto && !canReplaceRule(cur, rule, new Map(s.categories!.map((c) => [c.id, c.groupKey])))) return 0
      put('rules', [rule])
      const rules = [...s.rules!.filter((r) => r.id !== rule.id), rule]
      // 아직 분류 안 된 기록에만 적용한다. 손으로 고친 기록은 건드리지 않는다.
      // 수입 카테고리 규칙은 확인 전 입금(더치페이 연결 없음)에만, 그 밖의 규칙은 확인함에 보이는 지출에만 붙인다.
      // 취소된 결제와 커플통장 안에서 쓴 돈(별도 장부라 카테고리가 원래 없음)은 확인함에 없으니 건드리지 않는다.
      const incomeRule = target.action === 'category' && s.categories!.find((c) => c.id === target.categoryId)?.groupKey === 'income'
      const roles = roleOf(s.accounts!)
      // 이동 규칙은 계좌 출금에만 붙인다(카드 결제는 확인함에서도 지출·기록 안 함만 고른다). 같은 계좌로 옮기는 이동도 만들지 않는다.
      const movable = (t: Tx) => target.action !== 'transfer' || (t.payMethod !== 'card' && t.accountId !== target.toAccountId)
      const waiting = (t: Tx) =>
        incomeRule ? t.kind === 'income' && t.review && !t.categoryId && !t.offsetOf : t.kind === 'expense' && inInbox(t, roles) && movable(t)
      const pending = s.transactions!.filter((t) => waiting(t) && matchRule(t.merchant || t.memo, rules)?.id === rule.id)
      const fixed = pending.flatMap((t): Tx[] => {
        if (target.action === 'category') return [{ ...t, categoryId: target.categoryId, review: false }]
        if (target.action === 'transfer') return [applyTransfer(t, target.toAccountId, s.accounts!, s.categories!)]
        return []
      })
      if (fixed.length) put('transactions', fixed)
      if (target.action === 'ignore' && pending.length) del('transactions', pending.map((t) => t.id))
      return pending.length
    },
    removeRule: (id) => del('rules', [id]),
    resolveInbox(id, choice, learn, merge = false) {
      const s = get()
      const t = s.transactions!.find((x) => x.id === id)
      if (!t) return
      const ctx = { categories: s.categories!, accounts: s.accounts! }
      const r = resolveInboxTx(t, choice, ctx, learn)
      // 사람이 같은 이동이라고 고른 경우에만 반대쪽 기록과 합쳐 이동을 하나만 남긴다
      const twin = merge ? moveTwin(s.transactions!, t, choice, ctx) : null
      const puts = twin ? twin.put : r.tx ? [r.tx] : []
      const removes = twin ? twin.remove : r.tx ? [] : [t.id]
      if (puts.length) put('transactions', puts)
      if (removes.length) del('transactions', removes)
      // 이 기록을 먼저 처리한 뒤라 규칙 적용 대상에서 빠진다
      if (r.rule) get().saveRule(r.rule.keyword, r.rule.target, true)
    },

    addAccount(a) {
      const s = get()
      put('accounts', [newAccount(s.household!.id, myMemberId(s), a, Math.max(-1, ...s.accounts!.map((x) => x.sort)) + 1)])
    },
    addPresetAccounts() {
      const s = get()
      const base = Math.max(-1, ...s.accounts!.map((x) => x.sort)) + 1
      const have = new Set(s.accounts!.filter((a) => !a.archived).map((a) => a.role))
      const rows = PRESET_ACCOUNTS.filter((p) => !have.has(p.role)).map((p, i) => newAccount(s.household!.id, myMemberId(s), p, base + i))
      if (rows.length) put('accounts', rows)
    },
    updateAccount(id, patch) {
      const a = get().accounts!.find((x) => x.id === id)
      if (a) put('accounts', [{ ...a, ...patch }])
    },
    setBalance(id, balance) {
      const at = new Date().toISOString()
      set({ accounts: get().accounts!.map((a) => (a.id === id ? { ...a, balance, balanceAt: at } : a)) })
      bg(db.setBalance(id, balance, at))
    },
    removeAccount(id) {
      const s = get()
      const used = s.transactions!.some((t) => t.accountId === id || t.toAccountId === id) || s.budgets!.some((b) => b.accountId === id)
      // 쓰인 적이 있으면 숨기기만 한다(지난 기록이 깨지지 않게).
      if (used) get().updateAccount(id, { archived: true })
      else del('accounts', [id])
    },

    confirmSettlement(p) {
      const s = get()
      const period = p.key
      const memberId = myMemberId(s)
      if (s.settlements!.some((x) => x.period === period && x.memberId === memberId)) return
      const row: Settlement = { id: uid(), householdId: s.household!.id, period, memberId, confirmedAt: new Date().toISOString() }
      put('settlements', [row])
    },
    reopenSettlement(p) {
      const s = get()
      const period = p.key
      const memberId = myMemberId(s)
      del('settlements', s.settlements!.filter((x) => x.period === period && x.memberId === memberId).map((x) => x.id))
    },
  }
})

/** 로그인한 본인의 구성원 id */
function myMemberId(s: State): string {
  const people = s.members!.filter((m) => m.kind === 'person')
  return (people.find((m) => m.userId === s.user?.id) ?? people[0]).id
}

/** 준비가 끝난 뒤(status === 'ready')의 화면에서 쓰는 선택자 모음 */
export function useData() {
  const household = useStore((s) => s.household!)
  const members = useStore((s) => s.members!)
  const categories = useStore((s) => s.categories!)
  const budgets = useStore((s) => s.budgets!)
  const transactions = useStore((s) => s.transactions!)
  const rules = useStore((s) => s.rules!)
  const accounts = useStore((s) => s.accounts!)
  const settlements = useStore((s) => s.settlements!)
  const user = useStore((s) => s.user!)
  const people = members.filter((m) => m.kind === 'person').sort((a, b) => a.sort - b.sort)
  /** 사람이 2명 이상일 때만 "누가", "누구 카드", 공동 열, 사람별 합계를 보여준다. */
  const multi = people.length > 1
  const me = people.find((m) => m.userId === user.id) ?? people[0]
  /** 예산 열과 "누가" 선택지: 사람들 + 공동 */
  const columns = multi ? [...people, ...members.filter((m) => m.kind === 'shared')] : [me]
  const activeCategories = categories.filter((c) => !c.archived).sort((a, b) => a.sort - b.sort)
  const activeAccounts = accounts.filter((a) => !a.archived).sort((a, b) => a.sort - b.sort)
  return { household, members, people, columns, multi, me, categories, activeCategories, budgets, transactions, rules, accounts, activeAccounts, settlements }
}
