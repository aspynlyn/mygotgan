// 가게 이름을 대표 이름으로 정리한다. 지점마다 이름이 달라도 가게별 순위와 분류 규칙이 한 가게로 묶이게 한다.
// "씨유(CU) 대구달성고점", "씨유(CU)대구" → "씨유(CU)" / "스타벅스 강남점" → "스타벅스"

export function normalizeMerchant(raw: string): string {
  let s = raw.replace(/\s+/g, ' ').trim()
  // 앞에 붙는 회사 표시
  s = s.replace(/^(\(주\)|㈜|주식회사)\s*/, '')
  // 괄호로 영문 이름을 붙인 가게: 닫는 괄호 뒤(지점 이름)를 뗀다
  const close = s.lastIndexOf(')')
  if (close > 0 && s.indexOf('(') < close && close < s.length - 1) s = s.slice(0, close + 1)
  // 띄어 쓴 마지막 낱말이 "…점"이면 지점으로 보고 뗀다
  const words = s.split(' ')
  if (words.length > 1 && /점$/.test(words[words.length - 1])) s = words.slice(0, -1).join(' ')
  return s.trim() || raw.trim()
}
