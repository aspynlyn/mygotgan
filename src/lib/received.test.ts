import { describe, expect, it } from 'vitest'
import { inboxStatusLabel, receivedLabel } from './received'

describe('inboxStatusLabel', () => {
  it('처리 결과를 쉬운 말로 바꾼다', () => {
    expect(inboxStatusLabel({ status: 'recorded', transactionId: 't' })).toEqual({ label: '기록함', alert: false })
    expect(inboxStatusLabel({ status: 'review', transactionId: 't' }).label).toBe('확인 필요로 기록함')
    expect(inboxStatusLabel({ status: 'merged', transactionId: 't' }).label).toBe('이동에 합침')
    expect(inboxStatusLabel({ status: 'canceled', transactionId: 't' }).label).toBe('결제 취소 반영')
    expect(inboxStatusLabel({ status: 'deposit', transactionId: null }).label).toBe('입금, 기록 안 함')
    expect(inboxStatusLabel({ status: 'duplicate', transactionId: null }).label).toBe('같은 알림이라 건너뜀')
    expect(inboxStatusLabel({ status: 'ignored', transactionId: null }).label).toBe('기록 안 함')
  })
  it('못 읽은 알림만 눈에 띄게 한다', () => {
    expect(inboxStatusLabel({ status: 'unparsed', transactionId: null })).toEqual({ label: '못 읽음', alert: true })
    expect(inboxStatusLabel({ status: 'recorded', transactionId: 't' }).alert).toBe(false)
  })
  it('기록과 이어진 결과인데 거래가 지워졌으면 그렇다고 붙인다', () => {
    expect(inboxStatusLabel({ status: 'recorded', transactionId: null }).label).toBe('기록함 · 지금은 지워짐')
    expect(inboxStatusLabel({ status: 'canceled', transactionId: null }).label).toBe('결제 취소 반영 · 지금은 지워짐')
    // 원래 거래가 없는 결과에는 붙이지 않는다
    expect(inboxStatusLabel({ status: 'unparsed', transactionId: null }).label).toBe('못 읽음')
  })
  it('모르는 결과는 원래 값을 그대로 보인다', () => {
    expect(inboxStatusLabel({ status: 'something', transactionId: null }).label).toBe('something')
  })
})

describe('receivedLabel', () => {
  it('한국 시각으로 바꾼다', () => {
    expect(receivedLabel('2026-12-29T05:03:00Z', '2026-12-29')).toBe('오늘 14:03')
    expect(receivedLabel('2026-12-28T15:30:00Z', '2026-12-29')).toBe('오늘 00:30')
    expect(receivedLabel('2026-12-21T12:00:00Z', '2026-12-29')).toBe('12.21 21:00')
  })
})
