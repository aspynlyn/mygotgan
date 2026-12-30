// 토스·농협 알림 글을 읽는다. Edge Function(collect)과 단위 테스트가 같이 쓴다.
// 실제로 받아 본 형식만 읽고, 모르는 형식은 unparsed 로 남겨 나중에 다시 읽는다.

export type Parsed =
  /** 카드 결제·취소. card 는 알림 끝 괄호 안의 카드 이름(계좌 구분에 쓴다) */
  | { kind: 'card'; bank: string; card: string; amount: number; merchant: string; balance: number | null; date: string; cancel: boolean }
  /** 계좌 입출금. counterparty 는 받는 곳(출금) 또는 보낸 곳(입금). account 는 알림에 찍힌 내 통장 이름(모임통장 알림톡), target 은 토스 입금의 받는 통장(→ 뒤) */
  | { kind: 'bank'; bank: string; direction: 'in' | 'out'; amount: number; counterparty: string; balance: number | null; date: string; account?: string; target?: string }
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

  // 농협 자동이체·자동입금: "입출금 알림 농협12/28 19:31 302-****-0000-01 자동출금80,000원(건강식품) 잔액19,426원"
  // 날짜가 앞에 오고, 받는 곳(보낸 곳)은 금액 뒤 괄호 안에 있다.
  const nhAuto = t.match(/농협 ?(\d{1,2})\/(\d{1,2}) \d{1,2}:\d{2} \S+ (?:자동)?(입금|출금) ?([\d,]+)원 ?\((.+?)\) ?잔액 ?([\d,]+)원/)
  if (nhAuto) {
    return {
      kind: 'bank',
      bank: '농협',
      direction: nhAuto[3] === '입금' ? 'in' : 'out',
      amount: num(nhAuto[4]),
      counterparty: nhAuto[5].trim(),
      balance: num(nhAuto[6]),
      date: withYear(Number(nhAuto[1]), Number(nhAuto[2]), today),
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

  // 실패·거절 알림은 돈이 나가지 않았으니 결제로 읽지 않는다
  if (/결제 ?(실패|거절)|(실패|거절)(했|되)/.test(t) || /국내 결제 (실패|거절)/.test(t)) return { kind: 'unparsed' }

  // 토스뱅크 카카오 알림톡(모임통장을 다른 사람 카드로 쓸 때):
  // "[토스뱅크] 체크카드 국내 결제 홍*동님의 커플통장 카드 2,600원 결제 | GS25옥산센타점 잔액 153,414원"
  const kakao = t.match(/\[토스뱅크\].*?님의 ([^|\d]+?카드) ([\d,]+)원 결제( ?취소)? \| (.+?) 잔액 ?([\d,]+)원/)
  if (kakao) {
    return {
      kind: 'card',
      bank: '토스뱅크',
      card: kakao[1].trim(),
      amount: num(kakao[2]),
      merchant: kakao[4].trim(),
      balance: num(kakao[5]),
      date: today,
      cancel: !!kakao[3] || /결제 ?취소|승인 ?취소/.test(t),
    }
  }

  // 토스뱅크 카드 결제(카드 이름이 앞): "9,000원 결제 토스뱅크 체크카드 | (주)코리아세븐 대구각산타운점 잔액 229,506원"
  // 모임통장 카드도 같은 모양이다: "20,000원 결제 커플통장 카드 | 주식회사 우아한형제들 잔액 2,714원"
  const tossFront = t.match(/([\d,]+)원 결제( ?취소)? ([^|\s\d][^|\d]*?(?:체크카드| 카드)) \| (.+?) 잔액 ?([\d,]+)원/)
  if (tossFront) {
    return {
      kind: 'card',
      bank: '토스뱅크',
      card: tossFront[3].trim(),
      amount: num(tossFront[1]),
      merchant: tossFront[4].trim(),
      balance: num(tossFront[5]),
      date: today,
      cancel: !!tossFront[2] || /결제 ?취소|승인 ?취소/.test(t),
    }
  }

  // 토스뱅크 모임통장 출금 알림톡(다른 모임원이 보낼 때도 온다):
  // "[출금 안내] 커플통장 모임통장에서 86,000원이 출금됐어요. 12/20 01:25 김철수 거래한 모임원 : 홍*동"
  const moimOut = t.match(/\[출금 안내\] (.+?) 모임통장에서 ([\d,]+)원이 출금됐어요\.? (\d{1,2})\/(\d{1,2}) \d{1,2}:\d{2} (.+?)(?: 거래한 모임원 ?:.*)?$/)
  // 받는 사람 줄이 빠져 '거래한 모임원'을 받는 사람으로 읽는 경우는 읽지 않는다
  if (moimOut && !/^거래한 모임원/.test(moimOut[5].trim())) {
    return {
      kind: 'bank',
      bank: '토스뱅크',
      direction: 'out',
      amount: num(moimOut[2]),
      counterparty: moimOut[5].trim(),
      balance: null,
      date: withYear(Number(moimOut[3]), Number(moimOut[4]), today),
      account: moimOut[1].trim(),
    }
  }

  // 토스 입금: "1원 입금 보낸사람 → 내 토스뱅크 통장"
  const tin = t.match(/([\d,]+)원 ?입금 (.+?) → (.+)$/)
  if (tin) {
    return { kind: 'bank', bank: '토스뱅크', direction: 'in', amount: num(tin[1]), counterparty: tin[2].trim(), balance: null, date: today, target: tin[3].trim() }
  }

  // 결제·출금처럼 보이지만 형식을 모르는 알림. 토스페이(출금 계좌 | 가게)는 연결 계좌 알림과 겹쳐서 일부러 여기로 보낸다.
  if (/[\d,]+원/.test(t) && /(승인|결제|출금|사용|입금)/.test(t)) return { kind: 'unparsed' }

  return { kind: 'ignored' }
}
