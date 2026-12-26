import { describe, expect, it } from 'vitest'
import type { GroupKey } from '../../../src/lib/types'
import { planDeposit } from './collect'
import { normalizeMerchant } from './merchant'
import { canReplaceRule, matchRule, ruleForDirection, ruleSide } from './rules'

const rules = [
  { keyword: '스타벅스', categoryId: 'cafe' },
  { keyword: '홍길동', categoryId: 'saving' },
  { keyword: '쿠팡', categoryId: 'goods' },
  { keyword: '쿠팡이츠', categoryId: 'delivery' },
]

describe('matchRule', () => {
  it('메모에 키워드가 들어 있으면 고른다', () => {
    expect(matchRule('스타벅스 강남점', rules)?.categoryId).toBe('cafe')
  })
  it('띄어쓰기와 대소문자는 무시한다', () => {
    expect(matchRule('스타 벅스', rules)?.categoryId).toBe('cafe')
    expect(matchRule('NETFLIX', [{ keyword: 'netflix', categoryId: 'sub' }])?.categoryId).toBe('sub')
  })
  it('여러 개가 맞으면 더 긴 키워드를 고른다', () => {
    expect(matchRule('쿠팡이츠 주문', rules)?.categoryId).toBe('delivery')
    expect(matchRule('쿠팡 로켓배송', rules)?.categoryId).toBe('goods')
  })
  it('맞는 규칙이 없거나 메모가 비면 null', () => {
    expect(matchRule('이마트', rules)).toBeNull()
    expect(matchRule('', rules)).toBeNull()
  })
})

// 3번 묶음. 계약: ruleForDirection(rule, dir, groupOfCategory)
// - rule: { keyword, action, categoryId, toAccountId } 또는 null. groupOfCategory: 카테고리 id → 묶음(Map, calc.groupOf 와 같은 모양).
// - dir 'out'(출금·카드): category 규칙인데 그 카테고리가 income 묶음이면 null. 나머지(지출 카테고리, transfer, ignore)는 그 규칙 그대로.
// - dir 'in'(입금): income 묶음 category 규칙만 그대로, 나머지(지출 카테고리, transfer, ignore)는 null.
//   정리 묶음 2: 무시 규칙은 나간 돈 쪽에서만 만들어져서(확인함 '기록 안 함', 설정) 입금에는 쓰지 않는다.
// 입금과 출금이 같은 키워드 칸을 같이 쓰기 때문에, 수입 규칙이 지출에 붙거나 지출 규칙이 입금에 붙지 않게 한다.
describe('ruleForDirection: 규칙이 어느 방향에 쓰이나', () => {
  const groups = new Map<string, GroupKey>([['salary', 'income'], ['food', 'living']])
  const salary = { keyword: '회사', action: 'category' as const, categoryId: 'salary', toAccountId: null }
  const food = { keyword: '씨유(CU)', action: 'category' as const, categoryId: 'food', toAccountId: null }
  const move = { keyword: '홍길동', action: 'transfer' as const, categoryId: null, toAccountId: 'toss' }
  const ignore = { keyword: '내이름', action: 'ignore' as const, categoryId: null, toAccountId: null }

  it('수입 규칙은 출금에 안 쓰고 입금에만 쓴다', () => {
    expect(ruleForDirection(salary, 'out', groups)).toBeNull()
    expect(ruleForDirection(salary, 'in', groups)).toBe(salary)
  })
  it('지출 카테고리 규칙은 출금에만 쓴다', () => {
    expect(ruleForDirection(food, 'out', groups)).toBe(food)
    expect(ruleForDirection(food, 'in', groups)).toBeNull()
  })
  it('이동 규칙은 출금에만 쓴다', () => {
    expect(ruleForDirection(move, 'out', groups)).toBe(move)
    expect(ruleForDirection(move, 'in', groups)).toBeNull()
  })
  it('무시 규칙은 나간 돈에만 쓴다(정리 묶음 2)', () => {
    expect(ruleForDirection(ignore, 'out', groups)).toBe(ignore)
    expect(ruleForDirection(ignore, 'in', groups)).toBeNull()
  })
  it('나간 돈에 만든 무시 규칙(받는 사람 이름)은 그 사람이 보낸 입금을 버리지 않고 확인 필요로 둔다', () => {
    const rules = [{ keyword: '홍길동', action: 'ignore' as const, categoryId: null, toAccountId: null }]
    const out = ruleForDirection(matchRule(normalizeMerchant('홍길동'), rules), 'out', groups)
    expect(out?.action).toBe('ignore')
    const hit = ruleForDirection(matchRule(normalizeMerchant('홍길동'), rules), 'in', groups)
    expect(hit).toBeNull()
    expect(planDeposit({ hasPair: false, rule: hit ? 'income' : null, role: 'living' })).toBe('review')
  })
  it('규칙이 없으면 null', () => {
    expect(ruleForDirection(null, 'out', groups)).toBeNull()
    expect(ruleForDirection(null, 'in', groups)).toBeNull()
  })
})

// D10 월급: 확인함에서 월급으로 고르면 규칙 { keyword: 저장된 가게 이름(normalizeMerchant 결과), category: 월급 } 이 생긴다.
// 다음 같은 보낸 곳 입금은 normalizeMerchant(보낸 곳) 으로 맞춰 수입 규칙이 걸리고, 짝이 없으면 바로 수입으로 기록된다.
describe('월급을 한 번 고르면 다음부터 자동 수입', () => {
  it('저장된 이름으로 만든 규칙이 다음 입금(회사 표시가 붙은 이름)에도 걸린다', () => {
    const groups = new Map<string, GroupKey>([['salary', 'income']])
    const keyword = normalizeMerchant('(주)회사')
    const rules = [{ keyword, action: 'category' as const, categoryId: 'salary', toAccountId: null }]
    const cp = '(주)회사'
    const hit = ruleForDirection(matchRule(normalizeMerchant(cp), rules) ?? matchRule(cp, rules), 'in', groups)
    expect(hit?.categoryId).toBe('salary')
    expect(planDeposit({ hasPair: false, rule: hit ? 'income' : null, role: 'salary' })).toBe('income')
  })
})

// 자동으로 배운 규칙이 같은 키워드의 반대쪽 규칙을 덮지 않는다. 수입 규칙은 입금 쪽, 그 밖(지출 카테고리, 이동, 무시)은 출금 쪽.
describe('canReplaceRule: 반대쪽 규칙은 덮지 않는다', () => {
  const groups = new Map<string, GroupKey>([['etcin', 'income'], ['food', 'living'], ['cafe', 'living']])
  const food = { keyword: '쿠팡', action: 'category' as const, categoryId: 'food' }
  const cafe = { keyword: '쿠팡', action: 'category' as const, categoryId: 'cafe' }
  const income = { keyword: '쿠팡', action: 'category' as const, categoryId: 'etcin' }
  const move = { keyword: '쿠팡', action: 'transfer' as const, categoryId: null }
  const ignore = { keyword: '쿠팡', action: 'ignore' as const, categoryId: null }

  it('규칙이 맡는 쪽', () => {
    expect(ruleSide(income, groups)).toBe('in')
    expect([food, move, ignore].map((r) => ruleSide(r, groups))).toEqual(['out', 'out', 'out'])
  })
  it('없거나 같은 쪽이면 바꾼다', () => {
    expect(canReplaceRule(null, income, groups)).toBe(true)
    expect(canReplaceRule(undefined, food, groups)).toBe(true)
    expect(canReplaceRule(food, cafe, groups)).toBe(true)
    expect(canReplaceRule(move, food, groups)).toBe(true)
    expect(canReplaceRule(income, { ...income }, groups)).toBe(true)
  })
  it('지출 규칙을 수입 규칙으로, 수입 규칙을 지출·이동·무시 규칙으로 바꾸지 않는다', () => {
    expect(canReplaceRule(food, income, groups)).toBe(false)
    expect(canReplaceRule(move, income, groups)).toBe(false)
    expect(canReplaceRule(income, food, groups)).toBe(false)
    expect(canReplaceRule(income, move, groups)).toBe(false)
    expect(canReplaceRule(income, ignore, groups)).toBe(false)
  })
})
