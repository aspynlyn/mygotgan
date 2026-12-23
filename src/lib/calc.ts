import { diffDays, type Period } from './period.ts'
import type { Budget, Category, GroupKey, Tx } from './types.ts'

export const inPeriod = (t: Tx, p: Period) => t.date >= p.start && t.date <= p.end

export function groupOf(categories: Category[]): Map<string, GroupKey> {
  return new Map(categories.map((c) => [c.id, c.groupKey]))
}

/** 카테고리별 예산 합계(구성원 열을 모두 더함) */
export function budgetByCategory(budgets: Budget[], period: string): Map<string, number> {
  const m = new Map<string, number>()
  for (const b of budgets) if (b.period === period) m.set(b.categoryId, (m.get(b.categoryId) ?? 0) + b.amount)
  return m
}

export function budgetByGroup(budgets: Budget[], categories: Category[], period: string): Record<GroupKey, number> {
  const g = groupOf(categories)
  const out: Record<GroupKey, number> = { income: 0, saving: 0, invest: 0, fixed: 0, variable: 0 }
  for (const b of budgets) {
    const k = g.get(b.categoryId)
    if (b.period === period && k) out[k] += b.amount
  }
  return out
}

/** 카테고리별 쓴 돈. 예산 제외 건은 빼고 센다. 미분류는 '' 키. */
export function spentByCategory(txs: Tx[], p: Period): Map<string, number> {
  const m = new Map<string, number>()
  for (const t of txs) {
    if (!inPeriod(t, p) || t.excluded) continue
    const k = t.categoryId ?? ''
    m.set(k, (m.get(k) ?? 0) + t.amount)
  }
  return m
}

export interface DailyAllowance {
  /** 생활비(변동지출) 예산 */
  budget: number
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

/**
 * 홈 맨 위 "오늘 쓸 돈".
 * 생활비 예산에는 변동지출만 들어간다. 고정지출, 저축, 투자, 예산 제외로 표시한 건은 자동으로 빠진다.
 */
export function dailyAllowance(
  txs: Tx[],
  categories: Category[],
  budgets: Budget[],
  p: Period,
  todayStr: string,
): DailyAllowance {
  const g = groupOf(categories)
  const budget = budgetByGroup(budgets, categories, p.key).variable
  let spent = 0
  let spentToday = 0
  for (const t of txs) {
    if (!inPeriod(t, p) || t.excluded) continue
    if (!t.categoryId || g.get(t.categoryId) !== 'variable') continue
    spent += t.amount
    if (t.date === todayStr) spentToday += t.amount
  }
  const state = todayStr < p.start ? 'before' : todayStr > p.end ? 'after' : 'active'
  const daysLeft = state === 'active' ? diffDays(todayStr, p.end) + 1 : state === 'before' ? p.days : 0
  const spentBefore = state === 'active' ? spent - spentToday : spent
  const perDay = daysLeft > 0 ? Math.max(0, Math.floor((budget - spentBefore) / daysLeft)) : 0
  return {
    budget,
    spent,
    left: budget - spent,
    daysLeft,
    perDay,
    spentToday: state === 'active' ? spentToday : 0,
    todayLeft: state === 'active' ? perDay - spentToday : 0,
    state,
  }
}

/** 날짜별 쓴 돈(지출 묶음만, 예산 제외 건 포함 — 실제로 나간 돈을 보여준다) */
export function spentByDate(txs: Tx[], categories: Category[], p: Period): Map<string, number> {
  const g = groupOf(categories)
  const m = new Map<string, number>()
  for (const t of txs) {
    if (!inPeriod(t, p) || !isSpending(t, g)) continue
    m.set(t.date, (m.get(t.date) ?? 0) + t.amount)
  }
  return m
}

export function isSpending(t: Tx, g: Map<string, GroupKey>): boolean {
  if (!t.categoryId) return true
  const k = g.get(t.categoryId)
  return k === 'fixed' || k === 'variable' || k === undefined
}
