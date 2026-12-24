// 토스·농협 알림 글을 읽는다. Edge Function(collect)과 단위 테스트가 같이 쓴다.
// 실제로 받아 본 형식만 읽고, 모르는 형식은 unparsed 로 남겨 나중에 다시 읽는다.

export type Parsed =
  /** 카드 결제·취소. card 는 알림 끝 괄호 안의 카드 이름(계좌 구분에 쓴다) */
  | { kind: 'card'; bank: string; card: string; amount: number; merchant: string; balance: number | null; date: string; cancel: boolean }
  /** 계좌 입출금. counterparty 는 받는 곳(출금) 또는 보낸 곳(입금) */
  | { kind: 'bank'; bank: string; direction: 'in' | 'out'; amount: number; counterparty: string; balance: number | null; date: string }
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

  // 농협 입출금: "입출금 알림 농협 출금2원 12/22 19:34 302-****-0000-01 받는곳 잔액719,866원"
  // 농협 체크카드 결제도 이 출금 알림으로 온다.
  const nh = t.match(/농협 ?(입금|출금) ?([\d,]+)원 (\d{1,2})\/(\d{1,2}) \d{1,2}:\d{2} \S+ (.+?) 잔액 ?([\d,]+)원/)
  if (nh) {
    return {
      kind: 'bank',
      bank: '농협',
      direction: nh[1] === '입금' ? 'in' : 'out',
      amount: num(nh[2]),
      counterparty: nh[5].trim(),
      balance: num(nh[6]),
      date: withYear(Number(nh[3]), Number(nh[4]), today),
    }
  }

  // 토스뱅크 카드 결제: "100원 캐시백 9,000원 결제 | 씨유(CU) 대구달성고점 잔액 248,406원(토스뱅크 체크카드)"
  // 첫 줄(제목)은 캐시백 등으로 바뀔 수 있어서 본문만 본다.
  // 취소는 "9,000원 결제 취소 | 가게 …"처럼 "결제" 뒤에 "취소"가 붙는다(토스 알림의 다른 결제 취소와 같은 모양).
  const toss = t.match(/([\d,]+)원 결제( ?취소)? \| (.+?) 잔액 ([\d,]+)원 ?\(([^)]*카드)\)/)
  if (toss) {
    return {
      kind: 'card',
      bank: '토스뱅크',
      card: toss[5].trim(),
      amount: num(toss[1]),
      merchant: toss[3].trim(),
      balance: num(toss[4]),
      date: today,
      cancel: !!toss[2] || /결제 ?취소|승인 ?취소/.test(t),
    }
  }

  // 토스 입금: "1원 입금 보낸사람 → 내 토스뱅크 통장"
  const tin = t.match(/([\d,]+)원 ?입금 (.+?) → (.+)$/)
  if (tin) {
    return { kind: 'bank', bank: '토스뱅크', direction: 'in', amount: num(tin[1]), counterparty: tin[2].trim(), balance: null, date: today }
  }

  // 결제·출금처럼 보이지만 형식을 모르는 알림. 토스페이(출금 계좌 | 가게)는 연결 계좌 알림과 겹쳐서 일부러 여기로 보낸다.
  if (/[\d,]+원/.test(t) && /(승인|결제|출금|사용|입금)/.test(t)) return { kind: 'unparsed' }

  return { kind: 'ignored' }
}
