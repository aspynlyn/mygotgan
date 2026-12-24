// 가게 이름을 대표 이름으로 정리한다. collect 가 저장할 때 한 번만 하고, 앱 화면은 저장된 이름을 그대로 쓴다.
// 지점마다 이름이 달라도 가게별 순위와 분류 규칙이 한 가게로 묶이게 한다.
// "씨유(CU) 대구달성고점", "씨유(CU)대구" → "씨유(CU)" / "스타벅스 강남점" → "스타벅스" / "행복 정육점" → 그대로

/**
 * "…점"으로 끝나도 지점 이름이 아니라 가게 종류인 낱말.
 * 이 낱말로 끝나는 마지막 낱말(한우정육점, 24시편의점)도 가게 종류로 보고 떼지 않는다. 지점 이름과 헷갈릴 일이 거의 없는 낱말만 둔다.
 */
const SHOP_SUFFIXES = [
  '정육점', '편의점', '백화점', '할인점', '문구점', '철물점', '안경점', '음식점', '제과점', '전문점', '잡화점',
  '반점', '분식점',
]
/** 지점 이름 끝과 겹치는 낱말(강서점, 대전서점, 인천상점). 마지막 낱말 전체가 이 낱말과 같을 때만 남긴다. */
const SHOP_EXACT = new Set(['서점', '상점', '매점', '대리점'])

function isShopWord(word: string): boolean {
  return SHOP_EXACT.has(word) || SHOP_SUFFIXES.some((w) => word.endsWith(w))
}

export function normalizeMerchant(raw: string): string {
  let s = raw.replace(/\s+/g, ' ').trim()
  // 앞에 붙는 회사 표시
  s = s.replace(/^(\(주\)|㈜|주식회사)\s*/, '')
  // 괄호로 영문 이름을 붙인 가게: 닫는 괄호 뒤(지점 이름)를 뗀다.
  // 괄호 뒤에 업종 낱말(편의점, 백화점)이 있으면 남기고, 그 뒤 지점 이름은 아래 낱말 규칙이 뗀다.
  const close = s.lastIndexOf(')')
  if (close > 0 && s.indexOf('(') < close && close < s.length - 1) {
    const rest = s.slice(close + 1).trim().split(' ')
    if (!rest.some(isShopWord)) s = s.slice(0, close + 1)
  }
  // 띄어 쓴 마지막 낱말이 "…점"이고 가게 종류 낱말로 끝나지 않으면 지점 이름(강남점, 대구역점, 본점)으로 보고 뗀다.
  // 가게 종류 낱말이 붙어 있는 낱말(한우정육점, 24시편의점)도 남긴다. 서점·상점·매점·대리점은 낱말 전체가 같을 때만 남긴다.
  const words = s.split(' ')
  const last = words[words.length - 1]
  if (words.length > 1 && /점$/.test(last) && !isShopWord(last)) s = words.slice(0, -1).join(' ')
  return s.trim() || raw.trim()
}
