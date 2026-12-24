import { describe, expect, it } from 'vitest'
import { normalizeMerchant } from './merchant'

describe('normalizeMerchant', () => {
  it('괄호 뒤 지점 이름을 뗀다', () => {
    expect(normalizeMerchant('씨유(CU) 대구달성고점')).toBe('씨유(CU)')
    expect(normalizeMerchant('씨유(CU)대구')).toBe('씨유(CU)')
  })
  it('마지막 낱말이 "…점"이면 뗀다', () => {
    expect(normalizeMerchant('스타벅스 강남점')).toBe('스타벅스')
    expect(normalizeMerchant('GS25 대구역점')).toBe('GS25')
  })
  it('회사 표시를 뗀다', () => {
    expect(normalizeMerchant('(주)우아한형제들')).toBe('우아한형제들')
  })
  it('지점 표시가 없으면 그대로', () => {
    expect(normalizeMerchant('이마트')).toBe('이마트')
    expect(normalizeMerchant('홍길동')).toBe('홍길동')
    expect(normalizeMerchant('관리비 자동이체')).toBe('관리비 자동이체')
  })
})
