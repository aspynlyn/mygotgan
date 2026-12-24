// Supabase 조회는 한 번에 1,000건까지만 준다. range 로 나눠 끝까지 받는다.
// 서버(collect)도 같은 함수를 쓴다.

export const PAGE_SIZE = 1000

/** 행의 id. id 가 없는 값(숫자 등)은 그 값 자체로 본다. */
const idOf = (row: unknown): unknown => (row !== null && typeof row === 'object' && 'id' in row ? (row as { id: unknown }).id : row)

/**
 * page(from, to)를 from=0 부터 size 씩(양 끝 포함) 불러 전부 모은다.
 * 받은 행이 size 보다 적으면 멈춘다. 에러가 나면 일부만 돌려주지 않고 던진다.
 * 쪽을 나눠 받는 동안 순서가 바뀌지 않게 page 쪽에서 order 를 정해 두어야 한다.
 * 받는 사이 새 행이 들어와 한 칸씩 밀리면 앞 쪽의 행이 다음 쪽에 또 오므로, 같은 id 는 한 번만 넣는다.
 */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  size = PAGE_SIZE,
): Promise<T[]> {
  const out: T[] = []
  const seen = new Set<unknown>()
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1)
    if (error) throw error
    const rows = data ?? []
    for (const r of rows) {
      const id = idOf(r)
      if (seen.has(id)) continue
      seen.add(id)
      out.push(r)
    }
    if (rows.length < size) return out
  }
}
