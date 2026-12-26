// 확인함 처리. 확인 필요 기록과 미분류 지출을 하나씩 골라 처리한다. 화면 없이 테스트하는 순수 함수만 둔다.
import { inPeriod, isMySpend, netAmounts, roleOf, type Ctx } from './calc.ts'
import { periodOf } from './period.ts'
import type { Account, Category, Tx } from './types.ts'

/** 규칙이 하는 일 */
export type RuleTarget = { action: 'category'; categoryId: string } | { action: 'transfer'; toAccountId: string } | { action: 'ignore' }

/** 확인함에서 고른 처리 */
export type InboxChoice =
  | { type: 'expense'; categoryId: string }
  /** 내 계좌로 옮긴 돈. 커플통장도 이것(받는 계좌가 couple 이면 커플 지출로 남는다) */
  | { type: 'transfer'; toAccountId: string }
  | { type: 'income'; categoryId: string }
  | { type: 'dutch'; expenseId: string }
  | { type: 'fromMine'; fromAccountId: string }
  | { type: 'skip' }

/** 화면에 보이는 처리 종류. couple 은 transfer 를 커플통장으로 고르는 것 */
export type InboxOption = 'expense' | 'transfer' | 'couple' | 'skip' | 'income' | 'dutch' | 'fromMine'

export interface InboxResult {
  /** 고친 기록. null 이면 지운다 */
  tx: Tx | null
  /** 저장할 규칙. 키워드는 가게(받는 곳) 이름 */
  rule: { keyword: string; target: RuleTarget } | null
}

/**
 * 지출로 들어온 기록을 "내 계좌로 이동"으로 바꾼다.
 * 커플통장으로 보낸 돈은 넣는 순간 내 지출이라 커플 카테고리 지출로 남기고 받는 곳만 적는다.
 */
export function applyTransfer(t: Tx, toAccountId: string, accounts: Account[], categories: Category[]): Tx {
  const to = accounts.find((a) => a.id === toAccountId)
  if (to?.role === 'couple') {
    const couple = categories.find((c) => c.groupKey === 'couple' && !c.archived)
    return { ...t, kind: 'expense', toAccountId, categoryId: couple?.id ?? t.categoryId, review: false }
  }
  return { ...t, kind: 'transfer', toAccountId, categoryId: null, review: false }
}

const bySort = (a: Account, b: Account) => a.sort - b.sort

/**
 * 이 기록에 고를 수 있는 처리와 계좌 목록.
 * 나간 돈: 카드는 지출·기록 안 함만. 이체는 지출·내 계좌로 옮김·커플통장(숨기지 않은 커플 계좌가 있을 때)·기록 안 함.
 * 들어온 돈: 월급·수입·더치페이·내 계좌에서 온 돈(입금 계좌를 알 때)·기록 안 함.
 */
export function inboxOptions(t: Tx, accounts: Account[]) {
  const active = accounts.filter((a) => !a.archived).sort(bySort)
  const moveTo = active.filter((a) => a.id !== t.accountId && a.role !== 'couple')
  const couple = active.find((a) => a.role === 'couple') ?? null
  const fromAccounts = active.filter((a) => a.id !== t.accountId)
  const options: InboxOption[] =
    t.kind === 'income'
      ? ['income', 'dutch', ...(t.accountId ? (['fromMine'] as const) : []), 'skip']
      : t.payMethod === 'card'
        ? ['expense', 'skip']
        : ['expense', ...(moveTo.length ? (['transfer'] as const) : []), ...(couple ? (['couple'] as const) : []), 'skip']
  return { options, moveTo, couple, fromAccounts }
}

/**
 * 고른 처리로 기록을 고치고, 자동(learn)이면 받는 곳 이름으로 규칙을 만든다.
 * 나간 돈 기록 안 함은 무시 규칙을 만든다. 무시 규칙은 이름이 들어 있기만 하면 맞아서 이름이 겹치는 다른 가게
 * 기록까지 지우므로, 화면에서는 이때만 자동 토글을 꺼 둔 채로 보여 준다.
 * 더치페이, 내 계좌에서 온 돈, 들어온 돈 기록 안 함은 규칙을 만들지 않는다.
 * 내 계좌에서 온 돈이 커플통장에 들어온 것이면 이동이 아니라 보낸 계좌의 커플 지출로 남긴다(정산·기록 탭 합계에 커플로 잡히게).
 * 입금과 출금이 같은 키워드 칸을 같이 써서, 내 이름 규칙이 출금 이동 규칙을 덮어쓰지 않게 한다.
 */
export function resolveInbox(t: Tx, choice: InboxChoice, ctx: Ctx, learn: boolean): InboxResult {
  const keyword = t.merchant.trim()
  const rule = (target: RuleTarget): InboxResult['rule'] => (learn && keyword ? { keyword, target } : null)
  switch (choice.type) {
    case 'expense':
      return { tx: { ...t, kind: 'expense', categoryId: choice.categoryId, offsetOf: null, review: false }, rule: rule({ action: 'category', categoryId: choice.categoryId }) }
    case 'transfer':
      return {
        tx: applyTransfer(t, choice.toAccountId, ctx.accounts, ctx.categories),
        rule: rule({ action: 'transfer', toAccountId: choice.toAccountId }),
      }
    case 'income':
      return { tx: { ...t, kind: 'income', categoryId: choice.categoryId, review: false }, rule: rule({ action: 'category', categoryId: choice.categoryId }) }
    case 'dutch':
      return { tx: { ...t, offsetOf: choice.expenseId, categoryId: null, review: false }, rule: null }
    case 'fromMine':
      // 보낸 계좌에서 입금 계좌로 옮긴 돈. 입금 계좌가 커플통장이면 applyTransfer 가 커플 카테고리 지출로 남긴다(넣는 순간 내 지출).
      return {
        tx: t.accountId
          ? applyTransfer({ ...t, accountId: choice.fromAccountId }, t.accountId, ctx.accounts, ctx.categories)
          : { ...t, kind: 'transfer', accountId: choice.fromAccountId, toAccountId: null, categoryId: null, review: false },
        rule: null,
      }
    case 'skip':
      return { tx: null, rule: t.kind === 'income' ? null : rule({ action: 'ignore' }) }
  }
}

/** 같은 이동인지 보는 조건: 같은 날, 같은 금액, 취소 안 됨 */
const sameMove = (a: Tx, b: Tx) => a.id !== b.id && !b.canceledAt && a.amount === b.amount && a.date === b.date

/** 같은 이동으로 보이는 반대쪽 기록과, 하나만 남길 때 바꿀 것 */
export interface MoveTwin {
  /** 찾은 반대쪽 기록. 화면에 보여 주고 사람이 같은 이동인지 고른다 */
  other: Tx
  put: Tx[]
  remove: string[]
}

/**
 * 내 계좌끼리 옮긴 돈은 출금 알림과 입금 알림이 따로 와서 확인함에 두 건으로 올라올 수 있다.
 * 한쪽을 이동으로 처리할 때 같은 날·같은 금액의 반대쪽 기록이 있으면 그것과, 이동을 하나만 남기게 바꿀 것을 돌려준다.
 * 보낸 사람 이름은 보지 않아서 남이 보낸 같은 금액도 잡힐 수 있다. 그래서 자동으로 지우지 않고
 * 화면에서 반대쪽 기록을 보여 준 뒤 사람이 고를 때만 적용한다. 반대쪽이 없으면 null.
 * - 출금을 내 계좌로 옮긴 돈으로: 받는 계좌의 확인 전 입금이 있으면 그 입금을 지우고,
 *   받는 계좌로 같은 이동이 이미 있으면(입금을 먼저 처리함) 출금만 지운다.
 * - 입금을 내 계좌에서 온 돈으로: 보낸 계좌의 확인 필요 출금이 있으면 그 출금을 이동으로 바꾸고 입금을 지우고,
 *   보낸 계좌에 같은 이동이 있으면 입금만 지운다.
 */
export function moveTwin(txs: Tx[], t: Tx, choice: InboxChoice, ctx: Ctx): MoveTwin | null {
  if (choice.type === 'transfer' && t.kind !== 'income') {
    // 커플통장으로 넣은 돈은 짝을 찾지 않는다. 커플통장 입금은 확인함에 오지 않아서(수집함에만 남음),
    // 같은 날 같은 금액의 커플 지출은 대부분 따로 실제로 보낸 다른 출금이다.
    if (ctx.accounts.find((a) => a.id === choice.toAccountId)?.role === 'couple') return null
    // 확인 전 입금을 먼저 짝으로 잡는다. 같은 날 같은 금액을 두 번 옮겼을 때 앞서 만든 이동을 짝으로 잡으면 이동 하나가 사라진다.
    const dep = txs.find((x) => sameMove(t, x) && x.kind === 'income' && x.review && !x.offsetOf && x.accountId === choice.toAccountId)
    if (dep) return { other: dep, put: [applyTransfer(t, choice.toAccountId, ctx.accounts, ctx.categories)], remove: [dep.id] }
    const moved = txs.find((x) => sameMove(t, x) && x.kind === 'transfer' && x.accountId === t.accountId && x.toAccountId === choice.toAccountId)
    return moved ? { other: moved, put: [], remove: [t.id] } : null
  }
  if (choice.type === 'fromMine' && t.kind === 'income' && t.accountId) {
    const to = t.accountId
    // 여기도 확인 필요 출금을 먼저 짝으로 잡고, 없을 때만 이미 있는 이동을 본다.
    const near = (x: Tx) => sameMove(t, x) && x.accountId === choice.fromAccountId
    const out = txs.find((x) => near(x) && x.kind === 'expense' && x.review && x.payMethod === 'transfer' && !x.categoryId)
    if (out) return { other: out, put: [applyTransfer(out, to, ctx.accounts, ctx.categories)], remove: [t.id] }
    // 커플통장으로 넣은 돈은 이동이 아니라 받는 계좌를 적은 커플 지출로 남아 있어서 그것도 같은 이동으로 본다.
    const moved = txs.find((x) => near(x) && (x.kind === 'transfer' || x.kind === 'expense') && x.toAccountId === to)
    return moved ? { other: moved, put: [], remove: [t.id] } : null
  }
  return null
}

/**
 * 하나만 남기기 토글의 처음 값. 반대쪽이 이미 기록한 이동이면(보낸 계좌, 받는 계좌, 날짜, 금액이 모두 같음) 켜 둔다.
 * 그대로 확인하면 같은 이동이 두 건 생겨 옮긴 돈(생활비로 옮긴 돈, 저축)이 두 배로 잡히기 때문이다.
 * 확인 전 입금과 확인 필요 출금끼리는 남이 보낸 같은 금액일 수 있어 꺼 둔다.
 * 커플통장에 넣은 돈(받는 계좌를 적은 커플 지출)도 같은 날 같은 금액을 실제로 두 번 넣었을 수 있어 꺼 둔다.
 */
export function mergeByDefault(twin: MoveTwin | null): boolean {
  return twin?.other.kind === 'transfer'
}

/**
 * 더치페이로 받은 돈을 연결할 지출 후보: 내 지출이고, 입금 날짜의 예산 기간 안이고, 입금 날짜까지(같은 날 포함).
 * 아직 확인 전이거나 카테고리가 없는 지출은 뺀다. 나중에 지우거나 이동으로 바뀔 수 있어서 연결이 쉽게 끊긴다.
 * 남은 금액(지출에서 이미 확인한 더치페이를 뺀 값)이 받은 돈보다 작은 지출도 뺀다. 내 몫이 0 아래로 내려가기 때문이다.
 * 최근 것부터(날짜, 같은 날이면 기록 시각 내림차순).
 */
export function dutchCandidates(txs: Tx[], deposit: Tx, ctx: Ctx, startDay: number): Tx[] {
  const roles = roleOf(ctx.accounts)
  const p = periodOf(deposit.date, startDay)
  const net = netAmounts(txs)
  return txs
    .filter(
      (t) =>
        t.id !== deposit.id &&
        !t.review &&
        !!t.categoryId &&
        isMySpend(t, roles) &&
        inPeriod(t, p) &&
        t.date <= deposit.date &&
        net(t) >= deposit.amount,
    )
    .sort((a, b) => (a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : b.date.localeCompare(a.date)))
}

/**
 * 더치페이로 연결한 지출이 지워지거나 지출이 아니게 되면(이동으로 바뀜, 결제 취소) 받은 돈이 어느 합계에도 안 잡힌다.
 * 그런 입금은 연결을 풀고 확인 필요로 되돌려 확인함에 다시 올린다. 바뀐 기록(changed)과 지운 id(removed)를 받아
 * 되돌릴 입금 목록을 돌려준다. 같이 바뀌거나 지워지는 입금은 건드리지 않는다.
 */
export function orphanedDutch(txs: Tx[], changed: Tx[], removed: string[]): Tx[] {
  const gone = new Set([...removed, ...changed.filter((t) => t.kind !== 'expense' || t.canceledAt).map((t) => t.id)])
  if (!gone.size) return []
  const touched = new Set([...removed, ...changed.map((t) => t.id)])
  return txs
    .filter((t) => t.kind === 'income' && t.offsetOf && gone.has(t.offsetOf) && !touched.has(t.id))
    .map((t) => ({ ...t, offsetOf: null, review: true }))
}
