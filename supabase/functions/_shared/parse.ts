// 토스·농협 알림 글을 읽는다. Edge Function(collect)과 단위 테스트가 같이 쓴다.
// 실제로 받아 본 형식만 읽고, 모르는 형식은 unparsed 로 남겨 나중에 다시 읽는다.

export type Parsed =
  | { kind: 'spend'; amount: number; date: string; memo: string; payMethod: 'card' | 'transfer' }
  | { kind: 'deposit' }
  | { kind: 'ignored' }
  | { kind: 'unparsed' }

const num = (s: string) => Number(s.replace(/,/g, ''))
const pad = (n: number) => String(n).padStart(2, '0')

/** 연도가 없는 MM/DD 에 연도를 붙인다. 받은 날보다 이틀 넘게 뒤면 작년으로 본다(12/31 결제가 1/1 에 도착하는 경우). */
export function withYear(month: number, day: number, today: string): string {
  const y = Number(today.slice(0, 4))
  const d = `${y}-${pad(month)}-${pad(day)}`
  const limit = new Date(`${today}T00:00:00Z`)
  limit.setUTCDate(limit.getUTCDate() + 2)
  return new Date(`${d}T00:00:00Z`) > limit ? `${y - 1}-${pad(month)}-${pad(day)}` : d
}

/**
 * @param text 알림 제목과 본문(줄바꿈으로 이어진 글)
 * @param today 받은 날, 한국 날짜 'YYYY-MM-DD'
 */
export function parseNotification(text: string, today: string): Parsed {
  const t = text.replace(/\s+/g, ' ').trim()

  // 농협 입출금: "입출금 알림 농협 출금2원 12/22 19:34 302-****-3787-01 받는사람 잔액719,866원"
  const nh = t.match(/농협 ?(입금|출금) ?([\d,]+)원 (\d{1,2})\/(\d{1,2}) \d{1,2}:\d{2} \S+ (.+?) 잔액/)
  if (nh) {
    if (nh[1] === '입금') return { kind: 'deposit' }
    return { kind: 'spend', amount: num(nh[2]), date: withYear(Number(nh[3]), Number(nh[4]), today), memo: nh[5].trim(), payMethod: 'transfer' }
  }

  // 토스 입금: "1원 입금 보낸사람 → 내 토스뱅크 통장"
  if (/[\d,]+원 ?입금/.test(t)) return { kind: 'deposit' }

  // 결제·출금처럼 보이지만 아직 형식을 모르는 알림(카드 결제 등)
  if (/[\d,]+원/.test(t) && /(승인|결제|출금|사용)/.test(t)) return { kind: 'unparsed' }

  return { kind: 'ignored' }
}
