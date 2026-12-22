import { describe, expect, it } from 'vitest'
import { parseNotification, withYear } from './parse'

const today = '2026-12-22'

describe('parseNotification', () => {
  it('농협 출금은 지출로 읽는다', () => {
    const text = '입출금 알림\n농협 출금2원\n12/22 19:34 302-****-0000-01 홍길동 잔액719,866원'
    expect(parseNotification(text, today)).toEqual({ kind: 'spend', amount: 2, date: '2026-12-22', memo: '홍길동', payMethod: 'transfer' })
  })

  it('농협 출금 금액의 쉼표와 여러 단어 이름을 읽는다', () => {
    const text = '입출금 알림\n농협 출금1,234,000원\n12/05 09:01 302-****-0000-01 관리비 자동이체 잔액10원'
    expect(parseNotification(text, today)).toEqual({ kind: 'spend', amount: 1234000, date: '2026-12-05', memo: '관리비 자동이체', payMethod: 'transfer' })
  })

  it('농협 입금은 입금으로 둔다', () => {
    const text = '입출금 알림\n농협 입금1원\n12/22 19:33 302-****-0000-01 파킹통장 잔액719,868원'
    expect(parseNotification(text, today)).toEqual({ kind: 'deposit' })
  })

  it('토스 입금은 입금으로 둔다', () => {
    expect(parseNotification('1원 입금\n홍길동 → 내 토스뱅크 통장', today)).toEqual({ kind: 'deposit' })
  })

  it('형식을 모르는 결제 알림은 unparsed', () => {
    expect(parseNotification('12,000원 결제\n어떤가게', today)).toEqual({ kind: 'unparsed' })
  })

  it('광고는 무시한다', () => {
    expect(parseNotification('오늘만 혜택\n지금 확인해 보세요', today)).toEqual({ kind: 'ignored' })
  })
})

describe('withYear', () => {
  it('같은 해', () => expect(withYear(12, 22, '2026-12-22')).toBe('2026-12-22'))
  it('연말 결제가 새해에 도착하면 작년', () => expect(withYear(12, 31, '2027-01-01')).toBe('2026-12-31'))
})
