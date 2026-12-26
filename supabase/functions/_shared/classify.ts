// 결제 직후 바로 분류. 단축어가 메뉴로 고를 카테고리 목록과 고른 뒤 띄울 문장을 만든다.
import { inInbox } from '../../../src/lib/calc.ts'
import type { AccountRole, Category, Tx } from '../../../src/lib/types.ts'
import { matchRule, type RuleLike } from './rules.ts'

/**
 * 단축어 Choose from List 에 줄 { 이름: id } 사전. 생활비 묶음에서 숨기지 않은 카테고리를 sort 순으로.
 * 같은 이름이면 먼저 나온 것을 쓴다(사전 키가 겹치지 않게).
 */
export function classifyChoices(categories: Category[]): Record<string, string> {
  const out: Record<string, string> = {}
  const list = categories.filter((c) => c.groupKey === 'living' && !c.archived).sort((a, b) => a.sort - b.sort)
  for (const c of list) if (!(c.name in out)) out[c.name] = c.id
  return out
}

/**
 * classify 요청의 categoryId 를 고를 수 있는 카테고리로 바꾼다. 못 고르면 null.
 * 단축어 Choose from List 가 사전에서 값(id)을 줄지 키(이름)를 줄지 실기기에서 확인하지 못해서 둘 다 받는다.
 * id 든 이름이든 classifyChoices 사전에서 찾으므로 메뉴에 없던 카테고리(다른 묶음, 숨김)는 고를 수 없다.
 */
export function pickClassifyCategory(categories: Category[], value: string): Category | null {
  const choices = classifyChoices(categories)
  const v = value.trim()
  const id = Object.values(choices).includes(v) ? v : choices[v]
  return id ? (categories.find((c) => c.id === id) ?? null) : null
}

/** 이름 뒤에 붙일 '로/으로'. 한글이 아니면(괄호, 영문으로 끝남) '(으)로' */
export function ro(name: string): string {
  const code = name.trim().charCodeAt(name.trim().length - 1)
  if (!(code >= 0xac00 && code <= 0xd7a3)) return '(으)로'
  const jong = (code - 0xac00) % 28
  return jong === 0 || jong === 8 ? '로' : '으로'
}

/**
 * 분류한 뒤 단축어가 띄울 문장. 같은 가게 기록도 같이 넣었으면 그 건수를, 규칙을 저장했으면 다음부터 자동이라고 알려준다.
 */
export function classifyMessage(name: string, merchant: string, ruleSaved: boolean, others = 0): string {
  const head = `${name}${ro(name)} 넣었어요.${others > 0 ? ` 같은 가게 ${others}건도 같이 넣었어요.` : ''}`
  return ruleSaved && merchant ? `${head} 다음부터 ${merchant}에서 결제하면 자동으로 넣을게요.` : head
}

/**
 * 규칙을 저장한 뒤 같은 카테고리를 넣을 같은 가게 기록. 앱 store.saveRule 과 같은 규칙이다:
 * 확인함에 보이는 지출(inInbox)이고, 가게(없으면 메모)에 가장 길게 맞는 규칙이 이 키워드인 것.
 * 취소된 결제와 커플통장 안에서 쓴 돈은 확인함에 없어서 빠진다.
 */
export function sameShopPending(txs: Tx[], roles: Map<string, AccountRole>, rules: RuleLike[], keyword: string): Tx[] {
  return txs.filter((t) => t.kind === 'expense' && inInbox(t, roles) && matchRule(t.merchant || t.memo, rules)?.keyword === keyword)
}

/** 바꾼 기록이 0건일 때 단축어가 띄울 문장. 왜 분류하지 않았는지 나눠 말한다. */
export function alreadyMessage(t: { categoryId: string | null; canceledAt: string | null; kind: string }): string {
  if (t.canceledAt) return '취소된 결제라 분류하지 않았어요.'
  if (t.kind !== 'expense') return '지출이 아닌 기록이라 분류하지 않았어요.'
  return '이미 분류된 기록이에요.'
}
