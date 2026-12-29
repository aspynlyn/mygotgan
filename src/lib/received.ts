// 설정의 "최근 받은 알림". 단축어가 보낸 알림(inbox 표)을 받은 순서대로 보여 준다.
import { balanceTimeLabel } from './format.ts'

/** inbox 표 한 줄 */
export interface InboxEntry {
  id: string
  receivedAt: string
  text: string
  status: string
  transactionId: string | null
}

/** 거래와 이어지는 처리 결과. 이 결과인데 거래 id 가 비었으면 그 기록을 나중에 지운 것이다(on delete set null). */
const LINKED = new Set(['recorded', 'review', 'merged', 'canceled'])

const LABEL: Record<string, string> = {
  recorded: '기록함',
  review: '확인 필요로 기록함',
  merged: '이동에 합침',
  canceled: '결제 취소 반영',
  deposit: '입금, 기록 안 함',
  duplicate: '같은 알림이라 건너뜀',
  unparsed: '못 읽음',
  ignored: '기록 안 함',
}

/** 처리 결과를 쉬운 말로. unparsed 는 사용자가 원문을 보내 줘야 해서 빨갛게 보인다. */
export function inboxStatusLabel(e: Pick<InboxEntry, 'status' | 'transactionId'>): { label: string; alert: boolean } {
  const base = LABEL[e.status] ?? e.status
  const label = LINKED.has(e.status) && !e.transactionId ? `${base} · 지금은 지워짐` : base
  return { label, alert: e.status === 'unparsed' }
}

/** 받은 시각(한국 시각). 오늘이면 "오늘 14:03", 아니면 "12.21 21:00" */
export const receivedLabel = (iso: string, today: string) => balanceTimeLabel(iso, today)
