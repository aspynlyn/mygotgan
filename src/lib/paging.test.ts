import { describe, expect, it } from 'vitest'
import { fetchAll, PAGE_SIZE } from './paging'

// #17 Supabase 조회는 한 번에 1,000건까지만 준다. range 로 끝까지 나눠 받는다.
// 계약: fetchAll(page, size = PAGE_SIZE) 는 page(from, to) 를 from=0 부터 size 씩 부르고(양 끝 포함),
// 받은 행이 size 보다 적으면 멈춘다. error 가 있으면 그 error 를 던진다.
type Res<T> = { data: T[] | null; error: unknown }
const fake = (total: number) => {
  const calls: [number, number][] = []
  const page = async (from: number, to: number): Promise<Res<number>> => {
    calls.push([from, to])
    const rows: number[] = []
    for (let i = from; i <= Math.min(to, total - 1); i++) rows.push(i)
    return { data: rows, error: null }
  }
  return { calls, page }
}

describe('fetchAll', () => {
  it('한 쪽 크기는 1,000', () => {
    expect(PAGE_SIZE).toBe(1000)
  })
  it('2,500건이면 세 번 나눠 받아 전부 돌려준다', async () => {
    const f = fake(2500)
    const rows = await fetchAll(f.page)
    expect(rows).toHaveLength(2500)
    expect(rows[0]).toBe(0)
    expect(rows[2499]).toBe(2499)
    expect(f.calls).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ])
  })
  it('딱 1,000건이면 다음 쪽이 비어 있는 것을 보고 멈춘다', async () => {
    const f = fake(1000)
    expect(await fetchAll(f.page)).toHaveLength(1000)
    expect(f.calls).toEqual([
      [0, 999],
      [1000, 1999],
    ])
  })
  it('없으면 빈 배열, data 가 null 이어도 빈 배열', async () => {
    expect(await fetchAll(fake(0).page)).toEqual([])
    expect(await fetchAll(async () => ({ data: null, error: null }))).toEqual([])
  })
  it('쪽 크기를 바꿀 수 있다', async () => {
    const f = fake(5)
    expect(await fetchAll(f.page, 2)).toEqual([0, 1, 2, 3, 4])
    expect(f.calls).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
    ])
  })
  it('에러가 나면 던진다(조용히 일부만 돌려주지 않는다)', async () => {
    const err = new Error('boom')
    let n = 0
    const page = async (from: number, to: number): Promise<Res<number>> => {
      n++
      return n === 1 ? { data: Array.from({ length: to - from + 1 }, (_, i) => from + i), error: null } : { data: null, error: err }
    }
    await expect(fetchAll(page)).rejects.toBe(err)
  })
  it('쪽 사이에 행이 밀려 같은 id 가 또 오면 한 번만 넣는다', async () => {
    // 첫 쪽을 받은 뒤 앞쪽에 새 행이 끼어 b 가 다음 쪽 첫 행으로 또 온다
    const pages: Res<{ id: string }>[] = [
      { data: [{ id: 'a' }, { id: 'b' }], error: null },
      { data: [{ id: 'b' }, { id: 'c' }], error: null },
      { data: [{ id: 'd' }], error: null },
    ]
    let n = 0
    const rows = await fetchAll(async () => pages[n++], 2)
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(n).toBe(3)
  })
})
