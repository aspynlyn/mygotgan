import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account, Category, Member, Settlement, Snapshot, Tx } from './lib/types'
import { periodByKey } from './lib/period'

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
    setBalance: vi.fn(async (..._a: unknown[]) => {}),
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

  it('이동 규칙은 이름이 겹치는 미분류 카드 결제와 같은 계좌 출금에는 붙지 않는다', () => {
    const card: Tx = { ...out, id: 'card', accountId: 'toss', merchant: '홍길동네 분식', payMethod: 'card', review: false, amount: 9000 }
    const same: Tx = { ...out, id: 'same', accountId: 'toss', merchant: '홍길동', amount: 1000 }
    useStore.setState({ transactions: [out, card, same] })
    expect(useStore.getState().saveRule('홍길동', { action: 'transfer', toAccountId: 'toss' })).toBe(1)
    const byId = (id: string) => useStore.getState().transactions!.find((x) => x.id === id)!
    expect(byId('out').kind).toBe('transfer')
    expect(byId('card')).toMatchObject({ kind: 'expense', toAccountId: null, categoryId: null })
    expect(byId('same')).toMatchObject({ kind: 'expense', toAccountId: null, review: true })
  })
})

// 3번 묶음 확인함. 계약:
// - saveRule(keyword, { action: 'category', categoryId }):
//   카테고리가 income 묶음이면 "kind income, review true, 카테고리 없음, offsetOf 없음" 기록 중 가게가 맞는 것에 붙이고 review 를 끈다.
//   그 밖의 카테고리면 지금처럼 카테고리 없는 지출에만 붙인다. 적용한 기록 수를 돌려준다.
// - resolveInbox(id, choice, learn): lib/inbox.ts 의 resolveInbox 결과로 기록을 고치거나(put) 지우고(del),
//   규칙이 있으면 그다음 saveRule 을 부른다(같은 가게 다른 미분류 기록도 같이 처리된다).
// - applyTransfer 는 lib/inbox.ts 로 옮기고 store 에서 다시 내보낸다.
describe('확인함', () => {
  const accounts: Account[] = [
    { id: 'nh', householdId: 'h', memberId: 'm', name: '농협', role: 'salary', bank: '농협', matchText: '', balance: null, balanceAt: null, sort: 0, archived: false, createdAt: '' },
    { id: 'toss', householdId: 'h', memberId: 'm', name: '토스', role: 'living', bank: '토스뱅크', matchText: '', balance: null, balanceAt: null, sort: 1, archived: false, createdAt: '' },
  ]
  const categories: Category[] = [
    { id: 'food', householdId: 'h', groupKey: 'living', name: '식비', sort: 0, archived: false },
    { id: 'salary', householdId: 'h', groupKey: 'income', name: '월급', sort: 0, archived: false },
  ]
  const tx = (id: string, more: Partial<Tx> = {}): Tx => ({
    id, householdId: 'h', date: '2026-12-20', kind: 'expense', accountId: 'toss', toAccountId: null, categoryId: null, amount: 10000,
    merchant: '', canceledAt: null, offsetOf: null, review: false, memberId: 'm', payMethod: 'card', payMemberId: null, memo: '',
    source: 'notification', raw: null, excluded: false, createdAt: '2026-12-20T01:00:00.000Z', ...more,
  })
  const spend = tx('spend', { merchant: '회사' })
  const dep = tx('dep', { kind: 'income', accountId: 'nh', payMethod: 'transfer', merchant: '회사', review: true, amount: 2500000 })
  const s = () => useStore.getState()
  const find = (id: string) => s().transactions!.find((t) => t.id === id)

  const setup = (transactions: Tx[]) =>
    useStore.setState({ ...snap('처음'), accounts, categories, transactions, rules: [], user, status: 'ready', notice: null })

  beforeEach(() => {
    vi.mocked(db.remove).mockClear()
    upsert.mockClear()
  })

  it('수입 카테고리 규칙은 확인 전 입금에만 붙는다', () => {
    setup([spend, dep])
    expect(s().saveRule('회사', { action: 'category', categoryId: 'salary' })).toBe(1)
    expect(find('dep')).toMatchObject({ categoryId: 'salary', review: false })
    expect(find('spend')).toMatchObject({ categoryId: null })
  })

  it('지출 카테고리 규칙은 지출에만 붙는다', () => {
    setup([spend, dep])
    expect(s().saveRule('회사', { action: 'category', categoryId: 'food' })).toBe(1)
    expect(find('spend')).toMatchObject({ categoryId: 'food' })
    expect(find('dep')).toMatchObject({ categoryId: null, review: true })
  })

  it('더치페이로 처리한 입금(offsetOf 있음)에는 수입 규칙이 붙지 않는다', () => {
    const dutch = tx('dutch', { kind: 'income', merchant: '회사', offsetOf: 'spend', review: true })
    setup([dutch])
    expect(s().saveRule('회사', { action: 'category', categoryId: 'salary' })).toBe(0)
    expect(find('dutch')).toMatchObject({ categoryId: null })
  })

  it('출금을 내 계좌로 옮긴 돈으로 처리하면 이동이 되고 규칙이 생긴다', () => {
    const out = tx('out', { accountId: 'nh', payMethod: 'transfer', merchant: '홍길동', review: true, amount: 300000 })
    setup([out])
    s().resolveInbox('out', { type: 'transfer', toAccountId: 'toss' }, true)
    expect(find('out')).toMatchObject({ kind: 'transfer', toAccountId: 'toss', review: false })
    expect(s().rules).toHaveLength(1)
    expect(s().rules![0]).toMatchObject({ keyword: '홍길동', action: 'transfer', toAccountId: 'toss' })
  })

  it('입금을 월급으로 처리하면 수입이 되고 수입 규칙이 생긴다', () => {
    setup([dep])
    s().resolveInbox('dep', { type: 'income', categoryId: 'salary' }, true)
    expect(find('dep')).toMatchObject({ kind: 'income', categoryId: 'salary', review: false })
    expect(s().rules![0]).toMatchObject({ keyword: '회사', action: 'category', categoryId: 'salary' })
  })

  it('입금을 수입으로 처리해도 같은 이름의 지출 규칙은 덮지 않는다', () => {
    const shop = tx('shop', { kind: 'income', accountId: 'toss', payMethod: 'transfer', merchant: '쿠팡', review: true })
    useStore.setState({ ...snap('처음'), accounts, categories, transactions: [shop], user, status: 'ready', notice: null,
      rules: [{ id: 'r1', householdId: 'h', keyword: '쿠팡', action: 'category', categoryId: 'food', toAccountId: null, createdAt: '' }] })
    s().resolveInbox('shop', { type: 'income', categoryId: 'salary' }, true)
    expect(find('shop')).toMatchObject({ kind: 'income', categoryId: 'salary', review: false })
    expect(s().rules).toEqual([expect.objectContaining({ id: 'r1', categoryId: 'food' })])
  })

  it('지출 카테고리로 배울 때 같은 이름의 수입 규칙은 덮지 않는다. 설정에서 직접 고치면 바꾼다', () => {
    const spendCo = tx('sc', { merchant: '회사' })
    const rule = { id: 'r1', householdId: 'h', keyword: '회사', action: 'category' as const, categoryId: 'salary', toAccountId: null, createdAt: '' }
    useStore.setState({ ...snap('처음'), accounts, categories, transactions: [spendCo], user, status: 'ready', notice: null, rules: [rule] })
    s().resolveInbox('sc', { type: 'expense', categoryId: 'food' }, true)
    expect(find('sc')).toMatchObject({ categoryId: 'food' })
    expect(s().rules![0]).toMatchObject({ categoryId: 'salary' })
    expect(s().saveRule('회사', { action: 'category', categoryId: 'food' }, true)).toBe(0)
    expect(s().rules![0]).toMatchObject({ categoryId: 'salary' })
    s().saveRule('회사', { action: 'category', categoryId: 'food' })
    expect(s().rules![0]).toMatchObject({ id: 'r1', categoryId: 'food' })
  })

  it('더치페이로 처리하면 지출에 연결하고 규칙은 만들지 않는다', () => {
    const meal = tx('meal', { categoryId: 'food', amount: 40000 })
    const back = tx('back', { kind: 'income', merchant: '친구', review: true, amount: 20000 })
    setup([meal, back])
    s().resolveInbox('back', { type: 'dutch', expenseId: 'meal' }, true)
    expect(find('back')).toMatchObject({ offsetOf: 'meal', review: false })
    expect(s().rules).toHaveLength(0)
  })

  it('기록 안 함은 지우고 db.remove 를 부른다', () => {
    const out = tx('out', { accountId: 'nh', payMethod: 'transfer', merchant: '홍길동', review: true })
    setup([out])
    s().resolveInbox('out', { type: 'skip' }, false)
    expect(find('out')).toBeUndefined()
    expect(vi.mocked(db.remove)).toHaveBeenCalledWith('transactions', ['out'])
    expect(s().rules).toHaveLength(0)
  })

  it('자동을 켜고 처리하면 규칙 한 줄이 생기고 같은 가게 다른 미분류 지출도 분류된다', () => {
    const a = tx('a', { merchant: '씨유(CU)' })
    const b = tx('b', { merchant: '씨유(CU)', date: '2026-12-21' })
    const other = tx('other', { merchant: '스타벅스' })
    setup([a, b, other])
    s().resolveInbox('a', { type: 'expense', categoryId: 'food' }, true)
    expect(s().rules).toHaveLength(1)
    expect(find('a')).toMatchObject({ categoryId: 'food', review: false })
    expect(find('b')).toMatchObject({ categoryId: 'food' })
    expect(find('other')).toMatchObject({ categoryId: null })
  })

  it('자동을 끄면 규칙도 안 만들고 다른 기록도 그대로', () => {
    const a = tx('a', { merchant: '씨유(CU)' })
    const b = tx('b', { merchant: '씨유(CU)' })
    setup([a, b])
    s().resolveInbox('a', { type: 'expense', categoryId: 'food' }, false)
    expect(s().rules).toHaveLength(0)
    expect(find('b')).toMatchObject({ categoryId: null })
  })

  it('나간 돈을 자동을 켠 채로 기록 안 함으로 처리하면 무시 규칙이 생기고 같은 가게 미분류 지출도 지운다', () => {
    const a = tx('a', { merchant: '씨유(CU)' })
    const b = tx('b', { merchant: '씨유(CU)' })
    const other = tx('other', { merchant: '스타벅스' })
    setup([a, b, other])
    s().resolveInbox('b', { type: 'skip' }, true)
    expect(s().rules).toEqual([expect.objectContaining({ keyword: '씨유(CU)', action: 'ignore' })])
    expect(find('b')).toBeUndefined()
    expect(find('a')).toBeUndefined()
    expect(find('other')).toBeDefined()
  })

  it('기록 안 함을 자동 없이 처리하면 이름이 겹치는 다른 가게 기록(카카오 → 카카오T택시)은 그대로', () => {
    const a = tx('a', { merchant: '카카오', accountId: 'nh', payMethod: 'transfer', review: true })
    const b = tx('b', { merchant: '카카오T택시', amount: 15000, date: '2026-12-10' })
    const c = tx('c', { kind: 'income', merchant: '카카오', review: true })
    setup([a, b, c])
    s().resolveInbox('a', { type: 'skip' }, false)
    expect(s().transactions!.map((t) => t.id).sort()).toEqual(['b', 'c'])
    expect(s().rules).toHaveLength(0)
  })

  it('무시 규칙은 확인 전 입금은 지우지 않는다(지출만 본다)', () => {
    const a = tx('a', { merchant: '카카오', accountId: 'nh', payMethod: 'transfer', review: true })
    const c = tx('c', { kind: 'income', merchant: '카카오', review: true })
    setup([a, c])
    s().resolveInbox('a', { type: 'skip' }, true)
    expect(find('c')).toBeDefined()
  })

  // 규칙은 확인함에 보이는 기록에만 적용한다. 취소된 결제와 커플통장 안에서 쓴 돈은 확인함에 없다.
  const moim: Account = { id: 'moim', householdId: 'h', memberId: 'm', name: '모임통장', role: 'couple', bank: '토스뱅크', matchText: '', balance: null, balanceAt: null, sort: 2, archived: false, createdAt: '' }
  const withCouple = (transactions: Tx[]) =>
    useStore.setState({ ...snap('처음'), accounts: [...accounts, moim], categories, transactions, rules: [], user, status: 'ready', notice: null })

  it('기록 안 함 + 자동이어도 취소된 결제와 커플통장 안에서 쓴 같은 가게 기록은 지우지 않는다', () => {
    const a = tx('a', { merchant: '스타벅스' })
    const canceled = tx('canceled', { merchant: '스타벅스', canceledAt: '2026-12-20T02:00:00.000Z' })
    const couple = tx('couple', { merchant: '스타벅스', accountId: 'moim' })
    const b = tx('b', { merchant: '스타벅스' })
    withCouple([a, canceled, couple, b])
    s().resolveInbox('a', { type: 'skip' }, true)
    expect(find('a')).toBeUndefined()
    expect(find('b')).toBeUndefined()
    expect(find('canceled')).toBeDefined()
    expect(find('couple')).toBeDefined()
    expect(vi.mocked(db.remove)).not.toHaveBeenCalledWith('transactions', expect.arrayContaining(['canceled']))
    expect(vi.mocked(db.remove)).not.toHaveBeenCalledWith('transactions', expect.arrayContaining(['couple']))
  })

  it('지출 + 자동이어도 취소된 결제와 커플통장 안에서 쓴 같은 가게 기록에는 카테고리를 붙이지 않는다', () => {
    const a = tx('a', { merchant: '스타벅스' })
    const canceled = tx('canceled', { merchant: '스타벅스', canceledAt: '2026-12-20T02:00:00.000Z' })
    const couple = tx('couple', { merchant: '스타벅스', accountId: 'moim' })
    const b = tx('b', { merchant: '스타벅스' })
    withCouple([a, canceled, couple, b])
    s().resolveInbox('a', { type: 'expense', categoryId: 'food' }, true)
    expect(find('a')).toMatchObject({ categoryId: 'food' })
    expect(find('b')).toMatchObject({ categoryId: 'food' })
    expect(find('canceled')).toMatchObject({ categoryId: null })
    expect(find('couple')).toMatchObject({ categoryId: null })
  })

  it('더치페이로 연결한 지출을 지우면 받은 돈이 확인함으로 돌아온다', () => {
    const meal = tx('meal', { categoryId: 'food', amount: 40000 })
    const back = tx('back', { kind: 'income', merchant: '친구', offsetOf: 'meal', amount: 20000 })
    setup([meal, back])
    s().deleteTx('meal')
    expect(find('back')).toMatchObject({ offsetOf: null, review: true })
    expect(vi.mocked(db.upsert)).toHaveBeenCalledWith('transactions', [expect.objectContaining({ id: 'back', offsetOf: null, review: true })])
  })

  it('더치페이로 연결한 지출을 확인함에서 기록 안 함이나 내 계좌로 옮긴 돈으로 바꿔도 받은 돈이 확인함으로 돌아온다', () => {
    const o1 = tx('o1', { accountId: 'nh', payMethod: 'transfer', merchant: '가', review: true })
    const o2 = tx('o2', { accountId: 'nh', payMethod: 'transfer', merchant: '나', review: true })
    const b1 = tx('b1', { kind: 'income', offsetOf: 'o1', amount: 5000 })
    const b2 = tx('b2', { kind: 'income', offsetOf: 'o2', amount: 5000 })
    setup([o1, o2, b1, b2])
    s().resolveInbox('o1', { type: 'skip' }, false)
    s().resolveInbox('o2', { type: 'transfer', toAccountId: 'toss' }, false)
    expect(find('b1')).toMatchObject({ offsetOf: null, review: true })
    expect(find('b2')).toMatchObject({ offsetOf: null, review: true })
  })

  it('더치페이로 연결한 지출의 카테고리만 바꾸면 연결은 그대로', () => {
    const meal = tx('meal', { categoryId: 'food', amount: 40000 })
    const back = tx('back', { kind: 'income', merchant: '친구', offsetOf: 'meal', amount: 20000 })
    setup([meal, back])
    s().saveTx({ ...input('meal'), amount: 40000, date: '2026-12-20', kind: 'expense', categoryId: 'food', accountId: 'toss' })
    expect(find('back')).toMatchObject({ offsetOf: 'meal', review: false })
  })

  it('더치페이로 연결한 입금을 기록 고치기에서 수입 카테고리로 바꾸면 연결이 풀린다', () => {
    const meal = tx('meal', { categoryId: 'food', amount: 40000 })
    const back = tx('back', { kind: 'income', merchant: '친구', offsetOf: 'meal', amount: 20000 })
    setup([meal, back])
    // TxSheet 가 카테고리를 골라 저장할 때 넘기는 값
    s().saveTx({ ...input('back'), amount: 20000, date: '2026-12-20', kind: 'income', categoryId: 'salary', accountId: 'toss', review: false, offsetOf: null })
    expect(find('back')).toMatchObject({ kind: 'income', categoryId: 'salary', offsetOf: null })
  })

  it('확인함에서 커플통장에 넣은 돈을 기록 고치기에서 다른 카테고리로 바꾸면 받는 계좌가 빠진다', async () => {
    const { keptToAccount } = await import('./lib/calc')
    const cp: Account = { ...accounts[1], id: 'cp', name: '커플', role: 'couple', bank: '토스뱅크' }
    const coupleCat: Category = { id: 'couple', householdId: 'h', groupKey: 'couple', name: '커플통장', sort: 0, archived: false }
    const moved = tx('moved', { accountId: 'nh', toAccountId: 'cp', categoryId: 'couple', payMethod: 'transfer', amount: 300000 })
    useStore.setState({ ...snap('처음'), accounts: [...accounts, cp], categories: [...categories, coupleCat], transactions: [moved], rules: [], user, status: 'ready', notice: null })
    const c = { accounts: s().accounts!, categories: s().categories! }
    // TxSheet 가 카테고리만 식비로 바꿔 저장할 때 넘기는 값
    const next = { kind: 'expense' as const, accountId: 'nh', categoryId: 'food' }
    s().saveTx({ ...input('moved'), amount: 300000, date: '2026-12-20', ...next, toAccountId: keptToAccount(moved, next, c) })
    expect(find('moved')).toMatchObject({ categoryId: 'food', toAccountId: null })
    // 커플 카테고리 그대로면 받는 계좌를 남긴다
    s().saveTx({ ...input('moved'), amount: 300000, date: '2026-12-20', kind: 'expense', accountId: 'nh', categoryId: 'couple', toAccountId: keptToAccount(moved, { kind: 'expense', accountId: 'nh', categoryId: 'couple' }, c) })
    expect(find('moved')).toMatchObject({ categoryId: 'couple', toAccountId: 'cp' })
  })

  it('들어온 돈은 자동을 켜고 기록 안 함으로 처리해도 규칙을 만들지 않는다', () => {
    const back = tx('back', { kind: 'income', merchant: '친구', review: true })
    setup([back])
    s().resolveInbox('back', { type: 'skip' }, true)
    expect(find('back')).toBeUndefined()
    expect(s().rules).toHaveLength(0)
  })

  // 농협 → 토스 200,000 한 번 옮긴 돈이 확인 필요 출금(o)과 확인 전 입금(d) 두 건으로 들어온 경우
  const o = tx('o', { accountId: 'nh', payMethod: 'transfer', merchant: '나', review: true, amount: 200000 })
  const d = tx('d', { kind: 'income', accountId: 'toss', payMethod: 'transfer', merchant: '나', review: true, amount: 200000 })
  const moves = () => s().transactions!.filter((t) => t.kind === 'transfer')

  it('출금을 먼저 내 계좌로 옮긴 돈으로 처리하고 같은 이동이라고 고르면 입금 기록은 지워지고 이동은 하나다', () => {
    setup([o, d])
    s().resolveInbox('o', { type: 'transfer', toAccountId: 'toss' }, true, true)
    expect(moves()).toHaveLength(1)
    expect(find('o')).toMatchObject({ kind: 'transfer', toAccountId: 'toss', review: false })
    expect(find('d')).toBeUndefined()
    expect(vi.mocked(db.remove)).toHaveBeenCalledWith('transactions', ['d'])
  })

  it('입금을 먼저 내 계좌에서 온 돈으로 처리하고 같은 이동이라고 고르면 출금이 이동이 되고 이동은 하나다', () => {
    setup([o, d])
    s().resolveInbox('d', { type: 'fromMine', fromAccountId: 'nh' }, true, true)
    expect(moves()).toHaveLength(1)
    expect(find('o')).toMatchObject({ kind: 'transfer', accountId: 'nh', toAccountId: 'toss', review: false })
    expect(find('d')).toBeUndefined()
  })

  it('출금을 이동으로 처리한 뒤 남은 입금을 내 계좌에서 온 돈으로 고르고 같은 이동이라고 하면 이동이 늘지 않는다', () => {
    const moved = { ...o, kind: 'transfer' as const, toAccountId: 'toss', review: false }
    setup([moved, d])
    s().resolveInbox('d', { type: 'fromMine', fromAccountId: 'nh' }, true, true)
    expect(moves()).toHaveLength(1)
    expect(find('d')).toBeUndefined()
  })

  it('입금을 먼저 내 계좌에서 온 돈으로 처리한 뒤 나중에 온 출금을 옮긴 돈으로 골라도 이동은 하나다', () => {
    setup([d])
    s().resolveInbox('d', { type: 'fromMine', fromAccountId: 'nh' }, true)
    useStore.setState({ transactions: [...s().transactions!, o] })
    s().resolveInbox('o', { type: 'transfer', toAccountId: 'toss' }, true, true)
    expect(moves()).toHaveLength(1)
    expect(find('o')).toBeUndefined()
    expect(moves()[0]).toMatchObject({ accountId: 'nh', toAccountId: 'toss', amount: 200000 })
  })

  it('같은 날 같은 금액을 남이 보냈어도 같은 이동이라고 고르지 않으면 그 입금은 지우지 않는다', () => {
    const out = tx('out', { accountId: 'nh', payMethod: 'transfer', merchant: '나', review: true, amount: 20000 })
    const friend = tx('friend', { kind: 'income', accountId: 'toss', payMethod: 'transfer', merchant: '친구', review: true, amount: 20000 })
    setup([out, friend])
    s().resolveInbox('out', { type: 'transfer', toAccountId: 'toss' }, true)
    expect(find('out')).toMatchObject({ kind: 'transfer', toAccountId: 'toss', review: false })
    expect(find('friend')).toMatchObject({ kind: 'income', merchant: '친구', review: true })
    expect(vi.mocked(db.remove)).not.toHaveBeenCalled()
  })

  it('입금 쪽도 같은 이동이라고 고르지 않으면 확인 필요 출금을 바꾸지 않고 입금만 이동이 된다', () => {
    setup([o, d])
    s().resolveInbox('d', { type: 'fromMine', fromAccountId: 'nh' }, true)
    expect(find('d')).toMatchObject({ kind: 'transfer', accountId: 'nh', toAccountId: 'toss' })
    expect(find('o')).toMatchObject({ kind: 'expense', review: true })
  })

  it('짝이 없으면 내 계좌에서 온 돈은 새 이동이 된다', () => {
    setup([d])
    s().resolveInbox('d', { type: 'fromMine', fromAccountId: 'nh' }, true)
    expect(find('d')).toMatchObject({ kind: 'transfer', accountId: 'nh', toAccountId: 'toss', review: false })
  })

  it('applyTransfer 는 lib/inbox 것을 그대로 다시 내보낸다', async () => {
    const store = await import('./store')
    const inbox = await import('./lib/inbox')
    expect(store.applyTransfer).toBe(inbox.applyTransfer)
  })
})

// 4번 묶음 손 잔액. 계약: store.setBalance(id, balance) 는 at = 지금 ISO 로 상태의 balance/balanceAt 을 바꾸고
// db.setBalance(id, balance, at) 로 저장한다. upsert 는 부르지 않는다(supabase upsert 는 잔액을 빼고 보낸다).
describe('store.setBalance', () => {
  const accounts: Account[] = [
    { id: 'pk', householdId: 'h', memberId: 'm', name: '파킹통장', role: 'emergency', bank: '', matchText: '', balance: 1000000, balanceAt: '2026-12-10T00:00:00.000Z', sort: 0, archived: false, createdAt: '' },
    { id: 'toss', householdId: 'h', memberId: 'm', name: '토스', role: 'living', bank: '토스뱅크', matchText: '', balance: 395000, balanceAt: '2026-12-25T01:01:00.000Z', sort: 1, archived: false, createdAt: '' },
  ]

  beforeEach(() => {
    upsert.mockClear()
    vi.mocked((db as unknown as { setBalance: (...a: unknown[]) => Promise<void> }).setBalance).mockClear()
    useStore.setState({ ...snap('처음'), accounts, user, status: 'ready', notice: null })
  })

  it('상태의 잔액과 시각을 바꾸고 db.setBalance 를 같은 시각으로 한 번 부르며 upsert 는 부르지 않는다', () => {
    const before = Date.now()
    useStore.getState().setBalance('pk', 1200000)
    const pk = useStore.getState().accounts!.find((a) => a.id === 'pk')!
    expect(pk.balance).toBe(1200000)
    expect(typeof pk.balanceAt).toBe('string')
    expect(new Date(pk.balanceAt!).toISOString()).toBe(pk.balanceAt)
    expect(Date.parse(pk.balanceAt!)).toBeGreaterThanOrEqual(before - 1000)
    const setBalance = vi.mocked((db as unknown as { setBalance: (...a: unknown[]) => Promise<void> }).setBalance)
    expect(setBalance).toHaveBeenCalledTimes(1)
    expect(setBalance).toHaveBeenCalledWith('pk', 1200000, pk.balanceAt)
    expect(upsert).not.toHaveBeenCalled()
    // 다른 계좌는 그대로
    expect(useStore.getState().accounts!.find((a) => a.id === 'toss')).toEqual(accounts[1])
  })
})

// 5번 묶음 정산 확정. 계약:
// - confirmSettlement(p): settlements 에 { id, householdId, period: 기간 키(예산·PeriodNav 와 같다), memberId: 로그인한 본인, confirmedAt: 지금 ISO } 1행을 put 한다.
//   같은 (period, 본인) 행이 이미 있으면 아무것도 안 한다. 금액은 저장하지 않는다.
// - reopenSettlement(p): 그 기간 본인 행을 del 로 지운다. 다른 기간 행은 그대로.
describe('정산 확정', () => {
  const members: Member[] = [
    { id: 'other', householdId: 'h', name: '짝꿍', kind: 'person', sort: 0, userId: null },
    { id: 'me', householdId: 'h', name: '나', kind: 'person', sort: 1, userId: 'u' },
  ]
  const nov: Settlement = { id: 's-nov', householdId: 'h', period: '2026-11', memberId: 'me', confirmedAt: '2026-12-01T00:00:00.000Z' }
  // 시작일 1: 기간 키와 시작 월이 같다
  const dec = periodByKey('2026-12', 1)
  const s = () => useStore.getState()
  const rows = (period: string) => s().settlements!.filter((x) => x.period === period)

  beforeEach(() => {
    upsert.mockClear()
    vi.mocked(db.remove).mockClear()
    useStore.setState({ ...snap('처음'), members: [members[1]], settlements: [nov], user, status: 'ready', notice: null })
  })

  it('확정하면 본인 member_id 로 1행이 생기고 금액 칸은 없다', () => {
    const before = Date.now()
    s().confirmSettlement(dec)
    const r = rows('2026-12')
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ householdId: 'h', period: '2026-12', memberId: 'me' })
    expect(typeof r[0].id).toBe('string')
    expect(new Date(r[0].confirmedAt).toISOString()).toBe(r[0].confirmedAt)
    expect(Date.parse(r[0].confirmedAt)).toBeGreaterThanOrEqual(before - 1000)
    expect(Object.keys(r[0]).sort()).toEqual(['confirmedAt', 'householdId', 'id', 'memberId', 'period'])
    expect(upsert).toHaveBeenCalledWith('settlements', [r[0]])
  })

  it('두 번 눌러도 1행이고 두 번째는 저장하지 않는다', () => {
    s().confirmSettlement(dec)
    s().confirmSettlement(dec)
    expect(rows('2026-12')).toHaveLength(1)
    expect(upsert).toHaveBeenCalledTimes(1)
  })

  it('다시 열기는 그 기간 행만 지우고 다른 기간 행은 남긴다', () => {
    s().confirmSettlement(dec)
    const id = rows('2026-12')[0].id
    s().reopenSettlement(dec)
    expect(rows('2026-12')).toHaveLength(0)
    expect(s().settlements).toEqual([nov])
    expect(db.remove).toHaveBeenCalledWith('settlements', [id])
  })

  it('구성원이 2명이어도 로그인한 본인 member_id 로만 확정한다', () => {
    useStore.setState({ members })
    s().confirmSettlement(dec)
    expect(rows('2026-12').map((x) => x.memberId)).toEqual(['me'])
  })

  it('시작일 25면 시작 날짜의 연-월이 아니라 예산과 같은 기간 키로 저장하고 다시 열기도 그 키로 지운다', () => {
    // 2026-12-25~2027-01-24 기간: 예산 키와 정산 period 모두 '2027-01'
    const p = periodByKey('2027-01', 25)
    expect(p.start).toBe('2026-12-25')
    s().confirmSettlement(p)
    expect(rows('2027-01')).toHaveLength(1)
    expect(rows('2026-12')).toHaveLength(0)
    s().reopenSettlement(p)
    expect(rows('2027-01')).toHaveLength(0)
    expect(s().settlements).toEqual([nov])
  })
})
