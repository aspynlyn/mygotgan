import { addDays, diffDays, kstDate, periodByKey, shiftKey, ymd, type Period, type Range } from './period.ts'
import type { Account, AccountRole, Budget, Category, GroupKey, PayMethod, Tx } from './types.ts'
import { GROUP_LABEL, ROLES, SAVING_ROLES } from './types.ts'
import { alertFallbackRole, pickAccount, sameBankName } from '../../supabase/functions/_shared/accounts.ts'

export const inPeriod = (t: Tx, p: Range) => t.date >= p.start && t.date <= p.end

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

/**
 * 더치페이로 받은 돈을 지출별로 모은다(offsetOf → 받은 돈 합계). asOf 를 주면 그날까지 받은 돈만 센다.
 * 확인 전 입금(review)은 빼고 센다. 확인 전 입금은 어떤 합계에도 넣지 않는다.
 * 다른 합계는 지출·이동만 세서 확인 전 수입이 끼어들 곳이 여기뿐이다.
 */
function offsetsOf(txs: Tx[], asOf?: string): Map<string, number> {
  const m = new Map<string, number>()
  for (const t of txs) {
    // 더치페이는 들어온 돈(수입)만 지출을 줄인다
    if (t.kind !== 'income' || !t.offsetOf || t.canceledAt || t.review || (asOf && t.date > asOf)) continue
    m.set(t.offsetOf, (m.get(t.offsetOf) ?? 0) + t.amount)
  }
  return m
}

/**
 * 확인함에 넣는 기록인가: 취소되지 않았고, 확인 필요이거나 카테고리 없는 지출. 기간은 보지 않는다.
 * 처리한 더치페이 입금(카테고리 없는 수입)과 내 계좌 이동은 넣지 않는다.
 * 커플통장 안에서 쓴 돈은 별도 장부라 카테고리가 없어도 넣지 않는다(확인 필요 표시가 있을 때만 넣는다).
 */
export function inInbox(t: Tx, roles: Map<string, AccountRole>): boolean {
  if (t.canceledAt) return false
  if (t.review) return true
  return t.kind === 'expense' && !t.categoryId && !(t.accountId && roles.get(t.accountId) === 'couple')
}

/** 확인함 기록 전부. 날짜, 같은 날이면 기록 시각 오름차순(오래된 것부터 처리한다). */
export function inboxItems(txs: Tx[], roles: Map<string, AccountRole>): Tx[] {
  return txs
    .filter((t) => inInbox(t, roles))
    .sort((a, b) => (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date.localeCompare(b.date)))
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

/**
 * 기록별 실제 금액(더치페이로 받은 만큼 뺀 값). 0 아래로 내려가지 않는다.
 * asOf(YYYY-MM-DD)를 주면 그날보다 뒤 날짜로 받은 돈은 아직 받은 돈이 아니라 빼지 않는다.
 */
export function netAmounts(txs: Tx[], asOf?: string): (t: Tx) => number {
  const off = offsetsOf(txs, asOf)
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

/** 기간 안에 이 계좌들로 옮긴 돈. exclude 를 주면 그 계좌들에서 옮긴 돈은 세지 않는다. */
export function transferredTo(txs: Tx[], p: Range, accountIds: Set<string>, exclude?: Set<string>): number {
  let s = 0
  for (const t of txs) {
    if (!inPeriod(t, p) || t.kind !== 'transfer' || t.canceledAt || !t.toAccountId || !accountIds.has(t.toAccountId)) continue
    if (exclude && t.accountId && exclude.has(t.accountId)) continue
    s += t.amount
  }
  return s
}

/**
 * 범위 안에 모은 돈. 받는 계좌 역할이 비상금·적금·투자인 이동을 센다.
 * 저축 계좌끼리 옮긴 돈(비상금에서 적금으로)은 세지 않는다. 커플통장에서 옮긴 돈도 세지 않는다
 * (커플통장은 별도 장부이고, 넣을 때 이미 커플 지출로 셌다). 숨긴 계좌도 역할로 본다.
 */
export function savedIn(txs: Tx[], accounts: Account[], p: Range): number {
  const saving = new Set(accounts.filter((a) => SAVING_ROLES.includes(a.role)).map((a) => a.id))
  const couple = accounts.filter((a) => a.role === 'couple').map((a) => a.id)
  return transferredTo(txs, p, saving, new Set([...saving, ...couple]))
}

export interface LivingBudget {
  amount: number
  /** account: 생활비 계좌 예산을 직접 정함 / category: 생활비 카테고리 예산 합계 / transfer: 이번 달 다른 계좌에서 생활비 계좌로 넣은 돈 */
  source: 'account' | 'category' | 'transfer' | 'none'
}

/**
 * 이번 달 생활비 예산.
 * 직접 정한 값(생활비 계좌 예산)이 있으면 그것, 없으면 생활비 카테고리 예산 합계,
 * 그것도 없으면 이번 달 다른 계좌에서 생활비 계좌로 넣은 돈(생활비 계좌끼리 옮긴 돈은 빼고).
 * 넣은 돈은 기간 첫날~오늘(todayStr)까지만 센다. 오늘보다 뒤 날짜로 미리 적은 이동은 아직 들어온 돈이 아니다.
 * todayStr 를 주지 않으면 기간 끝까지 센다.
 */
export function livingBudget(txs: Tx[], budgets: Budget[], ctx: Ctx, p: Period, todayStr?: string): LivingBudget {
  const living = ctx.accounts.filter((a) => a.role === 'living' && !a.archived)
  const byAcc = budgetByAccount(budgets, p.key)
  const direct = living.reduce((s, a) => s + (byAcc.get(a.id) ?? 0), 0)
  if (direct > 0) return { amount: direct, source: 'account' }
  const byCat = budgetByGroup(budgets, ctx.categories, p.key).living
  if (byCat > 0) return { amount: byCat, source: 'category' }
  const end = todayStr && todayStr < p.end ? todayStr : p.end
  // 숨긴 생활비 계좌에서 옮겨 온 돈도 생활비 계좌끼리 옮긴 돈이라 세지 않는다
  const allLiving = new Set(ctx.accounts.filter((a) => a.role === 'living').map((a) => a.id))
  const moved = transferredTo(txs, { start: p.start, end }, new Set(living.map((a) => a.id)), allLiving)
  if (moved > 0) return { amount: moved, source: 'transfer' }
  return { amount: 0, source: 'none' }
}

/** 합계를 셀 마지막 날: 기간 끝과 오늘 중 이른 날. 그 뒤 날짜로 미리 적은 기록은 아직 쓴 돈이 아니다. */
export function countedUntil(p: Period, todayStr: string): string {
  return todayStr < p.end ? todayStr : p.end
}

/** 카테고리별 쓴 돈(내 지출만, 예산 제외 건 빼고, 더치페이 뺀 금액). 미분류는 '' 키. 오늘 뒤 날짜는 세지 않는다. */
export function spentByCategory(txs: Tx[], ctx: Ctx, p: Period, todayStr: string): Map<string, number> {
  const roles = roleOf(ctx.accounts)
  const asOf = countedUntil(p, todayStr)
  const net = netAmounts(txs, asOf)
  const m = new Map<string, number>()
  for (const t of txs) {
    if (!inPeriod(t, p) || t.date > asOf || t.excluded || !isMySpend(t, roles)) continue
    const k = t.categoryId ?? ''
    m.set(k, (m.get(k) ?? 0) + net(t))
  }
  return m
}

/** 이 날수보다 오래된 잔액은 믿지 않는다(기록되지 않는 입금이 쌓였을 수 있다) */
export const BALANCE_STALE_DAYS = 3

/**
 * 잔액을 쓸 수 있는지. ok 가 아니면 예산 기준으로 계산한다.
 * inactive: 이번 기간이 아님 / no-account: 생활비 계좌 없음 / no-balance: 잔액이 하나라도 없음 /
 * before-period: 잔액이 이번 기간 시작 전 값 / future: 잔액 시각이 오늘보다 뒤(시계 오류) / old: 3일 넘게 지남
 */
export type BalanceReason = 'ok' | 'inactive' | 'no-account' | 'no-balance' | 'before-period' | 'future' | 'old'

/** 생활비 계좌(숨기지 않은 것)의 잔액 합과 그 잔액을 써도 되는지. 잔액 시각은 한국 날짜로 본다. */
function livingBalance(accounts: Account[], p: Range, todayStr: string): { reason: BalanceReason; sum: number; balanceAt: string | null } {
  const living = accounts.filter((a) => a.role === 'living' && !a.archived)
  let latest: string | null = null
  for (const a of living) if (a.balanceAt && (latest === null || Date.parse(a.balanceAt) > Date.parse(latest))) latest = a.balanceAt
  const sum = living.reduce((s, a) => s + (a.balance ?? 0), 0)
  const dates = living.map((a) => (a.balanceAt ? kstDate(a.balanceAt) : ''))
  const reason: BalanceReason =
    todayStr < p.start || todayStr > p.end
      ? 'inactive'
      : !living.length
        ? 'no-account'
        : living.some((a) => a.balance === null || a.balanceAt === null)
          ? 'no-balance'
          : dates.some((d) => d < p.start)
            ? 'before-period'
            : dates.some((d) => d > todayStr)
              ? 'future'
              : dates.some((d) => diffDays(d, todayStr) > BALANCE_STALE_DAYS)
                ? 'old'
                : 'ok'
  return { reason, sum, balanceAt: latest }
}

export interface DailyAllowance {
  /** 생활비 예산 */
  budget: number
  budgetSource: LivingBudget['source']
  /** 이번 기간 시작~오늘 쓴 생활비(예산 제외 건 빼고, 오늘보다 뒤 날짜 기록 빼고). 생활비 분석 합계와 같다 */
  spent: number
  /** 생활비 남은 돈. 잔액 모드면 생활비 계좌 잔액 합, 예산 모드면 예산 - 쓴 돈 */
  left: number
  /** 오늘 포함 남은 날 수. 기간이 지났으면 0 */
  daysLeft: number
  /**
   * 하루치. 잔액 모드: (잔액 합 + 오늘 생활비 계좌에서 나간 생활비) / 남은 날.
   * 예산 모드: (예산 - 어제까지 쓴 돈) / 남은 날. 둘 다 내림.
   */
  perDay: number
  spentToday: number
  /** 오늘 더 쓸 수 있는 돈 = 하루치 - 오늘 쓴 생활비 전체. 음수면 오늘 몫을 넘김 */
  todayLeft: number
  state: 'before' | 'active' | 'after'
  /** balance: 생활비 계좌 잔액으로 계산 / budget: 예산 - 쓴 돈으로 계산 */
  mode: 'balance' | 'budget'
  /** 잔액을 안 쓴 이유. 잔액 모드면 'ok' */
  reason: BalanceReason
  /** 생활비 계좌 중 가장 늦은 잔액 시각 */
  balanceAt: string | null
  /** 생활비 계좌 잔액 합. 예산 모드면 null */
  balanceNow: number | null
}

/**
 * 홈 맨 위 "오늘 쓸 돈". 생활비만 센다. 고정비, 커플, 비정기, 예산 제외 건, 취소된 결제는 빠진다.
 * 생활비 계좌 잔액을 쓸 수 있으면 잔액으로, 아니면 예산 - 쓴 돈으로 계산한다.
 * 잔액에는 오늘 생활비 계좌에서 나간 돈이 이미 빠져 있다고 보고 그만큼 되돌려 하루치를 나눈다.
 * 현금이나 다른 계좌에서 낸 생활비는 잔액과 상관없으니 오늘 쓴 돈에서만 뺀다.
 */
export function dailyAllowance(txs: Tx[], ctx: Ctx, budgets: Budget[], p: Period, todayStr: string): DailyAllowance {
  const groups = groupOf(ctx.categories)
  const roles = roleOf(ctx.accounts)
  const net = netAmounts(txs, todayStr)
  const lb = livingBudget(txs, budgets, ctx, p, todayStr)
  const bal = livingBalance(ctx.accounts, p, todayStr)
  let spent = 0
  let spentToday = 0
  let fromLivingToday = 0
  for (const t of txs) {
    if (!inPeriod(t, p) || t.date > todayStr || t.excluded || !isLivingSpend(t, groups, roles)) continue
    const n = net(t)
    spent += n
    if (t.date !== todayStr) continue
    spentToday += n
    if (t.payMethod !== 'cash' && t.accountId && roles.get(t.accountId) === 'living') fromLivingToday += n
  }
  const state = todayStr < p.start ? 'before' : todayStr > p.end ? 'after' : 'active'
  const daysLeft = state === 'active' ? diffDays(todayStr, p.end) + 1 : state === 'before' ? p.days : 0
  const spentBefore = state === 'active' ? spent - spentToday : spent
  const useBalance = bal.reason === 'ok'
  const perDay =
    daysLeft <= 0
      ? 0
      : useBalance
        ? Math.floor((bal.sum + fromLivingToday) / daysLeft)
        : Math.max(0, Math.floor((lb.amount - spentBefore) / daysLeft))
  return {
    budget: lb.amount,
    budgetSource: lb.source,
    spent,
    left: useBalance ? bal.sum : lb.amount - spent,
    daysLeft,
    perDay,
    spentToday: state === 'active' ? spentToday : 0,
    todayLeft: state === 'active' ? perDay - spentToday : 0,
    state,
    mode: useBalance ? 'balance' : 'budget',
    reason: bal.reason,
    balanceAt: bal.balanceAt,
    balanceNow: useBalance ? bal.sum : null,
  }
}

/**
 * 지난달 같은 날까지의 범위. 이번 범위는 기간 첫날~오늘.
 * 지난 범위는 지난 기간 첫날부터, 지난 기간 안에서 오늘과 같은 날짜(일)까지.
 * 그 날짜가 지난 기간에 없으면 지난 기간 끝까지.
 * 예) 시작일 25, 오늘 12/10 → 10/25~11/10. 시작일 1, 오늘 3/30 → 2/1~2/28. 시작일 25, 오늘 3/30 → 2/25~3/24. 시작일 25, 오늘 10/31 → 9/25~10/24.
 */
export function lastPeriodSameRange(p: Period, todayStr: string): { cur: Range; prev: Range } {
  const end = todayStr < p.start ? p.start : todayStr > p.end ? p.end : todayStr
  const q = periodByKey(shiftKey(p.key, -1), Number(p.start.slice(8, 10)))
  const day = Number(end.slice(8, 10))
  // 그 날짜는 시작일 이상이면 지난 기간이 시작하는 달, 아니면 그다음 달에 있다
  let [y, m] = q.start.split('-').map(Number)
  if (day < Number(q.start.slice(8, 10))) [y, m] = m === 12 ? [y + 1, 1] : [y, m + 1]
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const prevEnd = day > daysInMonth ? q.end : ymd(y, m, day)
  return { cur: { start: p.start, end }, prev: { start: q.start, end: prevEnd < q.start ? q.start : prevEnd > q.end ? q.end : prevEnd } }
}

/**
 * 생활비 분석에 넣는 기록과 실제 금액: 범위 안, 생활비 지출, 예산 제외 아님, 더치페이 뺀 금액이 0보다 큼.
 * 더치페이로 받은 돈도 범위 끝 날짜까지 받은 것만 뺀다(이번 범위 끝은 오늘이라 오늘보다 뒤 날짜로 받은 돈은 빼지 않는다).
 */
function livingRows(txs: Tx[], ctx: Ctx, range: Range): { t: Tx; amount: number }[] {
  const groups = groupOf(ctx.categories)
  const roles = roleOf(ctx.accounts)
  const net = netAmounts(txs, range.end)
  const out: { t: Tx; amount: number }[] = []
  for (const t of txs) {
    if (!inPeriod(t, range) || t.excluded || !isLivingSpend(t, groups, roles)) continue
    const amount = net(t)
    if (amount > 0) out.push({ t, amount })
  }
  return out
}

/** 범위 안 생활비를 카테고리별로 모은다. 카테고리 없이 생활비 계좌에서 나간 돈은 '' 키(미분류). */
export function livingByCategory(txs: Tx[], ctx: Ctx, range: Range): Map<string, number> {
  const m = new Map<string, number>()
  for (const { t, amount } of livingRows(txs, ctx, range)) {
    const k = t.categoryId ?? ''
    m.set(k, (m.get(k) ?? 0) + amount)
  }
  return m
}

export interface MerchantRank {
  /** 대표 가게 이름. 가게가 없으면 '' */
  merchant: string
  amount: number
  count: number
}

/** 범위 안 생활비 가게 순위. 저장된 가게 이름(서버가 저장할 때 정리함)으로 묶는다. 금액, 건수 많은 순, 이름순. */
export function merchantRanking(txs: Tx[], ctx: Ctx, range: Range): MerchantRank[] {
  return rankByMerchant(livingRows(txs, ctx, range))
}

/** 기록과 금액을 가게 이름(앞뒤 공백 정리)으로 묶어 금액, 건수 많은 순, 이름순으로 정렬한다 */
export function rankByMerchant(rows: { t: Tx; amount: number }[]): MerchantRank[] {
  const m = new Map<string, MerchantRank>()
  for (const { t, amount } of rows) {
    const k = t.merchant.trim()
    const r = m.get(k) ?? { merchant: k, amount: 0, count: 0 }
    r.amount += amount
    r.count += 1
    m.set(k, r)
  }
  return [...m.values()].sort(
    (a, b) => b.amount - a.amount || b.count - a.count || (a.merchant < b.merchant ? -1 : a.merchant > b.merchant ? 1 : 0),
  )
}

export interface LivingAnalysis {
  /** 이번 범위(기간 시작~오늘) 생활비 합계. 오늘 쓸 돈의 spent 와 같다 */
  total: number
  /** 지난 범위 생활비 합계 */
  prevTotal: number
  cur: Range
  prev: Range
  /** key: 카테고리 id, '' 는 미분류. share: 이번 합계에서 차지하는 % */
  categories: { key: string; amount: number; prev: number; share: number }[]
  merchants: MerchantRank[]
  /** 지난 범위가 끝나기 전 기록이 하나라도 있는가. 없으면 비교할 데이터가 없다 */
  hasPrev: boolean
}

/** 홈 생활비 분석: 카테고리 비중, 지난달 같은 날까지 대비, 가게 순위 */
export function livingAnalysis(txs: Tx[], ctx: Ctx, p: Period, todayStr: string): LivingAnalysis {
  const { cur, prev } = lastPeriodSameRange(p, todayStr)
  const now = livingByCategory(txs, ctx, cur)
  const before = livingByCategory(txs, ctx, prev)
  const sum = (m: Map<string, number>) => [...m.values()].reduce((s, v) => s + v, 0)
  const total = sum(now)
  const keys = new Set([...now.keys(), ...before.keys()])
  const categories = [...keys]
    .map((key) => {
      const amount = now.get(key) ?? 0
      return { key, amount, prev: before.get(key) ?? 0, share: total > 0 ? Math.round((amount / total) * 100) : 0 }
    })
    .sort((a, b) => b.amount - a.amount || b.prev - a.prev)
  const hasPrev = txs.some((t) => t.date <= prev.end)
  return { total, prevTotal: sum(before), cur, prev, categories, merchants: merchantRanking(txs, ctx, cur), hasPrev }
}

/** 날짜별 쓴 돈(내 지출 전부, 예산 제외 건 포함: 실제로 나간 돈을 보여준다). 오늘 뒤 날짜는 세지 않는다. */
export function spentByDate(txs: Tx[], ctx: Ctx, p: Period, todayStr: string): Map<string, number> {
  const roles = roleOf(ctx.accounts)
  const asOf = countedUntil(p, todayStr)
  const net = netAmounts(txs, asOf)
  const m = new Map<string, number>()
  for (const t of txs) {
    if (!inPeriod(t, p) || t.date > asOf || !isMySpend(t, roles)) continue
    m.set(t.date, (m.get(t.date) ?? 0) + net(t))
  }
  return m
}

/** 자산 탭 계좌 순서: 숨기지 않은 계좌를 역할 순서(ROLES)로, 같은 역할 안에서는 sort 순 */
export function assetAccounts(accounts: Account[]): Account[] {
  const order = new Map(ROLES.map((r, i) => [r.key, i]))
  return accounts
    .filter((a) => !a.archived)
    .sort((a, b) => (order.get(a.role) ?? 99) - (order.get(b.role) ?? 99) || a.sort - b.sort)
}

/** 알림을 읽는 은행(_shared/parse.ts 가 내는 bank). 이 밖의 은행 계좌에는 알림 잔액이 들어오지 않는다 */
const ALERT_BANKS = ['농협', '토스뱅크']

/**
 * 알림 잔액이 들어올 수 없는 계좌인가. 알림이 계좌를 고르는 규칙(_shared/accounts.ts pickAccount)으로 바로 따진다.
 * 생활비·월급 계좌는 은행이 맞는 계좌가 없을 때 역할로 골라질 수 있어 알림 계좌로 본다.
 * 은행 이름이 비었거나 알림을 읽는 은행(농협, 토스뱅크)이 아니면 손 잔액 계좌다.
 * 알림 구분 글이 있으면 알림이 고를 수 있다. 없으면 그 은행 알림이 이 계좌로 가는지 본다.
 * 대체 역할은 알림이 실제로 쓰는 것만 본다: 농협은 계좌 알림뿐이라 월급, 토스뱅크는 카드·입금 모두 생활비. 그래서 계좌 순서와 상관없다.
 * 예: 기본 계좌 그대로의 커플통장(토스뱅크, 구분 글 없음)은 토스 알림이 늘 토스 생활비통장으로 가니 손 잔액 계좌다.
 */
export function isManualBalance(a: Account, accounts: Account[]): boolean {
  if (a.role === 'living' || a.role === 'salary') return false
  const bank = ALERT_BANKS.find((b) => sameBankName(a.bank.trim(), b))
  if (!bank) return true
  if (a.matchText) return false
  const list = accounts.some((x) => x.id === a.id) ? accounts : [...accounts, a]
  return pickAccount(list, bank, '', alertFallbackRole(bank, false)).account?.id !== a.id
}

/**
 * 다른 내 계좌에서 커플통장(accountId)에 넣은 돈인가. 커플통장 장부(넣은 돈)와 커플통장 추정 잔액이 같이 쓴다.
 * 커플이 아닌 계좌에서 이 계좌로 옮긴 돈, 또는 받는 계좌 없이 적은 커플 카테고리 지출(손으로 적은 커플 입금).
 */
function isCoupleDeposit(t: Tx, accountId: string, roles: Map<string, AccountRole>, groups: Map<string, GroupKey>): boolean {
  if (t.accountId && roles.get(t.accountId) === 'couple') return false
  if (t.toAccountId === accountId) return true
  return !t.toAccountId && t.kind === 'expense' && !!t.categoryId && groups.get(t.categoryId) === 'couple'
}

/**
 * 기록을 고쳐 저장할 때 남길 받는 계좌. 커플통장 입금(받는 계좌가 커플인 커플 카테고리 지출)은
 * 지출 그대로, 나간 계좌 그대로, 커플 카테고리 그대로일 때만 받는 계좌를 남긴다. 그 밖에는 null(커플 입금으로 세지 않게).
 * 이동 기록은 받는 계좌를 그대로 두므로 여기서 다루지 않는다.
 */
export function keptToAccount(prev: Tx | undefined, next: Pick<Tx, 'kind' | 'accountId' | 'categoryId'>, ctx: Ctx): string | null {
  if (!prev?.toAccountId || next.kind !== 'expense' || next.accountId !== prev.accountId) return null
  if (next.accountId && roleOf(ctx.accounts).get(next.accountId) === 'couple') return null
  if (!next.categoryId || groupOf(ctx.categories).get(next.categoryId) !== 'couple') return null
  return prev.toAccountId
}

export interface EstimatedBalance {
  /** 보여 줄 잔액. 잔액을 모르면 null */
  amount: number | null
  /** 손 잔액 뒤 기록으로 바뀐 값이면 true */
  estimated: boolean
  /** 손 잔액 뒤 기록으로 더하고 뺀 돈 */
  since: number
}

/**
 * 계좌 잔액. ctx.accounts 는 같은 가계부 계좌 전부(알림이 올 수 있는지 따질 때 쓴다). 손 잔액 계좌(isManualBalance)는 잔액을 넣은 뒤(createdAt > balanceAt) 기록된 입출금을 더해 추정한다.
 * 들어온 돈: 이 계좌로 옮긴 돈(이동, 커플 입금), 확인한 수입. 커플통장은 장부의 넣은 돈과 같은 기준(isCoupleDeposit)이다.
 * 나간 돈: 이 계좌에서 나간 지출과 이동. 취소된 기록은 뺀다.
 * 알림 잔액 계좌는 추정하지 않고 저장된 잔액 그대로 쓴다.
 */
export function estimatedBalance(a: Account, txs: Tx[], ctx: Ctx): EstimatedBalance {
  if (a.balance === null || a.balanceAt === null || !isManualBalance(a, ctx.accounts)) return { amount: a.balance, estimated: false, since: 0 }
  const roles = roleOf(ctx.accounts)
  const groups = groupOf(ctx.categories)
  const deposit = (t: Tx) => (a.role === 'couple' ? isCoupleDeposit(t, a.id, roles, groups) : t.toAccountId === a.id)
  const base = Date.parse(a.balanceAt)
  let since = 0
  for (const t of txs) {
    if (t.canceledAt || !(Date.parse(t.createdAt) > base)) continue
    if (deposit(t)) since += t.amount
    else if (t.accountId === a.id && t.kind === 'income' && !t.review) since += t.amount
    else if (t.accountId === a.id && (t.kind === 'expense' || t.kind === 'transfer')) since -= t.amount
  }
  return { amount: a.balance + since, estimated: since !== 0, since }
}

/**
 * 순자산: 숨기지 않은 계좌 잔액(추정 포함) 합계. 커플통장은 넣을 때 이미 내 지출이라 뺀다.
 * 잔액을 모르는 계좌는 더하지 않고 unknown 으로 센다.
 */
export function netWorth(txs: Tx[], ctx: Ctx): { total: number; unknown: number } {
  let total = 0
  let unknown = 0
  for (const a of ctx.accounts) {
    if (a.archived || a.role === 'couple') continue
    const { amount } = estimatedBalance(a, txs, ctx)
    if (amount === null) unknown += 1
    else total += amount
  }
  return { total, unknown }
}

export interface CoupleLedger {
  /** 다른 내 계좌에서 넣은 돈 */
  deposited: number
  /** 커플통장에서 쓴 돈 */
  spent: number
  /** 쓴 기록. 날짜, 같은 날이면 기록 시각 내림차순 */
  rows: Tx[]
  merchants: MerchantRank[]
}

/**
 * 커플통장 장부(기간 첫날~오늘, 취소 제외).
 * 넣은 돈: 커플이 아닌 계좌에서 이 계좌로 옮긴 돈, 또는 받는 계좌 없이 적은 커플 카테고리 지출.
 * 쓴 돈: 이 계좌에서 나간 지출 원래 금액(더치페이 차감, 예산 제외 표시는 보지 않음).
 * 내 지출 합계에는 넣지 않는다(isMySpend).
 */
export function coupleLedger(txs: Tx[], ctx: Ctx, accountId: string, p: Period, todayStr: string): CoupleLedger {
  const roles = roleOf(ctx.accounts)
  const groups = groupOf(ctx.categories)
  const asOf = countedUntil(p, todayStr)
  let deposited = 0
  const rows: Tx[] = []
  for (const t of txs) {
    if (!inPeriod(t, p) || t.date > asOf || t.canceledAt) continue
    if (t.kind === 'expense' && t.accountId === accountId) {
      rows.push(t)
      continue
    }
    if (isCoupleDeposit(t, accountId, roles, groups)) deposited += t.amount
  }
  rows.sort((a, b) => (a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : b.date.localeCompare(a.date)))
  return {
    deposited,
    spent: rows.reduce((s, t) => s + t.amount, 0),
    rows,
    merchants: rankByMerchant(rows.map((t) => ({ t, amount: t.amount }))),
  }
}

/** 경조사 카테고리인가: 비정기 묶음에서 이름이 '경조사'. 숨긴 것도 포함 */
export function isEventCategory(c: Category): boolean {
  return c.groupKey === 'irregular' && c.name.trim() === '경조사'
}

/** 이 계좌에서 올해(오늘까지) 낸 경조사. 취소 제외, 원래 금액, 날짜 내림차순 */
export function yearlyEvents(txs: Tx[], categories: Category[], accountId: string, todayStr: string): { total: number; rows: Tx[] } {
  const ids = new Set(categories.filter(isEventCategory).map((c) => c.id))
  const year = todayStr.slice(0, 4)
  const rows = txs
    .filter(
      (t) =>
        t.kind === 'expense' &&
        !t.canceledAt &&
        t.accountId === accountId &&
        !!t.categoryId &&
        ids.has(t.categoryId) &&
        t.date.slice(0, 4) === year &&
        t.date <= todayStr,
    )
    .sort((a, b) => (a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : b.date.localeCompare(a.date)))
  return { total: rows.reduce((s, t) => s + t.amount, 0), rows }
}

/** 정산에서 지출을 나누는 묶음. none 은 미분류(카테고리 없이 생활비 계좌가 아닌 곳에서 나간 돈, 지운 카테고리, 수입 카테고리) */
export type SpendGroup = Exclude<GroupKey, 'income'> | 'none'
export const SPEND_GROUPS: SpendGroup[] = ['living', 'fixed', 'couple', 'irregular', 'none']

/**
 * 지출의 묶음. 카테고리가 있으면 그 카테고리 묶음, 없으면 생활비 계좌에서 나간 돈만 생활비로 본다(isLivingSpend 와 같은 규칙).
 * 커플통장에 넣은 돈은 늘 커플 카테고리 지출로 저장돼서 따로 보지 않는다(applyTransfer, 확인함의 내 계좌에서 온 돈, 서버 수집 모두).
 */
export function spendGroupOf(t: Tx, groups: Map<string, GroupKey>, roles: Map<string, AccountRole>): SpendGroup {
  if (t.categoryId) {
    const g = groups.get(t.categoryId)
    return !g || g === 'income' ? 'none' : g
  }
  return t.accountId && roles.get(t.accountId) === 'living' ? 'living' : 'none'
}

/**
 * 내 수입으로 세는 기록인가: 수입, 취소 아님, 확인 전 입금 아님, 더치페이로 받은 돈 아님(지출을 줄인다),
 * 커플통장에 들어온 돈 아님(별도 장부).
 */
export function isMyIncome(t: Tx, roles: Map<string, AccountRole>): boolean {
  if (t.kind !== 'income' || t.canceledAt || t.review || t.offsetOf) return false
  return !(t.accountId && roles.get(t.accountId) === 'couple')
}

export interface PeriodSummary {
  income: number
  /** 내 지출(더치페이 뺀 금액, 예산 제외·확인 필요 포함). 기록 탭 쓴 돈과 같다 */
  spent: number
  /**
   * 모은 돈 = 저축 계좌로 넣은 돈(savedIn). 저축 계좌끼리, 커플통장에서 옮긴 돈은 빼고, 0보다 작아지지 않는다.
   * 저축 계좌에서 꺼낸 돈(다른 계좌로 옮긴 이동, 저축 계좌에서 바로 낸 지출)은 빼지 않는다.
   */
  saved: number
  /** 저축 ÷ 수입(%, 반올림). 수입이 0이면 null */
  savingRate: number | null
  /** 수입 - 내 지출 - 저축. 음수일 수 있다 */
  left: number
  /** 내 지출 중 예산 제외 건 */
  excluded: number
  groups: Record<SpendGroup, { spent: number; excluded: number }>
}

const rate = (saved: number, income: number) => (income > 0 ? Math.round((saved / income) * 100) : null)

/**
 * 정산 요약. 기간 시작~countedUntil(기간 끝과 오늘 중 이른 날) 날짜의 기록만 센다. 아직 시작하지 않은 기간이면 null.
 * 내 지출은 기록 탭 쓴 돈과 같은 규칙(isMySpend, 더치페이 차감, 예산 제외 포함)이다.
 * 묶음별 예산 대비는 spent - excluded 로 본다(홈 예산 진행과 같다).
 */
export function periodSummary(txs: Tx[], ctx: Ctx, p: Period, todayStr: string): PeriodSummary | null {
  if (todayStr < p.start) return null
  const roles = roleOf(ctx.accounts)
  const cats = groupOf(ctx.categories)
  const until = countedUntil(p, todayStr)
  const net = netAmounts(txs, until)
  const groups = Object.fromEntries(SPEND_GROUPS.map((g) => [g, { spent: 0, excluded: 0 }])) as PeriodSummary['groups']
  let income = 0
  let spent = 0
  let excluded = 0
  for (const t of txs) {
    if (!inPeriod(t, p) || t.date > until) continue
    if (isMyIncome(t, roles)) income += t.amount
    if (!isMySpend(t, roles)) continue
    const n = net(t)
    const g = groups[spendGroupOf(t, cats, roles)]
    spent += n
    g.spent += n
    if (t.excluded) {
      excluded += n
      g.excluded += n
    }
  }
  const saved = savedIn(txs, ctx.accounts, { start: p.start, end: until })
  return { income, spent, saved, savingRate: rate(saved, income), left: income - spent - saved, excluded, groups }
}

export interface YearSummary {
  /** 기간 키가 그해 1월~12월인 기간 12개. 아직 시작하지 않은 기간은 summary 가 null */
  rows: { period: Period; summary: PeriodSummary | null }[]
  total: { income: number; spent: number; saved: number; savingRate: number | null }
  /** 묶음별 올해 지출 합계 */
  groups: Record<SpendGroup, number>
}

/**
 * 연간: 기간 키가 그해 1월~12월인 기간 12개. 예산, 정산, 기간 이름(PeriodNav)과 같은 키라 같은 기간을 같은 달로 부른다.
 * 시작일이 16일 이상이면 1월 기간은 지난해 12월에 시작한다. 합계 저축률은 합계로 다시 계산한다.
 */
export function yearSummary(txs: Tx[], ctx: Ctx, startDay: number, year: number, todayStr: string): YearSummary {
  const rows = Array.from({ length: 12 }, (_, i) => {
    const period = periodByKey(ymd(year, i + 1, 1).slice(0, 7), startDay)
    return { period, summary: periodSummary(txs, ctx, period, todayStr) }
  })
  const total = { income: 0, spent: 0, saved: 0 }
  const groups = Object.fromEntries(SPEND_GROUPS.map((g) => [g, 0])) as Record<SpendGroup, number>
  for (const { summary: s } of rows) {
    if (!s) continue
    total.income += s.income
    total.spent += s.spent
    total.saved += s.saved
    for (const g of SPEND_GROUPS) groups[g] += s.groups[g].spent
  }
  return { rows, total: { ...total, savingRate: rate(total.saved, total.income) }, groups }
}

/** 손으로 적기 위쪽의 자주 쓰는 항목 버튼 하나 */
export interface FrequentItem {
  /** `카테고리|계좌|메모` */
  key: string
  /** 버튼 이름. 금액은 화면에서 붙인다 */
  label: string
  /** 카테고리가 없으면(커플통장 안 지출) living */
  groupKey: GroupKey
  categoryId: string | null
  accountId: string | null
  /** 앞뒤 공백을 지운 메모(빈 문자열일 수 있음) */
  memo: string
  /** 그 묶음의 가장 최근 기록 금액 */
  amount: number
  /** 그 묶음의 가장 최근 기록 결제수단 */
  payMethod: PayMethod
  count: number
}

export const FREQUENT_DAYS = 90
export const FREQUENT_LIMIT = 6

/**
 * 자주 쓰는 항목: 오늘 포함 90일 동안 손으로 적은 지출을 (카테고리, 계좌, 메모)로 묶어 많이 쓴 순 6개.
 * 손 입력 지출만 본다. 새 기록으로는 이동을 만들 수 없고 손으로 적은 지출의 받는 계좌는 늘 비어 있다.
 * 알림 기록은 자동으로 들어와서 손으로 적을 일이 적다.
 * 취소·확인 전 기록, 숨긴 계좌, 지운 카테고리는 뺀다. 금액·결제수단은 가장 최근 기록 값이다.
 */
export function frequentItems(txs: Tx[], ctx: Ctx, todayStr: string): FrequentItem[] {
  const from = addDays(todayStr, -(FREQUENT_DAYS - 1))
  const accs = new Map(ctx.accounts.map((a) => [a.id, a]))
  const cats = new Map(ctx.categories.map((c) => [c.id, c]))
  const picked = txs.filter((t) => {
    if (t.source !== 'manual' || t.kind !== 'expense' || t.canceledAt || t.review || t.date < from) return false
    const a = t.accountId ? accs.get(t.accountId) : undefined
    if (t.accountId && (!a || a.archived)) return false
    if (!t.categoryId) return a?.role === 'couple'
    const c = cats.get(t.categoryId)
    return !!c && !c.archived && c.groupKey !== 'income'
  })
  picked.sort((x, y) => (x.date === y.date ? y.createdAt.localeCompare(x.createdAt) : y.date.localeCompare(x.date)))

  // 가장 최근 기록부터 보므로 묶음에 처음 들어온 기록이 금액·결제수단을 정한다. order 는 가장 최근 순서
  const byKey = new Map<string, FrequentItem & { order: number }>()
  for (const t of picked) {
    const memo = t.memo.trim()
    const key = `${t.categoryId ?? ''}|${t.accountId ?? ''}|${memo}`
    const cur = byKey.get(key)
    if (cur) {
      cur.count++
      continue
    }
    byKey.set(key, {
      key,
      label: '',
      groupKey: (t.categoryId && cats.get(t.categoryId)?.groupKey) || 'living',
      categoryId: t.categoryId,
      accountId: t.accountId,
      memo,
      amount: t.amount,
      payMethod: t.payMethod,
      count: 1,
      order: byKey.size,
    })
  }
  const top = [...byKey.values()].sort((x, y) => y.count - x.count || x.order - y.order).slice(0, FREQUENT_LIMIT)

  // 이름: 메모, 없으면 카테고리 이름. 카테고리 없는 커플통장 안 지출은 커플 카테고리(커플통장 입금)와 겹치지 않게 'OO에서 쓴 돈'
  const accName = (i: FrequentItem) => (i.accountId ? accs.get(i.accountId)?.name : undefined) ?? '계좌 없음'
  const catPart = (i: FrequentItem) => (i.categoryId ? cats.get(i.categoryId)!.name : `${accName(i)}에서 쓴 돈`)
  const groupCat = (i: FrequentItem) => (i.categoryId ? `${GROUP_LABEL[i.groupKey]} ${catPart(i)}` : catPart(i))
  // 이름이 같은 항목끼리는 아래 붙이는 방식을 차례로 해 보고 모두 달라지는 첫 방식을 쓴다
  const suffixes: ((i: FrequentItem) => string)[] = [
    catPart,
    accName,
    groupCat,
    (i) => `${catPart(i)} · ${accName(i)}`,
    (i) => `${groupCat(i)} · ${accName(i)}`,
  ]
  const items = top.map(({ order: _order, ...i }) => ({ ...i, label: i.memo || catPart(i) }))
  const byBase = new Map<string, FrequentItem[]>()
  for (const i of items) byBase.set(i.label, [...(byBase.get(i.label) ?? []), i])
  for (const [base, same] of byBase) {
    if (same.length < 2) continue
    // 어떤 방식으로도 갈리지 않으면(메모만 '식비'와 빈 값으로 다른 경우 등) 이름은 그대로 두고 번호로 가른다
    const f = suffixes.find((fn) => new Set(same.map(fn)).size === same.length)
    if (f) for (const i of same) i.label = `${base} · ${f(i)}`
  }
  // 그래도 겹치면(계좌·카테고리 이름까지 같을 때) 뒤쪽 항목에 번호를 붙인다
  const used = new Set<string>()
  for (const i of items) {
    let label = i.label
    for (let n = 2; used.has(label); n++) label = `${i.label} ${n}`
    used.add((i.label = label))
  }
  return items
}
