import { describe, expect, it } from 'vitest'
import type { Account } from '../../../src/lib/types'
import * as collect from './collect'
import { balanceOverwriteFilter, pickMergeTarget, planDeposit, requestClock, withAlertBalance } from './collect'

// collect/index.ts 에서 뺀 순수 계산. 계약:
// - requestClock(nowMs): 한 요청에서 한 번만 부르고, 거래 날짜·잔액 시각·기간 계산에 같이 쓴다(#18).
//   { at: nowMs 의 ISO 시각, today: nowMs 의 한국 날짜 'YYYY-MM-DD' }
// - withAlertBalance(accounts, id, balance, at): 이 알림에서 읽은 잔액을 그 계좌에 넣은 새 배열.
//   잔액 UPDATE 성공 여부와 상관없이 결제 직후 알림 문장은 이 배열로 계산한다. 원래 배열과 계좌는 바꾸지 않는다.
// - balanceOverwriteFilter(at): 잔액 UPDATE 에 붙이는 PostgREST or 조건.
//   저장된 balance_at 이 null 이거나 이 요청 시각보다 오래됐을 때만 덮어쓴다(늦게 끝난 옛 요청이 최신 잔액을 덮지 않게).
// - planDeposit / pickMergeTarget: 입금 처리 순서와 합칠 이동 고르기.

const acc = (id: string, balance: number | null, balanceAt: string | null): Account => ({
  id, householdId: 'h', memberId: 'm', name: id, role: 'living', bank: '', matchText: '', balance, balanceAt, sort: 0, archived: false, createdAt: '',
})

describe('requestClock', () => {
  it('같은 순간에서 시각과 한국 날짜를 함께 정한다', () => {
    expect(requestClock(Date.parse('2026-12-24T14:59:59.500Z'))).toEqual({ at: '2026-12-24T14:59:59.500Z', today: '2026-12-24' })
    expect(requestClock(Date.parse('2026-12-24T15:00:00.000Z'))).toEqual({ at: '2026-12-24T15:00:00.000Z', today: '2026-12-25' })
  })
})

describe('withAlertBalance: 이 알림의 잔액', () => {
  const before = [acc('nh', 500000, '2026-12-20T00:00:00Z'), acc('toss', 100000, '2026-12-21T00:00:00Z')]

  it('그 계좌의 잔액과 시각만 바꾼다', () => {
    const after = withAlertBalance(before, 'toss', 80000, '2026-12-22T03:00:00.000Z')
    expect(after.find((a) => a.id === 'toss')).toMatchObject({ balance: 80000, balanceAt: '2026-12-22T03:00:00.000Z' })
    expect(after.find((a) => a.id === 'nh')).toEqual(before[0])
    // 원래 값은 그대로
    expect(before[1]).toMatchObject({ balance: 100000, balanceAt: '2026-12-21T00:00:00Z' })
  })

  it('저장된 잔액이 더 새것이어도 알림 문장은 이 알림의 잔액으로 계산한다', () => {
    const newer = [acc('toss', 97000, '2026-12-24T03:00:01.000Z')]
    expect(withAlertBalance(newer, 'toss', 99000, '2026-12-24T03:00:00.000Z')[0]).toMatchObject({ balance: 99000, balanceAt: '2026-12-24T03:00:00.000Z' })
  })
})

describe('balanceOverwriteFilter: 조건부 잔액 UPDATE', () => {
  it('저장된 잔액 시각이 없거나 이 요청보다 오래됐을 때만 덮어쓴다(같은 시각은 덮지 않는다)', () => {
    expect(balanceOverwriteFilter('2026-12-24T03:00:00.000Z')).toBe('balance_at.is.null,balance_at.lt."2026-12-24T03:00:00.000Z"')
  })
})

describe('pickMergeTarget', () => {
  const t1 = { id: 't1', createdAt: '2026-12-25T01:00:00.000Z' }
  const t2 = { id: 't2', createdAt: '2026-12-25T01:10:00.000Z' }

  it('아직 합쳐지지 않은 이동 중 가장 이른 것을 고른다', () => {
    expect(pickMergeTarget([t2, t1], new Set())).toEqual(t1)
  })

  it('이미 다른 입금 알림이 합쳐진 이동은 고르지 않는다(같은 금액 이동이 30분 안에 두 번)', () => {
    expect(pickMergeTarget([t1, t2], new Set(['t1']))).toEqual(t2)
  })

  it('후보가 모두 합쳐졌으면 null', () => {
    expect(pickMergeTarget([t1], new Set(['t1']))).toBeNull()
    expect(pickMergeTarget([], new Set())).toBeNull()
  })
})

describe('planDeposit: 입금 처리 순서', () => {
  it('같은 금액 이동 짝이 있으면 수입 규칙보다 먼저 합친다(이체가 수입으로 두 번 잡히지 않게)', () => {
    expect(planDeposit({ hasPair: true, rule: 'income' })).toBe('merged')
    expect(planDeposit({ hasPair: true, rule: 'ignore' })).toBe('merged')
    expect(planDeposit({ hasPair: true, rule: null })).toBe('merged')
  })

  it('짝이 없을 때만 규칙을 본다', () => {
    expect(planDeposit({ hasPair: false, rule: 'income' })).toBe('income')
    expect(planDeposit({ hasPair: false, rule: 'ignore' })).toBe('ignored')
    expect(planDeposit({ hasPair: false, rule: null })).toBe('deposit')
  })
})

describe('없앤 짝 맞추기 장치', () => {
  it('입금·출금 짝으로 기록 시각을 앞당기는 함수와 저장 결과에 따른 잔액 반영 함수는 내보내지 않는다', () => {
    for (const name of ['findPriorDeposit', 'findPriorIncome', 'alignTransfersToDeposits', 'applyBalanceUpdate', 'balanceUpdateError']) {
      expect(collect).not.toHaveProperty(name)
    }
  })
})
