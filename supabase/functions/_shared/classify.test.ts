import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Category } from '../../../src/lib/types'
import { classifyChoices, classifyMessage, pickClassifyCategory } from './classify'

// 3번 묶음 결제 직후 바로 분류(_shared/classify.ts). 계약:
// - classifyChoices(categories): 단축어 Choose from List 에 줄 { [이름]: id } 사전.
//   living 묶음, 숨기지 않은 것, sort 순. 같은 이름이면 먼저 나온 것.
// - classifyMessage(name, merchant, ruleSaved):
//   규칙 저장 → `${name}${로/으로} 넣었어요. 다음부터 ${merchant}에서 결제하면 자동으로 넣을게요.`
//   그 밖 → `${name}${로/으로} 넣었어요.`
//   조사: 마지막 글자가 한글이고 받침 없음 또는 ㄹ → '로', 한글이고 다른 받침 → '으로', 한글이 아니면 '(으)로'.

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
})
