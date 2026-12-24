import { afterEach, describe, expect, it } from 'vitest'
import { today } from './period'

// #9 앱의 오늘 날짜는 기기 시간대와 상관없이 한국 날짜(UTC+9). 서버 collect 와 같은 기준이다.
// Node 는 TZ 를 바꾸면 바로 반영한다. @types/node 없이 쓰려고 globalThis 로 꺼낸다.
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env

describe('today(): 한국 날짜', () => {
  const tz = env.TZ
  afterEach(() => {
    if (tz === undefined) delete env.TZ
    else env.TZ = tz
  })

  for (const zone of ['Asia/Seoul', 'UTC', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
    it(`기기 시간대가 ${zone} 여도 한국 날짜`, () => {
      env.TZ = zone
      expect(today(new Date('2026-12-24T14:59:00Z'))).toBe('2026-12-24') // 한국 12-24 23:59
      expect(today(new Date('2026-12-24T15:00:00Z'))).toBe('2026-12-25') // 한국 12-25 00:00
      expect(today(new Date('2026-12-31T16:00:00Z'))).toBe('2027-01-01') // 한국 1-1 01:00
    })
  }
})
