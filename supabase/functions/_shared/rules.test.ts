import { describe, expect, it } from 'vitest'
import { matchRule } from './rules'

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
