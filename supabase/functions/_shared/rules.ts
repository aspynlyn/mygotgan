// 자동 분류 규칙 고르기. Edge Function(collect)과 앱이 같이 쓴다.

export interface RuleLike {
  keyword: string
  categoryId: string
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
