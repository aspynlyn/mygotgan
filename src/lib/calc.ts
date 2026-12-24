import { diffDays, type Period } from './period.ts'
import type { Account, AccountRole, Budget, Category, GroupKey, Tx } from './types.ts'
import { SAVING_ROLES } from './types.ts'

export const inPeriod = (t: Tx, p: Period) => t.date >= p.start && t.date <= p.end

export function groupOf(categories: Category[]): Map<string, GroupKey> {
  return new Map(categories.map((c) => [c.id, c.groupKey]))
}

export function roleOf(accounts: Account[]): Map<string, AccountRole> {
  return new Map(accounts.map((a) => [a.id, a.role]))
}

/** 계산에 필요한 표 묶음 */
export interface Ctx {
  categories: Category[]
  accounts: Account[]
}

/** 더치페이로 받은 돈을 지출별로 모은다(offsetOf → 받은 돈 합계) */
function offsetsOf(txs: Tx[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const t of txs) if (t.offsetOf && !t.canceledAt) m.set(t.offsetOf, (m.get(t.offsetOf) ?? 0) + t.amount)
  return m
}

/**
 * 내 지출로 세는 기록인가.
 * 지출이고, 취소되지 않았고, 커플통장 안에서 쓴 돈이 아니어야 한다(커플통장은 넣을 때 이미 내 지출로 잡는다).
 */
export function isMySpend(t: Tx, roles: Map<string, AccountRole>): boolean {
  if (t.kind !== 'expense' || t.canceledAt) return false
  return !(t.accountId && roles.get(t.accountId) === 'couple')
}

/** 생활비로 세는 지출인가: 생활비 카테고리이거나, 카테고리 없이 생활비 계좌에서 나간 돈 */
export function isLivingSpend(t: Tx, groups: Map<string, GroupKey>, roles: Map<string, AccountRole>): boolean {
  if (!isMySpend(t, roles)) return false
  if (t.categoryId) return groups.get(t.categoryId) === 'living'
  return !!t.accountId && roles.get(t.accountId) === 'living'
}

/** 기록별 실제 금액(더치페이로 받은 만큼 뺀 값). 0 아래로 내려가지 않는다. */
export function netAmounts(txs: Tx[]): (t: Tx) => number {
  const off = offsetsOf(txs)
  return (t) => Math.max(0, t.amount - (off.get(t.id) ?? 0))
}

/** 카테고리별 예산 합계(구성원 열을 모두 더함). 계좌 예산은 빼고 센다. */
export function budgetByCategory(budgets: Budget[], period: string): Map<string, number> {
  const m = new Map<string, number>()
  for (const b of budgets) if (b.period === period && b.categoryId) m.set(b.categoryId, (m.get(b.categoryId) ?? 0) + b.amount)
  return m
}

export function budgetByGroup(budgets: Budget[], categories: Category[], period: string): Record<GroupKey, number> {
  const g = groupOf(categories)
  const out: Record<GroupKey, number> = { income: 0, living: 0, fixed: 0, couple: 0, irregular: 0 }
  for (const b of budgets) {
    const k = b.categoryId ? g.get(b.categoryId) : undefined
    if (b.period === period && k) out[k] += b.amount
  }
  return out
}

/** 계좌별 예산(저축 계획, 생활비 직접 정하기) */
export function budgetByAccount(budgets: Budget[], period: string): Map<string, number> {
  const m = new Map<string, number>()
  for (const b of budgets) if (b.period === period && b.accountId) m.set(b.accountId, (m.get(b.accountId) ?? 0) + b.amount)
  return m
}

/** 기간 안에 이 계좌들로 옮긴 돈 */
export function transferredTo(txs: Tx[], p: Period, accountIds: Set<string>): number {
  let s = 0
  for (const t of txs) if (inPeriod(t, p) && t.kind === 'transfer' && !t.canceledAt && t.toAccountId && accountIds.has(t.toAccountId)) s += t.amount
  return s
}

/** 기간 안에 저축·투자 계좌로 옮긴 돈 */
export function savedIn(txs: Tx[], accounts: Account[], p: Period): number {
  return transferredTo(txs, p, new Set(accounts.filter((a) => SAVING_ROLES.includes(a.role)).map((a) => a.id)))
}

export interface LivingBudget {
  amount: number
  /** account: 생활비 계좌 예산을 직접 정함 / category: 생활비 카테고리 예산 합계 / transfer: 이번 달 생활비 계좌로 넣은 돈 */
  source: 'account' | 'category' | 'transfer' | 'none'
}

/**
 * 이번 달 생활비 예산.
 * 직접 정한 값(생활비 계좌 예산)이 있으면 그것, 없으면 생활비 카테고리 예산 합계, 그것도 없으면 이번 달 생활비 계좌로 넣은 돈.
 */
export function livingBudget(txs: Tx[], budgets: Budget[], ctx: Ctx, p: Period): LivingBudget {
  const living = ctx.accounts.filter((a) => a.role === 'living' && !a.archived)
  const byAcc = budgetByAccount(budgets, p.key)
  const direct = living.reduce((s, a) => s + (byAcc.get(a.id) ?? 0), 0)
  if (direct > 0) return { amount: direct, source: 'account' }
  const byCat = budgetByGroup(budgets, ctx.categories, p.key).living
  if (byCat > 0) return { amount: byCat, source: 'category' }
  const moved = transferredTo(txs, p, new Set(living.map((a) => a.id)))
  if (moved > 0) return { amount: moved, source: 'transfer' }
  return { amount: 0, source: 'none' }
}

/** 카테고리별 쓴 돈(내 지출만, 예산 제외 건 빼고, 더치페이 뺀 금액). 미분류는 '' 키. */
export function spentByCategory(txs: Tx[], ctx: Ctx, p: Period): Map<string, number> {
  const roles = roleOf(ctx.accounts)
  const net = netAmounts(txs)
  const m = new Map<string, number>()
  for (const t of txs) {
    if (!inPeriod(t, p) || t.excluded || !isMySpend(t, roles)) continue
    const k = t.categoryId ?? ''
    m.set(k, (m.get(k) ?? 0) + net(t))
  }
  return m
}

export interface DailyAllowance {
  /** 생활비 예산 */
  budget: number
  budgetSource: LivingBudget['source']
  /** 이번 기간에 쓴 생활비(예산 제외 건 빼고) */
  spent: number
  /** 예산 - 쓴 돈 */
  left: number
  /** 오늘 포함 남은 날 수. 기간이 지났으면 0 */
  daysLeft: number
  /** 오늘 아침 기준 하루치: (예산 - 어제까지 쓴 돈) / 남은 날 */
  perDay: number
  spentToday: number
  /** 오늘 더 쓸 수 있는 돈 = 하루치 - 오늘 쓴 돈. 음수면 오늘 몫을 넘김 */
  todayLeft: number
  state: 'before' | 'active' | 'after'
}

/** 홈 맨 위 "오늘 쓸 돈". 생활비만 센다. 고정비, 커플, 비정기, 예산 제외 건, 취소된 결제는 빠진다. */
export function dailyAllowance(txs: Tx[], ctx: Ctx, budgets: Budget[], p: Period, todayStr: string): DailyAllowance {
  const groups = groupOf(ctx.categories)
  const roles = roleOf(ctx.accounts)
  const net = netAmounts(txs)
  const lb = livingBudget(txs, budgets, ctx, p)
  let spent = 0
  let spentToday = 0
  for (const t of txs) {
    if (!inPeriod(t, p) || t.excluded || !isLivingSpend(t, groups, roles)) continue
    const n = net(t)
    spent += n
    if (t.date === todayStr) spentToday += n
  }
  const state = todayStr < p.start ? 'before' : todayStr > p.end ? 'after' : 'active'
  const daysLeft = state === 'active' ? diffDays(todayStr, p.end) + 1 : state === 'before' ? p.days : 0
  const spentBefore = state === 'active' ? spent - spentToday : spent
  const perDay = daysLeft > 0 ? Math.max(0, Math.floor((lb.amount - spentBefore) / daysLeft)) : 0
  return {
    budget: lb.amount,
    budgetSource: lb.source,
    spent,
    left: lb.amount - spent,
    daysLeft,
    perDay,
    spentToday: state === 'active' ? spentToday : 0,
    todayLeft: state === 'active' ? perDay - spentToday : 0,
    state,
  }
}

/** 날짜별 쓴 돈(내 지출 전부, 예산 제외 건 포함: 실제로 나간 돈을 보여준다) */
export function spentByDate(txs: Tx[], ctx: Ctx, p: Period): Map<string, number> {
  const roles = roleOf(ctx.accounts)
  const net = netAmounts(txs)
  const m = new Map<string, number>()
  for (const t of txs) {
    if (!inPeriod(t, p) || !isMySpend(t, roles)) continue
    m.set(t.date, (m.get(t.date) ?? 0) + net(t))
  }
  return m
}
