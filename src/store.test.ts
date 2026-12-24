import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account, Snapshot, Tx } from './lib/types'

// #10 앱이 다시 보이면 데이터를 다시 불러온다. 계약: store 에 refresh(): Promise<boolean>(화면에 넣었으면 true, 실패·버림이면 false).
// 로그인 상태(status 'ready' + user)일 때만 db.load 를 부르고, 받는 동안 status 를 바꾸지 않는다(화면 깜빡임 없음).
const snap = (name: string): Snapshot => ({
  household: { id: 'h', appName: name, startDay: 1, createdAt: '' },
  members: [],
  categories: [],
  budgets: [],
  transactions: [],
  rules: [],
  accounts: [],
  settlements: [],
})

const load = vi.fn<(u: unknown) => Promise<Snapshot | null>>()
const { pendingDeposits, mergeDeposit } = vi.hoisted(() => ({
  pendingDeposits: vi.fn(async (..._a: unknown[]) => [] as unknown[]),
  mergeDeposit: vi.fn(async (..._a: unknown[]) => {}),
}))
vi.mock('./data', () => ({
  db: {
    mode: 'local',
    getUser: vi.fn(),
    signIn: vi.fn(),
    signOut: vi.fn(),
    load: (u: unknown) => load(u),
    createHousehold: vi.fn(),
    saveHousehold: vi.fn(async () => {}),
    upsert: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    pendingDeposits: (...a: unknown[]) => pendingDeposits(...a),
    mergeDeposit: (...a: unknown[]) => mergeDeposit(...a),
  },
}))

const { useStore } = await import('./store')
const { db } = await import('./data')
const upsert = vi.mocked(db.upsert)
const flush = () => new Promise((r) => setTimeout(r, 0))
const input = (id: string) => ({ id, amount: 5000, date: '2026-12-24', categoryId: null, memberId: 'm', payMethod: 'card' as const, payMemberId: null, memo: '', excluded: false })
const user = { id: 'u', name: '나' }

describe('store.refresh', () => {
  beforeEach(() => {
    load.mockReset()
    useStore.setState({ ...snap('처음'), user, status: 'ready', notice: null })
  })

  it('로그인 상태면 다시 불러와 데이터를 바꾸고, 그동안 status 는 ready 그대로', async () => {
    load.mockResolvedValue(snap('새 값'))
    const seen: string[] = []
    const off = useStore.subscribe((s) => seen.push(s.status))
    expect(await useStore.getState().refresh()).toBe(true)
    off()
    expect(load).toHaveBeenCalledWith(user)
    expect(useStore.getState().household?.appName).toBe('새 값')
    expect(useStore.getState().status).toBe('ready')
    expect(seen.every((s) => s === 'ready')).toBe(true)
  })

  it('로그인 안 했으면 부르지 않는다', async () => {
    useStore.setState({ status: 'signedOut', user: null })
    expect(await useStore.getState().refresh()).toBe(false)
    expect(load).not.toHaveBeenCalled()
  })

  it('불러오다 실패하면 지금 데이터를 그대로 둔다', async () => {
    load.mockRejectedValue(new Error('offline'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    // 실패를 알려야 부른 쪽(날짜 변경 타이머)이 다음에 다시 시도한다
    expect(await useStore.getState().refresh()).toBe(false)
    expect(useStore.getState().household?.appName).toBe('처음')
    expect(useStore.getState().status).toBe('ready')
  })

  it('받는 사이에 화면에서 기록하면 받은 값을 버리고 다시 받아 그 기록이 남는다', async () => {
    let release!: (s: Snapshot) => void
    load.mockImplementationOnce(() => new Promise<Snapshot>((r) => (release = r)))
    const p = useStore.getState().refresh()
    await Promise.resolve()
    useStore.getState().saveTx({ id: 't1', amount: 5000, date: '2026-12-24', categoryId: null, memberId: 'm', payMethod: 'card', payMemberId: null, memo: '', excluded: false })
    const saved = useStore.getState().transactions!.find((t) => t.id === 't1')!
    // 둘째로 받을 때는 서버에 저장된 기록이 있다
    load.mockResolvedValueOnce({ ...snap('새 값'), transactions: [saved] })
    release(snap('오래된 값'))
    await p
    expect(load).toHaveBeenCalledTimes(2)
    expect(useStore.getState().transactions!.map((t) => t.id)).toEqual(['t1'])
    expect(useStore.getState().household?.appName).toBe('새 값')
  })

  it('계속 바뀌어서 새 값을 못 받으면 지금 데이터를 그대로 둔다', async () => {
    load.mockImplementation(async () => {
      useStore.getState().updateHousehold({ appName: '고친 이름' })
      return snap('오래된 값')
    })
    expect(await useStore.getState().refresh()).toBe(false)
    expect(load).toHaveBeenCalledTimes(3)
    expect(useStore.getState().household?.appName).toBe('고친 이름')
  })

  it('기다리는 사이에 새 저장이 시작되면 그 저장도 끝난 뒤에 받는다', async () => {
    let relA!: () => void
    let relB!: () => void
    upsert
      .mockImplementationOnce(() => new Promise<void>((r) => (relA = r)))
      .mockImplementationOnce(() => new Promise<void>((r) => (relB = r)))
    useStore.getState().saveTx(input('a1'))
    const p = useStore.getState().refresh()
    useStore.getState().saveTx(input('b1'))
    relA()
    await flush()
    // B 저장이 아직 안 끝났으니 받지 않는다(B 가 빠진 스냅샷으로 덮으면 B 가 화면에서 사라진다)
    expect(load).not.toHaveBeenCalled()
    const saved = useStore.getState().transactions!.filter((t) => t.id === 'a1' || t.id === 'b1')
    load.mockResolvedValueOnce({ ...snap('새 값'), transactions: saved })
    relB()
    await p
    expect(load).toHaveBeenCalledTimes(1)
    expect(useStore.getState().transactions!.map((t) => t.id).sort()).toEqual(['a1', 'b1'])
  })

  it('겹쳐 부르면 늦게 끝난 오래된 응답이 새 응답을 덮지 않는다', async () => {
    let releaseOld!: (s: Snapshot) => void
    load.mockImplementationOnce(() => new Promise<Snapshot>((r) => (releaseOld = r)))
    load.mockResolvedValueOnce(snap('새 값'))
    const first = useStore.getState().refresh()
    await flush()
    await useStore.getState().refresh()
    expect(useStore.getState().household?.appName).toBe('새 값')
    releaseOld(snap('오래된 값'))
    expect(await first).toBe(false)
    expect(useStore.getState().household?.appName).toBe('새 값')
  })
})

// 확인함 출금을 내 계좌 이동으로 바꿔도 기록 시각(createdAt)은 건드리지 않는다(입금 알림과 짝 맞추기 없음).
describe('saveRule: 확인함 출금을 내 계좌 이동으로 바꿀 때', () => {
  const accounts: Account[] = [
    { id: 'nh', householdId: 'h', memberId: 'm', name: '농협', role: 'salary', bank: '농협', matchText: '', balance: null, balanceAt: null, sort: 0, archived: false, createdAt: '' },
    { id: 'toss', householdId: 'h', memberId: 'm', name: '토스', role: 'living', bank: '토스뱅크', matchText: '', balance: 395000, balanceAt: '2026-12-25T01:01:00.000Z', sort: 1, archived: false, createdAt: '' },
  ]
  const out: Tx = {
    id: 'out', householdId: 'h', date: '2026-12-25', kind: 'expense', accountId: 'nh', toAccountId: null, categoryId: null, amount: 300000,
    merchant: '홍길동', canceledAt: null, offsetOf: null, review: true, memberId: 'm', payMethod: 'transfer', payMemberId: null, memo: '',
    source: 'notification', raw: null, excluded: false, createdAt: '2026-12-25T01:02:00.000Z',
  }

  beforeEach(() => {
    pendingDeposits.mockReset()
    mergeDeposit.mockReset()
    useStore.setState({ ...snap('처음'), accounts, transactions: [out], user, status: 'ready', notice: null })
  })

  it('받는 계좌 입금 알림이 먼저 와 있어도 이동 기록 시각은 그대로 두고 입금 알림도 합치지 않는다', async () => {
    pendingDeposits.mockResolvedValue([{ id: 'dep', text: '300,000원 입금 홍길동 → 내 토스뱅크 통장', receivedAt: '2026-12-25T01:00:00.000Z' }])
    expect(useStore.getState().saveRule('홍길동', { action: 'transfer', toAccountId: 'toss' })).toBe(1)
    for (let i = 0; i < 5; i++) await flush()
    const t = useStore.getState().transactions!.find((x) => x.id === 'out')!
    expect(t).toMatchObject({ kind: 'transfer', toAccountId: 'toss', createdAt: '2026-12-25T01:02:00.000Z' })
    expect(mergeDeposit).not.toHaveBeenCalled()
  })
})
