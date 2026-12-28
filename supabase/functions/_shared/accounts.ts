// 알림이 어느 내 계좌 것인지 찾는다. Edge Function(collect)과 단위 테스트가 같이 쓴다.

export interface AccountLike {
  id: string
  role: string
  bank: string
  matchText: string
  name?: string
  archived: boolean
}

const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase()

/** 은행 이름이 같은가(한쪽이 다른 쪽을 품으면 같다고 본다. 예: '농협' 과 'NH농협') */
export function sameBankName(x: string, y: string): boolean {
  return !!x && !!y && (norm(x).includes(norm(y)) || norm(y).includes(norm(x)))
}

/** 은행이 맞는 계좌가 없을 때 알림이 고르는 역할: 카드 결제는 생활비, 농협 계좌 알림은 월급, 나머지는 생활비 */
export function alertFallbackRole(bank: string, isCard: boolean): string {
  return !isCard && sameBankName(bank, '농협') ? 'salary' : 'living'
}

/**
 * 1) 은행이 같은 계좌 중 알림 구분 글이 알림에 들어 있는 계좌(가장 긴 글이 이긴다)
 * 2) (카드 결제만, byName) 은행이 같고 구분 글이 빈 계좌 중 계좌 이름이 카드 이름에 들어 있는 계좌
 * 3) 은행이 같고 구분 글이 빈 계좌(그 은행의 기본 계좌)
 * 4) 은행이 같은 계좌가 하나뿐이면 그 계좌
 * 5) 그래도 없으면 역할로 찾는다(카드 결제 → 생활비, 농협 → 월급)
 */
export function resolveAccount<A extends AccountLike>(accounts: A[], bank: string, text: string, fallbackRole: string): A | null {
  return pickAccount(accounts, bank, text, fallbackRole).account
}

/**
 * resolveAccount 와 같은 순서로 고르고, 구분 글 없는 같은 은행 계좌가 여럿이라 역할로 짐작했는지(guessed)도 알려 준다.
 * 은행이 맞는 계좌가 없어 역할로 고른 것도 짐작이다.
 * 예: 기본 계좌 그대로면 토스 생활비통장과 커플통장이 둘 다 구분 글이 없어서 토스 입금은 늘 생활비로 짐작한다.
 */
export function pickAccount<A extends AccountLike>(accounts: A[], bank: string, text: string, fallbackRole: string, byName = false): { account: A | null; guessed: boolean } {
  const live = accounts.filter((a) => !a.archived)
  const t = norm(text)
  const sameBank = live.filter((a) => sameBankName(a.bank, bank))
  const byText = sameBank
    .filter((a) => a.matchText && t.includes(norm(a.matchText)))
    .sort((x, y) => norm(y.matchText).length - norm(x.matchText).length)
  if (byText.length) return { account: byText[0], guessed: false }
  // 카드 결제(text 가 카드 이름)일 때만: 구분 글이 빈 계좌 중 계좌 이름이 카드 이름에 들어 있으면 그 계좌
  // (모임통장 카드 이름 '커플통장 카드'). 입출금 알림은 상대 이름이 섞여 있어 이름으로 고르지 않는다.
  const named = !byName ? [] : sameBank
    .filter((a) => !a.matchText && a.name && t.includes(norm(a.name)))
    .sort((x, y) => norm(y.name ?? '').length - norm(x.name ?? '').length)
  if (named.length) return { account: named[0], guessed: false }
  const plain = sameBank.filter((a) => !a.matchText)
  if (plain.length === 1) return { account: plain[0], guessed: false }
  if (plain.length > 1) return { account: plain.find((a) => a.role === fallbackRole) ?? plain[0], guessed: true }
  if (sameBank.length === 1) return { account: sameBank[0], guessed: false }
  const byRole = live.find((a) => a.role === fallbackRole) ?? null
  return { account: byRole, guessed: !!byRole }
}

/**
 * 알림에 찍힌 통장 글과 가장 잘 맞는 계좌. 계좌 이름·알림 구분 글 중
 * 1) 글과 똑같은 것 2) 글 안에 들어 있는 것(긴 것 먼저) 3) 글을 품는 것(짧은 것 먼저) 순으로 고른다.
 * 먼저 나온 계좌가 아니라 가장 잘 맞는 계좌를 고른다(부분 일치가 정확한 일치를 이기지 않게).
 */
function bestOverlap<A extends AccountLike>(list: A[], text: string): A | null {
  const t = norm(text)
  if (!t) return null
  let best: { a: A; score: number } | null = null
  for (const a of list) {
    for (const raw of [a.name, a.matchText]) {
      const x = raw ? norm(raw) : ''
      if (!x) continue
      const score = x === t ? 3000 : t.includes(x) ? 2000 + x.length : x.includes(t) ? 1000 - x.length : -1
      if (score >= 0 && (!best || score > best.score)) best = { a, score }
    }
  }
  return best?.a ?? null
}

/**
 * 모임통장 알림톡에 찍힌 통장 이름(예: '커플통장')으로 계좌를 고른다.
 * 계좌 이름이나 알림 구분 글이 통장 이름과 가장 잘 맞는 계좌, 없으면 커플 역할 계좌.
 */
export function pickMoimAccount<A extends AccountLike>(accounts: A[], moimName: string): A | null {
  const live = accounts.filter((a) => !a.archived)
  return bestOverlap(live, moimName) ?? live.find((a) => a.role === 'couple') ?? null
}

/**
 * 토스 입금 알림의 받는 통장(→ 뒤 글)으로 계좌를 고른다. 못 고르면 null(그때는 pickAccount 로 짐작한다).
 * 1) 받는 통장이 '내 토스뱅크 통장'(모임통장이 아닌 내 개인 통장)이면 토스뱅크 생활비 계좌
 * 2) 토스뱅크 계좌 중 계좌 이름이나 알림 구분 글이 받는 통장 글과 가장 잘 맞는 계좌
 */
export function pickDepositAccount<A extends AccountLike>(accounts: A[], target: string): A | null {
  const toss = accounts.filter((a) => !a.archived && !!a.bank && norm(a.bank).includes('토스'))
  if (norm(target) === norm('내 토스뱅크 통장')) return toss.find((a) => a.role === 'living') ?? null
  return bestOverlap(toss, target)
}
