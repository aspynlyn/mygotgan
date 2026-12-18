export const won = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`
export const num = (n: number) => Math.round(n).toLocaleString('ko-KR')

/** 12,345 → "1만", 1,410,000 → "141만". 달력 칸처럼 좁은 곳에 쓴다. */
export function shortWon(n: number): string {
  const a = Math.abs(n)
  if (a >= 10000) {
    const man = a / 10000
    return `${man >= 100 ? Math.round(man) : Math.round(man * 10) / 10}만`
  }
  return num(a)
}

export const parseAmount = (s: string) => {
  const n = Number(s.replace(/[^\d]/g, ''))
  return Number.isFinite(n) ? n : 0
}

export const uid = () => crypto.randomUUID()
