import { describe, expect, it } from 'vitest'
import { normalizeMerchant } from './merchant'

// 가게 이름 정리는 서버(collect)가 저장할 때 한 번만 한다. 화면은 저장된 이름을 그대로 쓴다(결정 #13).
describe('normalizeMerchant', () => {
  it('괄호 뒤 지점 이름을 뗀다', () => {
    expect(normalizeMerchant('씨유(CU) 대구달성고점')).toBe('씨유(CU)')
    expect(normalizeMerchant('씨유(CU)대구')).toBe('씨유(CU)')
  })
  it('마지막 낱말이 지점 이름(…점)이면 뗀다', () => {
    expect(normalizeMerchant('스타벅스 강남점')).toBe('스타벅스')
    expect(normalizeMerchant('GS25 대구역점')).toBe('GS25')
    expect(normalizeMerchant('교촌치킨 본점')).toBe('교촌치킨')
  })
  it('서점·상점·매점·대리점으로 끝나는 지점 이름도 뗀다(업종 낱말과 완전히 같을 때만 남긴다)', () => {
    expect(normalizeMerchant('이마트 강서점')).toBe('이마트')
    expect(normalizeMerchant('홈플러스 강서점')).toBe('홈플러스')
    expect(normalizeMerchant('롯데마트 대전서점')).toBe('롯데마트')
    expect(normalizeMerchant('올리브영 인천상점')).toBe('올리브영')
    expect(normalizeMerchant('스타벅스 천매점')).toBe('스타벅스')
    expect(normalizeMerchant('삼성전자 강남대리점')).toBe('삼성전자')
  })
  it('업종 낱말(…점)은 남긴다', () => {
    expect(normalizeMerchant('행복 정육점')).toBe('행복 정육점')
    expect(normalizeMerchant('우리동네 편의점')).toBe('우리동네 편의점')
    expect(normalizeMerchant('신세계 백화점')).toBe('신세계 백화점')
    expect(normalizeMerchant('이마트 할인점')).toBe('이마트 할인점')
    expect(normalizeMerchant('모닝글로리 문구점')).toBe('모닝글로리 문구점')
    expect(normalizeMerchant('동네 상점')).toBe('동네 상점')
    expect(normalizeMerchant('학교 매점')).toBe('학교 매점')
    expect(normalizeMerchant('교보 서점')).toBe('교보 서점')
    expect(normalizeMerchant('대성 철물점')).toBe('대성 철물점')
    expect(normalizeMerchant('밝은 안경점')).toBe('밝은 안경점')
  })
  it('업종 낱말이 붙어서 끝나는 낱말도 남긴다', () => {
    expect(normalizeMerchant('행복 한우정육점')).toBe('행복 한우정육점')
    expect(normalizeMerchant('청춘 24시편의점')).toBe('청춘 24시편의점')
    expect(normalizeMerchant('빵굽는 수제제과점')).toBe('빵굽는 수제제과점')
    expect(normalizeMerchant('행복 한우정육점 수성점')).toBe('행복 한우정육점')
  })
  it('반점·분식점도 업종 낱말로 남긴다', () => {
    expect(normalizeMerchant('홍콩 반점')).toBe('홍콩 반점')
    expect(normalizeMerchant('만리장성 반점')).toBe('만리장성 반점')
    expect(normalizeMerchant('엄마 분식점')).toBe('엄마 분식점')
    expect(normalizeMerchant('홍콩반점 수성점')).toBe('홍콩반점')
  })
  it('괄호 뒤 업종 낱말은 남기고 그 뒤 지점 이름만 뗀다', () => {
    expect(normalizeMerchant('씨유(CU) 편의점')).toBe('씨유(CU) 편의점')
    expect(normalizeMerchant('롯데(LOTTE) 백화점')).toBe('롯데(LOTTE) 백화점')
    expect(normalizeMerchant('씨유(CU)편의점')).toBe('씨유(CU)편의점')
    expect(normalizeMerchant('씨유(CU) 편의점 수성점')).toBe('씨유(CU) 편의점')
    expect(normalizeMerchant('롯데(LOTTE) 대구점')).toBe('롯데(LOTTE)')
  })
  it('업종 낱말 뒤의 지점 이름만 뗀다', () => {
    expect(normalizeMerchant('행복 정육점 수성점')).toBe('행복 정육점')
  })
  it('과일가게 같은 업종 이름은 그대로', () => {
    expect(normalizeMerchant('싱싱 과일가게')).toBe('싱싱 과일가게')
  })
  it('회사 표시를 뗀다', () => {
    expect(normalizeMerchant('(주)우아한형제들')).toBe('우아한형제들')
  })
  it('지점 표시가 없으면 그대로', () => {
    expect(normalizeMerchant('이마트')).toBe('이마트')
    expect(normalizeMerchant('홍길동')).toBe('홍길동')
    expect(normalizeMerchant('관리비 자동이체')).toBe('관리비 자동이체')
  })
  it('다시 넣어도 같은 값', () => {
    for (const s of ['씨유(CU) 대구달성고점', '스타벅스 강남점', '행복 정육점', '행복 정육점 수성점', '청춘 24시편의점']) {
      expect(normalizeMerchant(normalizeMerchant(s))).toBe(normalizeMerchant(s))
    }
  })
})
