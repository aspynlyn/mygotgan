// 알림이 어느 내 계좌 것인지 찾는다. Edge Function(collect)과 단위 테스트가 같이 쓴다.

export interface AccountLike {
  id: string
  role: string
  bank: string
  matchText: string
  archived: boolean
}

const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase()

/**
 * 1) 은행이 같은 계좌 중 알림 구분 글이 알림에 들어 있는 계좌(가장 긴 글이 이긴다)
 * 2) 은행이 같고 구분 글이 빈 계좌(그 은행의 기본 계좌)
 * 3) 은행이 같은 계좌가 하나뿐이면 그 계좌
 * 4) 그래도 없으면 역할로 찾는다(카드 결제 → 생활비, 농협 → 월급)
 */
export function resolveAccount<A extends AccountLike>(accounts: A[], bank: string, text: string, fallbackRole: string): A | null {
  const live = accounts.filter((a) => !a.archived)
  const t = norm(text)
  const sameBank = live.filter((a) => a.bank && (norm(bank).includes(norm(a.bank)) || norm(a.bank).includes(norm(bank))))
  const byText = sameBank
    .filter((a) => a.matchText && t.includes(norm(a.matchText)))
    .sort((x, y) => norm(y.matchText).length - norm(x.matchText).length)
  if (byText.length) return byText[0]
  const plain = sameBank.filter((a) => !a.matchText)
  if (plain.length === 1) return plain[0]
  if (plain.length > 1) return plain.find((a) => a.role === fallbackRole) ?? plain[0]
  if (sameBank.length === 1) return sameBank[0]
  return live.find((a) => a.role === fallbackRole) ?? null
}
