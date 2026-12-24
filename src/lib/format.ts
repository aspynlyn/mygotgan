import { BALANCE_STALE_DAYS, type BalanceReason, type DailyAllowance } from './calc'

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

/** 잔액 시각 라벨(한국 시각). 오늘이면 "오늘 14:03", 아니면 "12.21 21:00" */
export function balanceTimeLabel(iso: string, today: string): string {
  const k = new Date(Date.parse(iso) + 9 * 3600000).toISOString()
  const [, m, d] = k.slice(0, 10).split('-').map(Number)
  const hm = k.slice(11, 16)
  return k.slice(0, 10) === today ? `오늘 ${hm}` : `${m}.${d} ${hm}`
}

/** 잔액 기준일 때 "생활비 남은 돈" 아래 보조 줄. 예: "토스 잔액 기준(오늘 14:03)" */
export function balanceBasisLabel(names: string[], iso: string, today: string): string {
  return `${names.join('·')} 잔액 기준(${balanceTimeLabel(iso, today)})`
}

/** 잔액을 안 쓰고 예산으로 계산한 이유 한 줄. 잔액 기준이거나 기간 밖이면 null */
export function balanceReasonLabel(reason: BalanceReason): string | null {
  switch (reason) {
    case 'no-account':
      return '생활비 계좌가 없어서 예산으로 계산했어요.'
    case 'no-balance':
      return '생활비 계좌 잔액을 몰라서 예산으로 계산했어요.'
    case 'old':
      return `잔액이 ${BALANCE_STALE_DAYS}일 넘게 안 바뀌어서 예산으로 계산했어요.`
    case 'before-period':
      return '잔액이 이번 달 전 값이라 예산으로 계산했어요.'
    case 'future':
      return '잔액 시각이 오늘보다 뒤라서 예산으로 계산했어요.'
    default:
      return null
  }
}

/** 홈에 보일 이유. 예산 기준이고 이번 기간이며 예산이 있을 때만 보인다(예산도 없으면 예산 안내만 보인다). */
export function allowanceReason(a: Pick<DailyAllowance, 'mode' | 'state' | 'budget' | 'reason'>): string | null {
  return a.mode === 'budget' && a.state === 'active' && a.budget > 0 ? balanceReasonLabel(a.reason) : null
}

/** 오늘 쓸 돈 아래 한 줄. 오늘 쓸 돈이 남았으면 "다 썼어요"를 띄우지 않는다. */
export function todayMessage(a: Pick<DailyAllowance, 'todayLeft' | 'left' | 'daysLeft' | 'perDay'>): string {
  if (a.todayLeft < 0) return `오늘 몫보다 ${won(-a.todayLeft)} 더 썼어요.`
  if (a.todayLeft <= 0 && a.left <= 0) return '이번 달 생활비를 다 썼어요.'
  return `남은 ${a.daysLeft}일, 하루 ${won(a.perDay)}씩 쓰면 돼요.`
}

export const parseAmount = (s: string) => {
  const n = Number(s.replace(/[^\d]/g, ''))
  return Number.isFinite(n) ? n : 0
}

export const uid = () => crypto.randomUUID()
