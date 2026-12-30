import { describe, expect, it } from 'vitest'
import { parseNotification, withYear } from './parse'

const today = '2026-12-22'

describe('parseNotification', () => {
  it('농협 출금: 받는 곳, 잔액, 날짜를 읽는다', () => {
    const text = '입출금 알림\n농협 출금2원\n12/22 19:34 302-****-0000-01 홍길동 잔액719,866원'
    expect(parseNotification(text, today)).toEqual({
      kind: 'bank', bank: '농협', direction: 'out', amount: 2, counterparty: '홍길동', balance: 719866, date: '2026-12-22',
    })
  })

  it('농협 출금: 금액 쉼표와 여러 낱말 받는 곳', () => {
    const text = '입출금 알림\n농협 출금1,234,000원\n12/05 09:01 302-****-0000-01 관리비 자동이체 잔액10원'
    expect(parseNotification(text, today)).toMatchObject({ direction: 'out', amount: 1234000, counterparty: '관리비 자동이체', date: '2026-12-05' })
  })

  it('농협 체크카드 결제도 농협 출금으로 온다', () => {
    const text = '입출금 알림\n농협 출금5,000원\n12/23 12:50 302-****-0000-01 씨유(CU)대구 잔액714,866원'
    expect(parseNotification(text, '2026-12-23')).toMatchObject({ kind: 'bank', direction: 'out', amount: 5000, counterparty: '씨유(CU)대구', balance: 714866 })
  })

  it('농협 입금', () => {
    const text = '입출금 알림\n농협 입금1원\n12/22 19:33 302-****-0000-01 파킹통장 잔액719,868원'
    expect(parseNotification(text, today)).toMatchObject({ kind: 'bank', bank: '농협', direction: 'in', amount: 1, counterparty: '파킹통장' })
  })

  it('농협 자동출금: 날짜가 앞, 받는 곳은 괄호 안', () => {
    const text = '입출금 알림\n농협12/28 19:31 302-****-0000-01 자동출금80,000원(건강식품) 잔액19,426원'
    expect(parseNotification(text, '2026-12-30')).toEqual({
      kind: 'bank', bank: '농협', direction: 'out', amount: 80000, counterparty: '건강식품', balance: 19426, date: '2026-12-28',
    })
  })

  it('농협 자동입금(체크카드 할인)', () => {
    const text = '입출금 알림\n농협12/29 10:10 302-****-0000-01 자동입금1,000원(NH체크할인) 잔액20,426원'
    expect(parseNotification(text, '2026-12-30')).toMatchObject({ kind: 'bank', direction: 'in', amount: 1000, counterparty: 'NH체크할인', balance: 20426, date: '2026-12-29' })
  })

  it('토스 입금: 보낸 사람을 읽는다', () => {
    expect(parseNotification('1원 입금\n홍길동 → 내 토스뱅크 통장', today)).toEqual({
      kind: 'bank', bank: '토스뱅크', direction: 'in', amount: 1, counterparty: '홍길동', balance: null, date: today, target: '내 토스뱅크 통장',
    })
  })

  it('토스뱅크 카드 결제(제목이 캐시백이어도)', () => {
    const text = '100원 캐시백\n9,000원 결제 | 씨유(CU) 대구달성고점 잔액 248,406원(토스뱅크 체크카드)'
    expect(parseNotification(text, today)).toEqual({
      kind: 'card', bank: '토스뱅크', card: '토스뱅크 체크카드', amount: 9000, merchant: '씨유(CU) 대구달성고점', balance: 248406, date: today, cancel: false,
    })
  })

  it('토스뱅크 카드 결제 취소(본문에 "결제 취소")', () => {
    const text = '9,000원 결제 취소\n9,000원 결제 취소 | 씨유(CU) 대구달성고점 잔액 257,406원(토스뱅크 체크카드)'
    expect(parseNotification(text, today)).toMatchObject({ kind: 'card', amount: 9000, merchant: '씨유(CU) 대구달성고점', cancel: true })
  })

  it('토스뱅크 카드 결제 취소(제목에만 "취소")', () => {
    const text = '결제 취소\n9,000원 결제 | 씨유(CU) 대구달성고점 잔액 257,406원(토스뱅크 체크카드)'
    expect(parseNotification(text, today)).toMatchObject({ kind: 'card', cancel: true })
  })

  it('토스뱅크 카드 결제(카드 이름이 앞)', () => {
    const text = '9,000원 결제\n토스뱅크 체크카드 | (주)코리아세븐 대구각산타운점 잔액 229,506원'
    expect(parseNotification(text, today)).toEqual({
      kind: 'card', bank: '토스뱅크', card: '토스뱅크 체크카드', amount: 9000, merchant: '(주)코리아세븐 대구각산타운점', balance: 229506, date: today, cancel: false,
    })
  })

  it('모임통장 카드 결제(카드 이름이 앞)', () => {
    const text = '20,000원 결제\n커플통장 카드 | 주식회사 우아한형제들 잔액 2,714원'
    expect(parseNotification(text, today)).toMatchObject({ kind: 'card', card: '커플통장 카드', amount: 20000, merchant: '주식회사 우아한형제들', balance: 2714, cancel: false })
  })

  it('카드 이름이 앞인 결제 취소', () => {
    const text = '9,000원 결제 취소\n토스뱅크 체크카드 | 씨유(CU) 대구달성고점 잔액 238,506원'
    expect(parseNotification(text, today)).toMatchObject({ kind: 'card', card: '토스뱅크 체크카드', amount: 9000, cancel: true })
  })

  it('카카오 알림톡: 다른 사람이 모임통장 카드로 결제', () => {
    const text = '[토스뱅크] 체크카드 국내 결제\n홍*동님의 커플통장 카드\n2,600원 결제 | GS25옥산센타점\n잔액 153,414원'
    expect(parseNotification(text, today)).toEqual({
      kind: 'card', bank: '토스뱅크', card: '커플통장 카드', amount: 2600, merchant: 'GS25옥산센타점', balance: 153414, date: today, cancel: false,
    })
  })

  it('카카오 알림톡: 가게 이름에 괄호', () => {
    const text = '[토스뱅크] 체크카드 국내 결제\n홍*동님의 커플통장 카드\n14,000원 결제 | 씨유(CU)경산중방대로점\n잔액 76,214원'
    expect(parseNotification(text, today)).toMatchObject({ kind: 'card', card: '커플통장 카드', amount: 14000, merchant: '씨유(CU)경산중방대로점', balance: 76214 })
  })

  it('카드 이름 모양이 아니면(다른 카드사 이름) 읽지 않는다', () => {
    expect(parseNotification('토스페이 9,000원 결제 KB국민카드 | CU 잔액 100원', today)).toEqual({ kind: 'unparsed' })
  })

  it('결제 실패·거절은 읽지 않는다', () => {
    expect(parseNotification('9,000원 결제 실패\n토스뱅크 체크카드 | CU 잔액 100원', today)).toEqual({ kind: 'unparsed' })
    expect(parseNotification('[토스뱅크] 체크카드 국내 결제 거절\n홍*동님의 커플통장 카드\n2,600원 결제 | GS25\n잔액 100원', today)).toEqual({ kind: 'unparsed' })
  })

  it('알림톡 가게 이름에 | 가 있어도 카드 이름은 그대로', () => {
    const text = '[토스뱅크] 체크카드 국내 결제\n홍*동님의 커플통장 카드\n2,600원 결제 | 기프트카드 | 온라인\n잔액 153,414원'
    expect(parseNotification(text, today)).toMatchObject({ kind: 'card', card: '커플통장 카드', merchant: '기프트카드 | 온라인' })
  })

  it('모임통장 출금 알림톡: 받는 사람, 통장 이름, 날짜를 읽는다', () => {
    const text = '토스뱅크\n[출금 안내]\n커플통장 모임통장에서 86,000원이 출금됐어요.\n12/20 01:25\n김철수\n거래한 모임원 : 홍*동'
    expect(parseNotification(text, today)).toEqual({
      kind: 'bank', bank: '토스뱅크', direction: 'out', amount: 86000, counterparty: '김철수', balance: null, date: '2026-12-20', account: '커플통장',
    })
  })

  it('모임통장 출금 알림톡: 모임원 줄이 없어도 읽는다', () => {
    const text = '[출금 안내]\n커플통장 모임통장에서 10,000원이 출금됐어요.\n12/20 01:51\n이영희'
    expect(parseNotification(text, today)).toMatchObject({ kind: 'bank', direction: 'out', amount: 10000, counterparty: '이영희', account: '커플통장' })
  })

  it('모임통장 출금 알림톡: 받는 사람 줄이 없으면 읽지 않는다', () => {
    const text = '[출금 안내]\n커플통장 모임통장에서 10,000원이 출금됐어요.\n12/20 01:51\n거래한 모임원 : 홍*동'
    expect(parseNotification(text, today)).toEqual({ kind: 'unparsed' })
  })

  it('토스페이(출금 계좌 | 가게)는 연결 계좌 알림과 겹쳐서 읽지 않는다', () => {
    expect(parseNotification('50,000원 결제\nKB국민은행 | 토스페이먼츠', today)).toEqual({ kind: 'unparsed' })
  })

  it('광고는 무시한다', () => {
    expect(parseNotification('오늘만 혜택\n지금 확인해 보세요', today)).toEqual({ kind: 'ignored' })
  })
})

describe('withYear', () => {
  it('같은 해', () => expect(withYear(12, 22, '2026-12-22')).toBe('2026-12-22'))
  it('연말 결제가 새해에 도착하면 작년', () => expect(withYear(12, 31, '2027-01-01')).toBe('2026-12-31'))
})
