import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { AccountRole, Category, Tx } from '../../../src/lib/types'
import { alreadyMessage, classifyChoices, classifyMessage, pickClassifyCategory, sameShopPending } from './classify'

// 3번 묶음 결제 직후 바로 분류(_shared/classify.ts). 계약:
// - classifyChoices(categories): 단축어 Choose from List 에 줄 { [이름]: id } 사전.
//   living 묶음, 숨기지 않은 것, sort 순. 같은 이름이면 먼저 나온 것.
// - classifyMessage(name, merchant, ruleSaved):
//   규칙 저장 → `${name}${로/으로} 넣었어요. 다음부터 ${merchant}에서 결제하면 자동으로 넣을게요.`
//   그 밖 → `${name}${로/으로} 넣었어요.`
//   조사: 마지막 글자가 한글이고 받침 없음 또는 ㄹ → '로', 한글이고 다른 받침 → '으로', 한글이 아니면 '(으)로'.
// 정리 묶음 4:
// - classifyMessage(name, merchant, ruleSaved, others = 0): others > 0 이면 머리 뒤에 ' 같은 가게 N건도 같이 넣었어요.'
// - sameShopPending(txs, roles, rules, keyword): kind 'expense' && inInbox(t, roles) && matchRule(t.merchant || t.memo, rules)?.keyword === keyword.
//   규칙을 저장했을 때만 같은 가게의 확인함 지출에 같은 카테고리를 넣는다(앱 store.saveRule 과 같은 규칙).
// - alreadyMessage({ categoryId, canceledAt, kind }): 바꾼 기록이 0건일 때 이유별 문구.

const cat = (id: string, groupKey: Category['groupKey'], name: string, sort: number, archived = false): Category => ({
  id, householdId: 'h', groupKey, name, sort, archived,
})

describe('pickClassifyCategory: 단축어가 id 를 주든 이름을 주든 같은 카테고리', () => {
  const cats = [
    cat('food', 'living', '식비', 0),
    cat('dup', 'living', '식비', 5),
    cat('cafe', 'living', '카페·간식', 1),
    cat('etc', 'fixed', '기타', 0),
    cat('gone', 'living', '술', 3, true),
    cat('salary', 'income', '월급', 0),
  ]
  it('id 를 주면 그 카테고리', () => {
    expect(pickClassifyCategory(cats, 'cafe')?.id).toBe('cafe')
  })
  it('메뉴에서 고른 이름(Chosen Item 이 키일 때)을 주면 메뉴의 그 id', () => {
    expect(pickClassifyCategory(cats, '카페·간식')?.id).toBe('cafe')
    expect(pickClassifyCategory(cats, '식비')?.id).toBe('food')
  })
  it('메뉴에 없던 것(다른 묶음, 숨김, 이름이 겹쳐 빠진 것, 모르는 값)은 null', () => {
    expect(pickClassifyCategory(cats, 'etc')).toBeNull()
    expect(pickClassifyCategory(cats, '기타')).toBeNull()
    expect(pickClassifyCategory(cats, 'gone')).toBeNull()
    expect(pickClassifyCategory(cats, '술')).toBeNull()
    expect(pickClassifyCategory(cats, 'salary')).toBeNull()
    expect(pickClassifyCategory(cats, 'dup')).toBeNull()
    expect(pickClassifyCategory(cats, '')).toBeNull()
    expect(pickClassifyCategory(cats, 'constructor')).toBeNull()
  })
})

describe('classifyChoices: 고를 수 있는 생활비 카테고리', () => {
  it('생활비 묶음의 숨기지 않은 카테고리를 sort 순 이름 → id 로', () => {
    const cats = [
      cat('cafe', 'living', '카페·간식', 1),
      cat('food', 'living', '식비', 0),
      cat('etc', 'fixed', '기타', 0),
      cat('life', 'living', '생활', 2),
      cat('gone', 'living', '술', 3, true),
      cat('salary', 'income', '월급', 0),
    ]
    const c = classifyChoices(cats)
    expect(Object.keys(c)).toEqual(['식비', '카페·간식', '생활'])
    expect(c).toEqual({ 식비: 'food', '카페·간식': 'cafe', 생활: 'life' })
  })
  it('같은 이름이 둘이면 먼저 나온 것을 쓴다', () => {
    const c = classifyChoices([cat('b', 'living', '식비', 1), cat('a', 'living', '식비', 0)])
    expect(c).toEqual({ 식비: 'a' })
  })
  it('고를 것이 없으면 빈 사전', () => {
    expect(classifyChoices([cat('etc', 'fixed', '기타', 0)])).toEqual({})
  })
})

describe('classifyMessage: 분류 응답 문장', () => {
  it('규칙을 저장했으면 다음부터 자동이라고 알려준다', () => {
    expect(classifyMessage('식비', '씨유(CU)', true)).toBe('식비로 넣었어요. 다음부터 씨유(CU)에서 결제하면 자동으로 넣을게요.')
  })
  it('규칙을 저장하지 못했으면 넣은 곳만 말한다', () => {
    expect(classifyMessage('카페·간식', '', false)).toBe('카페·간식으로 넣었어요.')
    expect(classifyMessage('식비', '씨유(CU)', false)).toBe('식비로 넣었어요.')
  })
  it('받침에 따라 로/으로, 한글이 아니면 (으)로', () => {
    expect(classifyMessage('생활', '', false)).toBe('생활로 넣었어요.')
    expect(classifyMessage('주거', '', false)).toBe('주거로 넣었어요.')
    expect(classifyMessage('배달음식', '', false)).toBe('배달음식으로 넣었어요.')
    expect(classifyMessage('IT', '', false)).toBe('IT(으)로 넣었어요.')
    expect(classifyMessage('편의점(CU)', '', false)).toBe('편의점(CU)(으)로 넣었어요.')
  })
})

describe('classifyMessage: 같은 가게 기록도 같이 넣었을 때', () => {
  it('규칙을 저장하고 같은 가게 2건을 같이 넣으면 그 건수를 말한다', () => {
    expect(classifyMessage('식비', '씨유(CU)', true, 2)).toBe('식비로 넣었어요. 같은 가게 2건도 같이 넣었어요. 다음부터 씨유(CU)에서 결제하면 자동으로 넣을게요.')
  })
  it('규칙을 저장하지 않았어도 건수가 있으면 말한다', () => {
    expect(classifyMessage('식비', '씨유(CU)', false, 1)).toBe('식비로 넣었어요. 같은 가게 1건도 같이 넣었어요.')
  })
  it('0건이면 지금 문구 그대로', () => {
    expect(classifyMessage('식비', '씨유(CU)', true, 0)).toBe('식비로 넣었어요. 다음부터 씨유(CU)에서 결제하면 자동으로 넣을게요.')
    expect(classifyMessage('식비', '씨유(CU)', false, 0)).toBe('식비로 넣었어요.')
  })
})

describe('sameShopPending: 같은 가게의 확인함 지출', () => {
  const roles = new Map<string, AccountRole>([['card', 'living'], ['nh', 'salary'], ['moim', 'couple']])
  const rules = [{ keyword: '씨유(CU)' }, { keyword: '씨유(CU) 편의점' }]
  const t = (id: string, more: Partial<Tx> = {}): Tx => ({
    id, householdId: 'h', date: '2026-12-20', kind: 'expense', accountId: 'card', toAccountId: null, categoryId: null, amount: 5000,
    merchant: '씨유(CU)', canceledAt: null, offsetOf: null, review: false, memberId: 'm', payMethod: 'card', payMemberId: null, memo: '',
    source: 'notification', raw: null, excluded: false, createdAt: '2026-12-20T01:00:00.000Z', ...more,
  })
  const txs = [
    t('plain'),
    t('longer', { merchant: '씨유(CU) 편의점' }),
    t('couple', { accountId: 'moim' }),
    t('canceled', { canceledAt: '2026-12-20T02:00:00Z' }),
    t('done', { categoryId: 'food' }),
    t('nhOut', { accountId: 'nh', payMethod: 'transfer', review: true }),
    t('memoOnly', { merchant: '', memo: '씨유(CU)' }),
    t('other', { merchant: '이마트' }),
    t('income', { kind: 'income', review: true }),
  ]
  it('미분류 지출과 확인 필요 계좌 출금, 메모로 맞는 기록을 고른다', () => {
    expect(sameShopPending(txs, roles, rules, '씨유(CU)').map((x) => x.id).sort()).toEqual(['memoOnly', 'nhOut', 'plain'])
  })
  it('더 긴 규칙이 이기는 기록은 그 규칙 키워드로만 고른다', () => {
    expect(sameShopPending(txs, roles, rules, '씨유(CU) 편의점').map((x) => x.id)).toEqual(['longer'])
  })
  it('맞는 기록이 없으면 빈 목록', () => {
    expect(sameShopPending(txs, roles, rules, '스타벅스')).toEqual([])
  })
})

describe('alreadyMessage: 바꾼 기록이 0건일 때 이유', () => {
  it('취소된 결제', () => {
    expect(alreadyMessage({ canceledAt: '2026-12-20T02:00:00Z', categoryId: null, kind: 'expense' })).toBe('취소된 결제라 분류하지 않았어요.')
  })
  it('지출이 아닌 기록', () => {
    expect(alreadyMessage({ canceledAt: null, categoryId: null, kind: 'transfer' })).toBe('지출이 아닌 기록이라 분류하지 않았어요.')
  })
  it('이미 분류된 기록', () => {
    expect(alreadyMessage({ canceledAt: null, categoryId: 'food', kind: 'expense' })).toBe('이미 분류된 기록이에요.')
  })
})

// collect/index.ts 정적 확인(DB 없이 소스 글로 본다). 실제 동작은 deno check 와 배포 후 확인한다.
describe('collect/index.ts 바로 분류 분기', () => {
  const src = readFileSync(new URL('../collect/index.ts', import.meta.url), 'utf8')

  it('classify 와 방향별 규칙 함수를 쓴다', () => {
    expect(src).toContain("from '../_shared/classify.ts'")
    expect(src).toContain('ruleForDirection')
  })
  it('classify 요청은 수집함 기록(중복 검사, inbox insert)보다 먼저 처리한다', () => {
    const first = src.indexOf('.classify')
    expect(first).toBeGreaterThan(-1)
    expect(first).toBeLessThan(src.indexOf("await inbox('duplicate')"))
  })
  it('분류 UPDATE 는 키의 가계부와 카테고리 없는 기록으로 좁힌다', () => {
    expect(src).toContain(".is('category_id', null)")
    expect(src).toMatch(/\.update\(\{[^}]*category_id[^}]*\}\)[\s\S]{0,400}\.eq\('household_id', hid\)/)
  })
  it('규칙은 upsert 로 덮지 않고, 같은 키워드의 반대쪽 규칙이 있는지 canReplaceRule 로 본 뒤 저장한다', () => {
    expect(src).not.toContain('.upsert(')
    expect(src).toContain('canReplaceRule(')
  })
  it('같은 가게 기록은 sameShopPending 으로 고르고, 가계부와 카테고리 없는 기록으로 좁혀 바꾼다', () => {
    expect(src).toContain('sameShopPending(')
    expect(src).toMatch(/\.update\(\{[^}]*category_id[^}]*\}\)\s*\.in\('id',[\s\S]{0,300}\.eq\('household_id', hid\)[\s\S]{0,200}\.is\('category_id', null\)/)
  })
  it('0건 응답은 alreadyMessage 로 이유를 나눈다', () => {
    expect(src).toContain('alreadyMessage(')
    expect(src).not.toContain("message: '이미 분류된 기록이에요.'")
  })
})
