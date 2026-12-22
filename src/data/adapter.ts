import type { AuthUser, Household, Snapshot, TableName, Tables } from '../lib/types'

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
  /** local 전용: 이 기기의 데이터를 모두 지운다 */
  reset?(): Promise<void>
}
