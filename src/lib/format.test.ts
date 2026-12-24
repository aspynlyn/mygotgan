import { describe, expect, it } from 'vitest'
import { allowanceReason, balanceBasisLabel, balanceReasonLabel, balanceTimeLabel, todayMessage } from './format'

describe('잔액 시각 라벨', () => {
  it('한국 날짜로 오늘이면 "오늘 시:분"', () => {
    expect(balanceTimeLabel('2026-12-22T05:03:00Z', '2026-12-22')).toBe('오늘 14:03')
  })
  it('오늘이 아니면 "월.일 시:분"', () => {
    expect(balanceTimeLabel('2026-12-21T12:00:00Z', '2026-12-22')).toBe('12.21 21:00')
  })
  it('UTC 날짜가 어제여도 한국 날짜가 오늘이면 오늘', () => {
    expect(balanceTimeLabel('2026-12-21T15:30:00Z', '2026-12-22').startsWith('오늘 ')).toBe(true)
  })
})

// 잔액을 안 쓰고 예산으로 계산하면 홈에 이유를 짧게 보여준다.
// 계약: balanceReasonLabel(reason) 은 예산으로 바꾼 이유면 "...예산으로 계산했어요." 한 줄, 잔액 기준('ok')이나 기간 밖('inactive')이면 null.
describe('예산으로 계산한 이유', () => {
  const reasons = ['no-account', 'no-balance', 'old', 'before-period', 'future'] as const

  it('3일 넘게 안 바뀐 잔액', () => {
    expect(balanceReasonLabel('old')).toBe('잔액이 3일 넘게 안 바뀌어서 예산으로 계산했어요.')
  })
  it('생활비 계좌 없음, 잔액 없음, 기간 전 잔액, 오늘보다 뒤 잔액도 각각 한 줄로 알린다', () => {
    const lines = reasons.map((r) => balanceReasonLabel(r))
    for (const s of lines) {
      expect(s).toMatch(/예산으로 계산했어요\.$/)
      expect(s).not.toContain('\u2014')
    }
    expect(new Set(lines).size).toBe(reasons.length)
  })
  it('잔액으로 계산했거나 기간 밖이면 이유를 보이지 않는다', () => {
    for (const r of ['ok', 'inactive'] as const) expect(balanceReasonLabel(r)).toBeNull()
  })
})

// 계약: allowanceReason(a) 는 홈에 보일 이유. 예산 기준이고 이번 기간이며 예산이 0보다 클 때만 balanceReasonLabel, 아니면 null.
// 예산도 0이면 "예산을 세우면..." 안내만 보이고 "예산으로 계산했어요" 이유는 안 보인다.
describe('홈에 보일 이유', () => {
  const base = { mode: 'budget', state: 'active', budget: 310000, reason: 'old' } as const
  it('예산 기준이고 예산이 있으면 이유를 보인다', () => {
    expect(allowanceReason(base)).toBe(balanceReasonLabel('old'))
    expect(allowanceReason({ ...base, reason: 'no-balance' })).toBe(balanceReasonLabel('no-balance'))
  })
  it('예산이 0이면 이유를 보이지 않는다', () => {
    expect(allowanceReason({ ...base, budget: 0 })).toBeNull()
  })
  it('잔액 기준이거나 기간 밖이면 이유를 보이지 않는다', () => {
    expect(allowanceReason({ ...base, mode: 'balance', reason: 'ok' })).toBeNull()
    expect(allowanceReason({ ...base, state: 'after', reason: 'inactive' })).toBeNull()
  })
})

// 계약: balanceBasisLabel(names, iso, today) 는 잔액 기준일 때 "생활비 남은 돈" 아래 보조 줄.
// 숫자가 그 계좌 잔액임을 그대로 말한다. 시각은 balanceTimeLabel 과 같다. 계좌가 여럿이면 이름을 가운뎃점으로 잇는다.
describe('잔액 기준 보조 줄', () => {
  it('계좌 하나', () => {
    expect(balanceBasisLabel(['토스'], '2026-12-22T05:03:00Z', '2026-12-22')).toBe('토스 잔액 기준(오늘 14:03)')
    expect(balanceBasisLabel(['토스'], '2026-12-21T12:00:00Z', '2026-12-22')).toBe('토스 잔액 기준(12.21 21:00)')
  })
  it('계좌 여럿', () => {
    expect(balanceBasisLabel(['토스', '카카오'], '2026-12-22T05:03:00Z', '2026-12-22')).toBe('토스·카카오 잔액 기준(오늘 14:03)')
  })
})

// 계약: todayMessage(a) 는 오늘 쓸 돈 아래 한 줄. 문구는 지금 홈 문구 그대로.
// - todayLeft < 0: "오늘 몫보다 N원 더 썼어요."
// - todayLeft <= 0 이고 left <= 0: "이번 달 생활비를 다 썼어요."
// - 그 밖: "남은 N일, 하루 N원씩 쓰면 돼요." (오늘 쓸 돈이 남았으면 "다 썼어요"를 같이 띄우지 않는다)
describe('오늘 쓸 돈 아래 문구', () => {
  it('넘게 썼으면 넘은 만큼', () => {
    expect(todayMessage({ todayLeft: -2000, left: 50000, daysLeft: 10, perDay: 10000 })).toBe('오늘 몫보다 2,000원 더 썼어요.')
  })
  it('남았으면 남은 날과 하루치', () => {
    expect(todayMessage({ todayLeft: 5500, left: 95500, daysLeft: 10, perDay: 10000 })).toBe('남은 10일, 하루 10,000원씩 쓰면 돼요.')
  })
  it('오늘 쓸 돈이 0이고 남은 돈도 없으면 다 썼어요', () => {
    expect(todayMessage({ todayLeft: 0, left: 0, daysLeft: 10, perDay: 0 })).toBe('이번 달 생활비를 다 썼어요.')
  })
  it('오늘 쓸 돈이 남았으면 남은 돈이 0 아래여도 다 썼어요를 띄우지 않는다', () => {
    expect(todayMessage({ todayLeft: 500, left: -100, daysLeft: 10, perDay: 500 })).not.toContain('다 썼어요')
  })
})
