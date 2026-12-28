import { describe, expect, it } from 'vitest'
import { alertFallbackRole, pickAccount, pickDepositAccount, pickMoimAccount, resolveAccount } from './accounts'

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

describe('pickAccount: 역할로 짐작했는지', () => {
  // 기본 계좌 만들기 그대로: 토스 생활비통장과 커플통장이 둘 다 구분 글이 없다
  const preset = [a('nh', 'salary', '농협'), a('toss', 'living', '토스뱅크'), a('couple', 'couple', '토스뱅크'), a('park', 'emergency', '')]
  const tossIn = '30,000원 입금 홍길동 → 우리 모임통장'

  it('구분 글 없는 같은 은행 계좌가 여럿이면 생활비로 고르되 짐작이라고 알려 준다', () => {
    expect(pickAccount(preset, '토스뱅크', tossIn, 'living')).toMatchObject({ account: { id: 'toss' }, guessed: true })
  })
  it('커플통장에 구분 글을 넣으면 그 계좌로 확실히 찾는다', () => {
    const set = preset.map((x) => (x.id === 'couple' ? { ...x, matchText: '모임통장' } : x))
    expect(pickAccount(set, '토스뱅크', tossIn, 'living')).toMatchObject({ account: { id: 'couple' }, guessed: false })
  })
  it('구분 글 없는 같은 은행 계좌가 하나면 짐작이 아니다', () => {
    expect(pickAccount(accounts, '토스뱅크', '1원 입금 홍길동 → 내 토스뱅크 통장', 'living')).toMatchObject({ account: { id: 'toss' }, guessed: false })
    expect(pickAccount(preset, '농협', '농협 입금5,000원', 'salary')).toMatchObject({ account: { id: 'nh' }, guessed: false })
  })
  it('은행이 맞는 계좌가 없어 역할로 고르면 짐작이다', () => {
    expect(pickAccount([a('t', 'living', '')], '토스뱅크', 'x', 'living')).toMatchObject({ account: { id: 't' }, guessed: true })
  })
})

describe('alertFallbackRole', () => {
  it('농협 계좌 알림만 월급, 카드 결제와 다른 은행은 생활비', () => {
    expect(alertFallbackRole('농협', false)).toBe('salary')
    expect(alertFallbackRole('NH농협', false)).toBe('salary')
    expect(alertFallbackRole('농협', true)).toBe('living')
    expect(alertFallbackRole('토스뱅크', false)).toBe('living')
    expect(alertFallbackRole('토스뱅크', true)).toBe('living')
  })
})

describe('pickAccount: 카드 이름에 계좌 이름이 찍힐 때(byName)', () => {
  // 기본 계좌 그대로(구분 글 없음)라도 모임통장 카드 이름에 계좌 이름이 들어 있으면 그 계좌. text 는 파서가 읽은 카드 이름
  const n = (id: string, role: string, bank: string, name: string, matchText = '') => ({ id, role, bank, name, matchText, archived: false })
  const preset = [n('nh', 'salary', '농협', '농협 월급통장'), n('toss', 'living', '토스뱅크', '토스 생활비통장'), n('couple', 'couple', '토스뱅크', '커플통장'), n('park', 'emergency', '', '파킹통장')]
  it('커플통장 카드는 커플통장', () => {
    expect(pickAccount(preset, '토스뱅크', '커플통장 카드', 'living', true)).toEqual({ account: preset[2], guessed: false })
  })
  it('체크카드는 그대로 생활비(짐작)', () => {
    expect(pickAccount(preset, '토스뱅크', '토스뱅크 체크카드', 'living', true)).toEqual({ account: preset[1], guessed: true })
  })
  it('생활비 구분 글이 체크카드여도 커플통장 카드는 커플통장', () => {
    const list = [n('toss', 'living', '토스뱅크', '토스 생활비통장', '체크카드'), n('couple', 'couple', '토스뱅크', '커플통장')]
    expect(pickAccount(list, '토스뱅크', '커플통장 카드', 'living', true).account?.id).toBe('couple')
  })
  it('입출금 알림(byName 꺼짐)은 이름으로 고르지 않는다', () => {
    const nh = [n('nh', 'salary', '농협', '농협 월급통장'), n('park', 'emergency', '농협', '파킹통장')]
    expect(pickAccount(nh, '농협', '농협 출금5,000원 12/28 12:00 302-****-3787-01 파킹통장 잔액12,000원', 'salary').account?.id).toBe('nh')
  })
  it('모임통장 출금 알림톡(통장 이름 커플통장, 짐작 역할 couple)은 커플통장', () => {
    expect(pickAccount(preset, '토스뱅크', '커플통장', 'couple', true)).toEqual({ account: preset[2], guessed: false })
  })
})

describe('pickMoimAccount: 모임통장 알림톡의 통장 이름', () => {
  const n = (id: string, role: string, name: string, matchText = '') => ({ id, role, bank: '토스뱅크', name, matchText, archived: false })
  it('계좌 이름이 같으면 그 계좌', () => {
    expect(pickMoimAccount([n('toss', 'living', '토스 생활비통장'), n('c', 'couple', '커플통장')], '커플통장')?.id).toBe('c')
  })
  it('커플통장 구분 글이 커플통장 카드여도 커플통장', () => {
    expect(pickMoimAccount([n('toss', 'living', '토스 생활비통장'), n('c', 'couple', '둘이 통장', '커플통장 카드')], '커플통장')?.id).toBe('c')
  })
  it('이름이 안 맞으면 커플 역할 계좌', () => {
    expect(pickMoimAccount([n('toss', 'living', '토스 생활비통장'), n('c', 'couple', '우리 돈')], '여행모임')?.id).toBe('c')
  })
  it('맞는 계좌도 커플 계좌도 없으면 null(생활비로 잡지 않는다)', () => {
    expect(pickMoimAccount([n('toss', 'living', '토스 생활비통장')], '여행모임')).toBeNull()
  })
})

describe('pickDepositAccount: 토스 입금의 받는 통장', () => {
  const n = (id: string, role: string, bank: string, name: string, matchText = '') => ({ id, role, bank, name, matchText, archived: false })
  const preset = [n('nh', 'salary', '농협', '농협 월급통장'), n('toss', 'living', '토스뱅크', '토스 생활비통장'), n('couple', 'couple', '토스뱅크', '커플통장'), n('park', 'emergency', '', '파킹통장')]
  it('내 토스뱅크 통장은 생활비', () => expect(pickDepositAccount(preset, '내 토스뱅크 통장')?.id).toBe('toss'))
  it('받는 통장 글이 계좌 이름과 겹치면 그 계좌', () => expect(pickDepositAccount(preset, '커플통장')?.id).toBe('couple'))
  it('구분 글과 겹쳐도 그 계좌', () => expect(pickDepositAccount([n('toss', 'living', '토스뱅크', '토스 생활비통장'), n('c', 'couple', '토스뱅크', '우리', '여행모임')], '여행모임 모임통장')?.id).toBe('c'))
  it('모르는 통장 글이면 null(짐작은 pickAccount 가 한다)', () => expect(pickDepositAccount(preset, '처음 보는 통장')).toBeNull())
  it('토스뱅크 생활비 계좌가 없으면 null', () => expect(pickDepositAccount([n('nh', 'salary', '농협', '농협 월급통장')], '내 토스뱅크 통장')).toBeNull())
  it('정확히 같은 구분 글이 일부만 겹치는 이름을 이긴다', () => {
    const list = [n('toss', 'living', '토스뱅크', '생활비'), n('c', 'couple', '토스뱅크', '둘이', '우리생활비')]
    expect(pickDepositAccount(list, '우리생활비')?.id).toBe('c')
  })
  it('다른 계좌 이름이 짧게 겹쳐도 내 토스뱅크 통장은 생활비', () => {
    const list = [n('toss', 'living', '토스뱅크', '생활비통장'), n('c', 'couple', '토스뱅크', '토스')]
    expect(pickDepositAccount(list, '내 토스뱅크 통장')?.id).toBe('toss')
  })
})
