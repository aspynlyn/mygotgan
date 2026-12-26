// collect/index.ts 에서 뺀 순수 계산. DB 없이 단위 테스트한다.
import { kstDate } from '../../../src/lib/period.ts'
import type { Account, AccountRole } from '../../../src/lib/types.ts'

/** 내 계좌 이동의 반대편 알림(예: 농협 출금 뒤 토스 입금)을 같은 건으로 보는 시간 */
export const MERGE_WINDOW_MS = 30 * 60 * 1000

/**
 * 한 요청의 시각. 요청마다 한 번만 정해서 거래 날짜, 잔액 시각, 예산 기간 계산에 같이 쓴다.
 * 자정 근처에 날짜를 여러 번 구하면 거래 날짜와 기간이 하루씩 어긋날 수 있다.
 */
export function requestClock(nowMs: number): { at: string; today: string } {
  const at = new Date(nowMs).toISOString()
  return { at, today: kstDate(at) }
}

/**
 * 이 알림에서 읽은 잔액을 그 계좌에 넣은 새 배열. 원래 배열과 계좌는 바꾸지 않는다.
 * 잔액 저장(UPDATE) 성공 여부와 상관없이 결제 직후 알림 문장은 이 배열로 계산한다.
 */
export function withAlertBalance(accounts: Account[], id: string, balance: number, at: string): Account[] {
  return accounts.map((a) => (a.id === id ? { ...a, balance, balanceAt: at } : a))
}

/**
 * 잔액 UPDATE 에 붙이는 PostgREST or 조건. 저장된 잔액 시각이 없거나 이 요청보다 오래됐을 때만 덮어쓴다
 * (늦게 끝난 옛 요청이 최신 잔액을 덮지 않게).
 */
export function balanceOverwriteFilter(at: string): string {
  return `balance_at.is.null,balance_at.lt."${at}"`
}

/** 입금 알림을 합칠 후보 이동 */
export interface TransferRow {
  id: string
  createdAt: string
}

/**
 * 입금 알림을 합칠 이동을 고른다. 이동 하나에는 입금 알림 하나만 합친다.
 * mergedIds(이미 다른 입금 알림이 합쳐진 이동)를 빼고 기록 시각이 가장 이른 것. 없으면 null.
 * 같은 금액 이동이 30분 안에 두 번 일어나도 두 번째 입금이 첫 이동에 또 합쳐지지 않는다.
 */
export function pickMergeTarget(candidates: TransferRow[], mergedIds: ReadonlySet<string>): TransferRow | null {
  let hit: TransferRow | null = null
  for (const c of candidates) {
    if (mergedIds.has(c.id)) continue
    if (!hit || Date.parse(c.createdAt) < Date.parse(hit.createdAt)) hit = c
  }
  return hit
}

/** 입금 알림을 어떻게 처리할지. review: 확인 필요 수입 거래로 기록 / deposit: 수집함에만 남김 */
export type DepositPlan = 'merged' | 'income' | 'review' | 'deposit'

/**
 * 입금 알림 처리 순서. 같은 금액의 내 계좌 이동 반대편이면 먼저 합친다.
 * 짝이 없을 때만 규칙을 본다(보낸 사람 이름에 수입 규칙이 걸려도 내 계좌 이동이 수입으로 두 번 잡히지 않게).
 * 규칙에도 안 걸린 생활비·월급 계좌 입금은 확인함에서 고르게 확인 필요로 기록한다. 그 밖의 계좌나 계좌를 모르면 수집함에만 남긴다.
 * accountGuessed: 계좌를 구분 글로 찾지 못하고 역할로 짐작했다(accounts.ts pickAccount). 이때는 커플통장 입금일 수 있어서
 * 확인 필요로 만들지 않고 수집함에만 남긴다. 그 계좌에 구분 글을 넣으면 확인함으로 온다.
 */
export function planDeposit(o: { hasPair: boolean; rule: 'income' | null; role: AccountRole | null; accountGuessed?: boolean }): DepositPlan {
  if (o.hasPair) return 'merged'
  if (o.rule === 'income') return 'income'
  if (o.accountGuessed) return 'deposit'
  if (o.role === 'living' || o.role === 'salary') return 'review'
  return 'deposit'
}

/**
 * 입금의 보낸 곳이 이 이름들 중 하나와 맞는가. 이동 짝(출금과 확인 전 입금)을 지을 때 쓴다.
 * names 는 출금의 받는 곳(이동 규칙으로 내 계좌라고 정한 이름이라 보통 내 이름)과 보낸 계좌 이름이다.
 * 띄어쓰기와 대소문자는 무시하고, 한쪽이 다른 쪽을 품으면 맞는 것으로 본다. 빈 이름은 맞지 않는다.
 */
export function sameSender(sender: string, names: string[]): boolean {
  const n = (s: string) => s.replace(/\s+/g, '').toLowerCase()
  const s = n(sender)
  if (!s) return false
  return names.some((name) => {
    const k = n(name)
    return !!k && (s.includes(k) || k.includes(s))
  })
}
