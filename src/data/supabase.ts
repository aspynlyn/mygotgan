import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import type { AuthUser, Household, Snapshot, TableName, Tables } from '../lib/types'
import { fetchAll } from '../lib/paging'
import type { DataAdapter, NewHousehold } from './adapter'
import { currentSubscription, type PushKeys } from '../lib/push'
import type { InboxEntry } from '../lib/received'

// 주의: 이 어댑터는 Supabase 프로젝트가 아직 없어서 실제 DB 로는 돌려보지 못했다.
// 스키마는 supabase/migrations/0001_init.sql 과 맞춰 두었다.

const snake = (s: string) => s.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase())
const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
const mapKeys = (o: Record<string, unknown>, f: (s: string) => string) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [f(k), v]))
const toRow = (o: object) => mapKeys(o as Record<string, unknown>, snake)
const fromRow = <T>(o: Record<string, unknown>) => mapKeys(o, camel) as T

const withoutBalance = ({ balance: _b, balance_at: _t, ...rest }: Record<string, unknown>) => rest

const toUser = (u: User): AuthUser => ({ id: u.id, name: (u.email ?? '나').split('@')[0] })

export class SupabaseAdapter implements DataAdapter {
  mode = 'supabase' as const
  private sb: SupabaseClient
  collectUrl: string

  constructor(url: string, anonKey: string) {
    this.sb = createClient(url, anonKey)
    this.collectUrl = `${url}/functions/v1/collect`
  }

  async createCollectToken() {
    const { data, error } = await this.sb.rpc('create_collect_token')
    if (error) throw error
    return data as string
  }

  async savePushSubscription(householdId: string, memberId: string, keys: PushKeys) {
    const { error } = await this.sb
      .from('push_subscriptions')
      .upsert({ household_id: householdId, member_id: memberId, endpoint: keys.endpoint, p256dh: keys.p256dh, auth: keys.auth }, { onConflict: 'endpoint' })
    if (error) throw error
  }
  async testPush() {
    const { data, error } = await this.sb.functions.invoke('push-test', { method: 'POST' })
    if (error) throw error
    return (data as { results: { host: string; status: number | null; detail: string }[] }).results
  }
  async recentInbox(householdId: string, limit: number) {
    const { data, error } = await this.sb
      .from('inbox')
      .select('id, received_at, text, status, transaction_id')
      .eq('household_id', householdId)
      .order('received_at', { ascending: false })
      .limit(limit)
    if (error) throw error
    return (data ?? []).map((r) => fromRow<InboxEntry>(r))
  }
  async removePushSubscription(endpoint: string) {
    const { error } = await this.sb.from('push_subscriptions').delete().eq('endpoint', endpoint)
    if (error) throw error
  }

  async getUser() {
    const { data } = await this.sb.auth.getSession()
    return data.session ? toUser(data.session.user) : null
  }
  async signIn({ email = '', password = '', signUp }: { email?: string; password?: string; signUp?: boolean }) {
    const { data, error } = signUp
      ? await this.sb.auth.signUp({ email, password })
      : await this.sb.auth.signInWithPassword({ email, password })
    if (error) throw error
    if (!data.session || !data.user) return { pending: '메일로 보낸 확인 링크를 누른 뒤 다시 로그인해 주세요.' }
    return toUser(data.user)
  }
  async signOut() {
    // 같은 기기에서 다른 계정으로 로그인했을 때 이전 계정의 결제 알림이 오지 않게 이 기기 구독을 먼저 지운다
    try {
      const sub = await currentSubscription()
      if (sub) {
        await this.removePushSubscription(sub.endpoint)
        await sub.unsubscribe()
      }
    } catch (e) {
      console.error(e)
    }
    await this.sb.auth.signOut()
  }

  async load(user: AuthUser): Promise<Snapshot | null> {
    const me = await this.sb.from('members').select('household_id').eq('user_id', user.id).maybeSingle()
    if (me.error) throw me.error
    if (!me.data) return null
    const hid = me.data.household_id as string
    // 표마다 1,000건 제한이 있어 id 순으로 끝까지 나눠 받는다
    const all = (table: TableName) =>
      fetchAll<Record<string, unknown>>((from, to) => this.sb.from(table).select('*').eq('household_id', hid).order('id').range(from, to))
    const [h, members, categories, budgets, transactions, rules, accounts, settlements] = await Promise.all([
      this.sb.from('households').select('*').eq('id', hid).single(),
      all('members'),
      all('categories'),
      all('budgets'),
      all('transactions'),
      all('rules'),
      all('accounts'),
      all('settlements'),
    ])
    if (h.error) throw h.error
    const rows = <T>(d: Record<string, unknown>[]) => d.map((r) => fromRow<T>(r))
    return {
      household: fromRow<Household>(h.data),
      members: rows(members),
      categories: rows(categories),
      budgets: rows(budgets),
      transactions: rows(transactions),
      rules: rows(rules),
      accounts: rows(accounts),
      settlements: rows(settlements),
    }
  }

  async createHousehold(_user: AuthUser, init: NewHousehold) {
    const { data, error } = await this.sb.rpc('create_household', {
      p_app_name: init.appName,
      p_start_day: init.startDay,
      p_member_name: init.memberName,
    })
    if (error) throw error
    const r = data as { household: Record<string, unknown>; member_id: string }
    return { household: fromRow<Household>(r.household), memberId: r.member_id }
  }
  async saveHousehold(h: Household) {
    const { error } = await this.sb
      .from('households')
      .update({ app_name: h.appName, start_day: h.startDay })
      .eq('id', h.id)
    if (error) throw error
  }
  async upsert<T extends TableName>(table: T, rows: Tables[T][]) {
    if (!rows.length) return
    // 계좌 잔액은 알림(collect)이 더 새 값을 저장했을 수 있어서, 앱이 들고 있던 옛 잔액으로 덮어쓰지 않는다.
    const body = rows.map(toRow).map((r) => (table === 'accounts' ? withoutBalance(r) : r))
    // 정산 확정은 다른 기기에서 먼저 같은 기간·구성원 줄을 만들었을 수 있어서, 그 줄을 덮어 같은 줄로 쓴다.
    const opts = table === 'settlements' ? { onConflict: 'household_id,period,member_id' } : undefined
    const { error } = await this.sb.from(table).upsert(body, opts)
    if (error) throw error
  }
  async setBalance(id: string, balance: number, at: string) {
    // 사람이 지금 넣은 값이 가장 새 값이라 덮어쓰기 조건 없이 바꾼다. 그 뒤에 오는 알림은 기존 규칙대로 다시 덮는다.
    const { error } = await this.sb.from('accounts').update({ balance, balance_at: at }).eq('id', id)
    if (error) throw error
  }
  async remove(table: TableName, ids: string[]) {
    if (!ids.length) return
    const { error } = await this.sb.from(table).delete().in('id', ids)
    if (error) throw error
  }
}
