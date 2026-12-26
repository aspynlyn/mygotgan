// 자동 분류 규칙 고르기. Edge Function(collect)과 앱이 같이 쓴다.
import type { GroupKey } from '../../../src/lib/types.ts'

export interface RuleLike {
  keyword: string
}

/** 띄어쓰기와 대소문자 차이는 무시한다. */
const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase()

/** 메모에 키워드가 들어 있는 규칙 중 키워드가 가장 긴 것(가장 구체적인 것)을 고른다. 없으면 null. */
export function matchRule<R extends RuleLike>(memo: string, rules: R[]): R | null {
  const m = norm(memo)
  if (!m) return null
  let best: R | null = null
  for (const r of rules) {
    const k = norm(r.keyword)
    if (k && m.includes(k) && (!best || k.length > norm(best.keyword).length)) best = r
  }
  return best
}

/** 규칙이 하는 일까지 있는 규칙 */
export interface DirectedRule extends RuleLike {
  action: 'category' | 'transfer' | 'ignore'
  categoryId: string | null
}

/**
 * 고른 규칙을 이 방향(out: 출금·카드, in: 입금)에 써도 되는지. 못 쓰면 null.
 * 입금과 출금이 같은 키워드 칸을 같이 써서, 수입 규칙이 지출에 붙거나 지출·이동 규칙이 입금에 붙지 않게 한다.
 * 출금: 수입 카테고리 규칙만 뺀다. 입금: 수입 카테고리 규칙만 쓴다.
 * 무시 규칙은 나간 돈에만 쓴다. 확인함에서 나간 돈을 기록 안 함으로 고르면 받는 사람 이름으로 무시 규칙이 생기는데,
 * 입금에도 쓰면 그 사람이 보낸 더치페이 입금까지 말없이 버려진다(ruleSide 에서 무시를 out 으로 보는 것과 같다).
 */
export function ruleForDirection<R extends DirectedRule>(rule: R | null, dir: 'out' | 'in', groups: Map<string, GroupKey>): R | null {
  if (!rule) return null
  const income = rule.action === 'category' && !!rule.categoryId && groups.get(rule.categoryId) === 'income'
  if (dir === 'out') return income ? null : rule
  return income ? rule : null
}

/** 규칙이 맡는 쪽. 수입 카테고리 규칙은 입금(in), 그 밖(지출 카테고리, 이동, 무시)은 출금(out) */
export function ruleSide(rule: DirectedRule, groups: Map<string, GroupKey>): 'in' | 'out' {
  return rule.action === 'category' && !!rule.categoryId && groups.get(rule.categoryId) === 'income' ? 'in' : 'out'
}

/**
 * 같은 키워드에 이미 있는 규칙을 새 규칙으로 바꿔도 되는지. 없거나 같은 쪽 규칙이면 바꾼다.
 * 입금과 출금이 같은 키워드 칸을 같이 써서, 자동으로 배운 규칙이 반대쪽 규칙을 말없이 덮지 않게 한다.
 * (예: 쿠팡 식비 규칙이 있을 때 쿠팡 정산 입금을 수입으로 고르면, 덮으면 쿠팡 결제가 매번 미분류가 된다)
 */
export function canReplaceRule(existing: DirectedRule | null | undefined, next: DirectedRule, groups: Map<string, GroupKey>): boolean {
  return !existing || ruleSide(existing, groups) === ruleSide(next, groups)
}
