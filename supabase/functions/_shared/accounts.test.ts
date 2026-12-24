import { describe, expect, it } from 'vitest'
import { resolveAccount } from './accounts'

const a = (id: string, role: string, bank: string, matchText = '') => ({ id, role, bank, matchText, archived: false })
const accounts = [a('nh', 'salary', '농협'), a('toss', 'living', '토스뱅크'), a('moim', 'couple', '토스뱅크', '모임통장'), a('park', 'emergency', '')]

describe('resolveAccount', () => {
  it('구분 글이 알림에 있으면 그 계좌(모임통장 카드)', () => {
    expect(resolveAccount(accounts, '토스뱅크', '9,000원 결제 | 가게 잔액 1원(토스뱅크 모임통장 카드)', 'living')?.id).toBe('moim')
  })
  it('구분 글이 없으면 그 은행의 기본 계좌(체크카드는 생활비)', () => {
    expect(resolveAccount(accounts, '토스뱅크', '9,000원 결제 | 가게 잔액 1원(토스뱅크 체크카드)', 'living')?.id).toBe('toss')
  })
  it('농협 알림은 농협 계좌', () => {
    expect(resolveAccount(accounts, '농협', '농협 출금5,000원', 'salary')?.id).toBe('nh')
  })
  it('은행이 맞는 계좌가 없으면 역할로', () => {
    expect(resolveAccount([a('t', 'living', '')], '토스뱅크', 'x', 'living')?.id).toBe('t')
  })
  it('계좌가 하나도 없으면 null', () => {
    expect(resolveAccount([], '농협', 'x', 'salary')).toBeNull()
  })
  it('숨긴 계좌는 고르지 않는다', () => {
    expect(resolveAccount([{ ...a('nh', 'salary', '농협'), archived: true }], '농협', 'x', 'salary')).toBeNull()
  })
})
