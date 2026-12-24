// 날짜는 전부 'YYYY-MM-DD' 문자열(한국 날짜)로 다룬다. 계산만 UTC Date 로 한다.

const pad = (n: number) => String(n).padStart(2, '0')
export const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`

/** 오늘 한국 날짜. 기기 시간대와 상관없이 서버(collect)와 같은 기준이다. */
export function today(now = new Date()): string {
  return kstDate(now.toISOString())
}

const toUTC = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}
const fromUTC = (t: number) => {
  const d = new Date(t)
  return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}
const DAY = 86400000

export const addDays = (s: string, n: number) => fromUTC(toUTC(s) + n * DAY)
export const diffDays = (a: string, b: string) => Math.round((toUTC(b) - toUTC(a)) / DAY)
export const weekday = (s: string) => new Date(toUTC(s)).getUTCDay()

/** 시각(ISO)을 한국 날짜 'YYYY-MM-DD'로 바꾼다. 서버도 한국 날짜로 기록한다. */
export const kstDate = (iso: string) => new Date(Date.parse(iso) + 9 * 3600000).toISOString().slice(0, 10)

/** 날짜 범위(양 끝 포함) */
export interface Range {
  start: string
  end: string
}

export interface Period {
  /** 'YYYY-MM' */
  key: string
  start: string
  /** 마지막 날(포함) */
  end: string
  days: number
}

const clampDay = (d: number) => Math.min(28, Math.max(1, Math.round(d) || 1))

/** y년 m월(1~12, 넘치면 연도로 넘어감)을 정규화 */
function norm(y: number, m: number): [number, number] {
  const i = y * 12 + (m - 1)
  return [Math.floor(i / 12), (i % 12) + 1]
}

/**
 * 기간 키 규칙: 시작일이 15일 이하이면 시작하는 달, 16일 이상이면 다음 달.
 * 예) 시작일 25일: 12/25~1/24 는 "1월" 예산. 시작일 10일: 1/10~2/9 는 "1월" 예산.
 */
function startOf(key: string, startDay: number): string {
  const sd = clampDay(startDay)
  const [ky, km] = key.split('-').map(Number)
  const [y, m] = sd <= 15 ? [ky, km] : norm(ky, km - 1)
  return ymd(y, m, sd)
}

export function periodByKey(key: string, startDay: number): Period {
  const start = startOf(key, startDay)
  const end = addDays(startOf(shiftKey(key, 1), startDay), -1)
  return { key, start, end, days: diffDays(start, end) + 1 }
}

export function shiftKey(key: string, n: number): string {
  const [y, m] = key.split('-').map(Number)
  const [ny, nm] = norm(y, m + n)
  return `${ny}-${pad(nm)}`
}

export function periodOf(date: string, startDay: number): Period {
  const sd = clampDay(startDay)
  const [y, m, d] = date.split('-').map(Number)
  // 이 날짜가 속한 기간이 시작하는 달
  const [sy, sm] = d >= sd ? [y, m] : norm(y, m - 1)
  const [ky, km] = sd <= 15 ? [sy, sm] : norm(sy, sm + 1)
  return periodByKey(`${ky}-${pad(km)}`, sd)
}

export function periodLabel(p: Period): string {
  const [, km] = p.key.split('-').map(Number)
  return `${km}월`
}
export function periodRangeLabel(p: Period): string {
  const f = (s: string) => {
    const [, m, d] = s.split('-').map(Number)
    return `${m}.${d}`
  }
  return `${f(p.start)} ~ ${f(p.end)}`
}

export function dateLabel(s: string): string {
  const [, m, d] = s.split('-').map(Number)
  return `${m}월 ${d}일 ${'일월화수목금토'[weekday(s)]}요일`
}

export function daysIn(p: Period): string[] {
  return Array.from({ length: p.days }, (_, i) => addDays(p.start, i))
}
