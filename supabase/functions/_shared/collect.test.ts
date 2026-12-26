import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Account } from '../../../src/lib/types'
import * as collect from './collect'
import { balanceOverwriteFilter, pickMergeTarget, planDeposit, requestClock, sameSender, withAlertBalance } from './collect'

// collect/index.ts 에서 뺀 순수 계산. 계약:
// - requestClock(nowMs): 한 요청에서 한 번만 부르고, 거래 날짜·잔액 시각·기간 계산에 같이 쓴다(#18).
//   { at: nowMs 의 ISO 시각, today: nowMs 의 한국 날짜 'YYYY-MM-DD' }
// - withAlertBalance(accounts, id, balance, at): 이 알림에서 읽은 잔액을 그 계좌에 넣은 새 배열.
//   잔액 UPDATE 성공 여부와 상관없이 결제 직후 알림 문장은 이 배열로 계산한다. 원래 배열과 계좌는 바꾸지 않는다.
// - balanceOverwriteFilter(at): 잔액 UPDATE 에 붙이는 PostgREST or 조건.
//   저장된 balance_at 이 null 이거나 이 요청 시각보다 오래됐을 때만 덮어쓴다(늦게 끝난 옛 요청이 최신 잔액을 덮지 않게).
// - planDeposit / pickMergeTarget: 입금 처리 순서와 합칠 이동 고르기.
// - sameSender(sender, names): 정리 묶음 3. 띄어쓰기를 지우고 소문자로 바꾼 뒤, sender 가 비어 있지 않고
//   names 중 비어 있지 않은 이름 하나와 한쪽이 다른 쪽을 품으면 true. 이동 짝(출금 ↔ 확인 전 입금)을 지을 때
//   입금의 보낸 곳이 출금의 받는 곳 또는 보낸 계좌 이름과 맞는지 본다.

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
  // 3번 묶음: role(입금 계좌 역할) 인자와 'review' 결과를 더한다.
  // 짝 없고 규칙에도 안 걸린 생활비·월급 계좌 입금은 확인 필요 수입 거래로 만든다('review'). 그 밖(계좌 모름, 커플 등)은 지금처럼 'deposit'.
  it('같은 금액 이동 짝이 있으면 수입 규칙보다 먼저 합친다(이체가 수입으로 두 번 잡히지 않게)', () => {
    expect(planDeposit({ hasPair: true, rule: 'income', role: 'living' })).toBe('merged')
    expect(planDeposit({ hasPair: true, rule: null, role: 'salary' })).toBe('merged')
  })

  it('짝이 없을 때만 규칙을 본다', () => {
    expect(planDeposit({ hasPair: false, rule: 'income', role: 'couple' })).toBe('income')
    expect(planDeposit({ hasPair: false, rule: 'income', role: null })).toBe('income')
  })

  it('규칙이 없으면 생활비·월급 계좌 입금은 확인 필요로 기록한다', () => {
    expect(planDeposit({ hasPair: false, rule: null, role: 'salary' })).toBe('review')
    expect(planDeposit({ hasPair: false, rule: null, role: 'living' })).toBe('review')
  })

  it('그 밖의 계좌나 계좌를 모르는 입금은 수집함에만 남긴다', () => {
    expect(planDeposit({ hasPair: false, rule: null, role: 'couple' })).toBe('deposit')
    expect(planDeposit({ hasPair: false, rule: null, role: 'emergency' })).toBe('deposit')
    expect(planDeposit({ hasPair: false, rule: null, role: null })).toBe('deposit')
  })

  it("정리 묶음 2: 'ignored' 결과는 없다(무시 규칙은 입금에 쓰지 않는다)", () => {
    const rules: ('income' | null)[] = ['income', null]
    const roles = ['living', 'salary', 'couple', 'emergency', null] as const
    for (const rule of rules) for (const role of roles) for (const hasPair of [true, false]) for (const accountGuessed of [true, false]) {
      expect(planDeposit({ hasPair, rule, role, accountGuessed })).not.toBe('ignored')
    }
  })

  it('계좌를 역할로 짐작했으면(구분 글 없는 같은 은행 계좌가 여럿) 확인 필요로 만들지 않는다', () => {
    expect(planDeposit({ hasPair: false, rule: null, role: 'living', accountGuessed: true })).toBe('deposit')
    expect(planDeposit({ hasPair: false, rule: null, role: 'living', accountGuessed: false })).toBe('review')
    // 짝과 규칙은 짐작과 상관없이 먼저 본다
    expect(planDeposit({ hasPair: true, rule: null, role: 'living', accountGuessed: true })).toBe('merged')
    expect(planDeposit({ hasPair: false, rule: 'income', role: 'living', accountGuessed: true })).toBe('income')
  })
})

// 순서: 토스 입금 알림 먼저(확인 전 입금 d, inbox 'review') → 이동 규칙 농협 출금(이동 m 을 만들고 d 를 지움)
// → 30분 안에 토스로 같은 금액의 다른 입금(회사 100,000). 이 입금은 m 의 짝이 아니라 따로 기록돼야 한다.
describe('입금 먼저 → 이동 규칙 출금 → 같은 금액 다른 입금', () => {
  const src = readFileSync(new URL('../collect/index.ts', import.meta.url), 'utf8')
  const m = { id: 'm', createdAt: '2026-12-25T01:05:00.000Z' }

  it('출금이 지운 입금의 inbox 줄을 이동에 합친 것으로 바꾸므로, 다음 입금은 그 이동과 합쳐지지 않고 확인 필요로 기록된다', () => {
    // index.ts 가 d 를 지우기 전에 d 의 inbox 줄을 status 'merged', transaction_id = m 으로 바꾼다 → 합친 이동 목록에 m 이 들어간다
    const mergedIds = new Set(['m'])
    const pair = pickMergeTarget([m], mergedIds)
    expect(pair).toBeNull()
    expect(planDeposit({ hasPair: !!pair, rule: null, role: 'living' })).toBe('review')
  })

  it('index.ts: 확인 전 입금을 지우기 전에 그 inbox 줄을 merged 와 새 이동 id 로 바꾼다', () => {
    const at = src.indexOf("if (twinId) {")
    expect(at).toBeGreaterThan(-1)
    const block = src.slice(at, src.indexOf("let message: string", at))
    const upd = block.indexOf(".from('inbox')")
    const del = block.indexOf(".delete()")
    expect(upd).toBeGreaterThan(-1)
    expect(del).toBeGreaterThan(upd)
    expect(block).toContain("update({ status: 'merged', transaction_id: tx.id })")
    expect(block).toContain(".eq('status', 'review')")
    expect(block).toContain(".eq('transaction_id', twinId)")
    expect(block).toContain(".eq('household_id', hid)")
  })
})

describe('없앤 짝 맞추기 장치', () => {
  it('입금·출금 짝으로 기록 시각을 앞당기는 함수와 저장 결과에 따른 잔액 반영 함수는 내보내지 않는다', () => {
    for (const name of ['findPriorDeposit', 'findPriorIncome', 'alignTransfersToDeposits', 'applyBalanceUpdate', 'balanceUpdateError']) {
      expect(collect).not.toHaveProperty(name)
    }
  })
})

describe('sameSender: 이동 짝은 보낸 곳 이름이 맞을 때만(정리 묶음 3)', () => {
  const names = ['홍길동', '농협 월급통장']
  it('받는 곳(내 이름)이나 보낸 계좌 이름과 겹치면 true', () => {
    expect(sameSender('홍길동', names)).toBe(true)
    expect(sameSender('홍길동', ['토스 홍길동'])).toBe(true)
    expect(sameSender('파킹 통장', ['홍길동', '파킹통장'])).toBe(true)
    expect(sameSender('HONG', ['hong'])).toBe(true)
  })
  it('다른 사람이거나 이름이 비면 false', () => {
    expect(sameSender('김철수', names)).toBe(false)
    expect(sameSender('', ['홍길동'])).toBe(false)
    expect(sameSender('홍길동', ['', ''])).toBe(false)
    expect(sameSender('  ', ['홍길동'])).toBe(false)
  })
})

describe('collect/index.ts 입금 분기 정리(정리 묶음 2, 3)', () => {
  const src = readFileSync(new URL('../collect/index.ts', import.meta.url), 'utf8')
  it("입금 분기에 'ignored' plan 이 없고 규칙은 수입만 넘긴다", () => {
    expect(src).not.toContain("plan === 'ignored'")
    expect(src).toContain("rule: rule ? 'income' : null")
  })
  it('이동 짝 두 곳(출금이 입금을 지울 때, 입금이 이동에 합쳐질 때) 모두 sameSender 로 보낸 곳을 본다', () => {
    expect(src).toContain('sameSender')
    expect(src.split('sameSender(').length - 1).toBeGreaterThanOrEqual(2)
  })
})
