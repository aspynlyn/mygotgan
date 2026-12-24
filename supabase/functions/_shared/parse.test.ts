import { describe, expect, it } from 'vitest'
import { parseNotification, withYear } from './parse'

const today = '2026-12-22'

describe('parseNotification', () => {
  it('농협 출금: 받는 곳, 잔액, 날짜를 읽는다', () => {
    const text = '입출금 알림\n농협 출금2원\n12/22 19:34 302-****-3787-01 홍길동 잔액719,866원'
    expect(parseNotification(text, today)).toEqual({
      kind: 'bank', bank: '농협', direction: 'out', amount: 2, counterparty: '홍길동', balance: 719866, date: '2026-12-22',
    })
  })

  it('농협 출금: 금액 쉼표와 여러 낱말 받는 곳', () => {
    const text = '입출금 알림\n농협 출금1,234,000원\n12/05 09:01 302-****-3787-01 관리비 자동이체 잔액10원'
    expect(parseNotification(text, today)).toMatchObject({ direction: 'out', amount: 1234000, counterparty: '관리비 자동이체', date: '2026-12-05' })
  })

  it('농협 체크카드 결제도 농협 출금으로 온다', () => {
    const text = '입출금 알림\n농협 출금5,000원\n12/23 12:50 302-****-3787-01 씨유(CU)대구 잔액714,866원'
    expect(parseNotification(text, '2026-12-23')).toMatchObject({ kind: 'bank', direction: 'out', amount: 5000, counterparty: '씨유(CU)대구', balance: 714866 })
  })

  it('농협 입금', () => {
    const text = '입출금 알림\n농협 입금1원\n12/22 19:33 302-****-3787-01 파킹통장 잔액719,868원'
    expect(parseNotification(text, today)).toMatchObject({ kind: 'bank', bank: '농협', direction: 'in', amount: 1, counterparty: '파킹통장' })
  })

  it('토스 입금: 보낸 사람을 읽는다', () => {
    expect(parseNotification('1원 입금\n홍길동 → 내 토스뱅크 통장', today)).toEqual({
      kind: 'bank', bank: '토스뱅크', direction: 'in', amount: 1, counterparty: '홍길동', balance: null, date: today,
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
