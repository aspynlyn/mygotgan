import type { AuthUser, Household, Snapshot, TableName, Tables } from '../lib/types'
import type { PushKeys } from '../lib/push'
import type { InboxEntry } from '../lib/received'

export interface NewHousehold {
  appName: string
  startDay: number
  memberName: string
}

/**
 * 저장소 어댑터. 화면과 스토어는 이 인터페이스만 쓴다.
 * - local: 브라우저 저장(localStorage). Supabase 키가 없을 때.
 * - supabase: 로그인과 DB.
 */
export interface DataAdapter {
  mode: 'local' | 'supabase'
  getUser(): Promise<AuthUser | null>
  /** local: name 만 쓴다. supabase: email + password */
  signIn(a: { name?: string; email?: string; password?: string; signUp?: boolean }): Promise<AuthUser | { pending: string }>
  signOut(): Promise<void>
  /** 가계부가 아직 없으면 null */
  load(user: AuthUser): Promise<Snapshot | null>
  /** 가계부와 본인 구성원을 만든다. 구성원 id 를 돌려준다. */
  createHousehold(user: AuthUser, init: NewHousehold): Promise<{ household: Household; memberId: string }>
  saveHousehold(h: Household): Promise<void>
  upsert<T extends TableName>(table: T, rows: Tables[T][]): Promise<void>
  remove(table: TableName, ids: string[]): Promise<void>
  /** 손으로 넣은 계좌 잔액을 저장한다. upsert 는 잔액을 빼고 보내서 따로 둔다. */
  setBalance(id: string, balance: number, at: string): Promise<void>
  /** supabase 전용: 단축어 수집 키를 새로 만든다. 이전 키는 폐기된다. 키 원문은 이때만 받을 수 있다. */
  createCollectToken?(): Promise<string>
  /** supabase 전용: 단축어가 알림을 보낼 주소 */
  collectUrl?: string
  /** supabase 전용: 이 기기의 결제 알림(웹 푸시) 구독을 저장한다. 같은 기기는 한 줄로 덮어쓴다. */
  savePushSubscription?(householdId: string, memberId: string, keys: PushKeys): Promise<void>
  /** supabase 전용: 본인 기기들로 시험 알림을 보내고 기기별 결과(푸시 서버 응답 코드)를 받는다 */
  testPush?(): Promise<{ host: string; status: number | null; detail: string }[]>
  /** supabase 전용: 단축어가 보낸 알림을 최근 것부터 limit 개 받는다 */
  recentInbox?(householdId: string, limit: number): Promise<InboxEntry[]>
  /** supabase 전용: 이 기기의 결제 알림 구독을 지운다 */
  removePushSubscription?(endpoint: string): Promise<void>
  /** local 전용: 이 기기의 데이터를 모두 지운다 */
  reset?(): Promise<void>
}
