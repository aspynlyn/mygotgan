import { describe, expect, it } from 'vitest'
import { depositReviewMessage, pushUrl } from './push'

describe('pushUrl: 알림을 누르면 열 곳', () => {
  it('미분류 카드 결제는 확인함', () => expect(pushUrl({ review: false, expense: true, categorized: false, inCouple: false })).toBe('/#/records?inbox=1'))
  it('확인 필요 출금은 확인함', () => expect(pushUrl({ review: true, expense: true, categorized: false, inCouple: false })).toBe('/#/records?inbox=1'))
  it('분류된 결제는 홈', () => expect(pushUrl({ review: false, expense: true, categorized: true, inCouple: false })).toBe('/'))
  it('커플통장 안 지출은 확인함에 없어서 홈', () => expect(pushUrl({ review: false, expense: true, categorized: false, inCouple: true })).toBe('/'))
  it('수입·이동은 홈', () => expect(pushUrl({ review: false, expense: false, categorized: false, inCouple: false })).toBe('/'))
})

describe('depositReviewMessage', () => {
  it('금액과 보낸 사람', () => expect(depositReviewMessage(30000, '홍길동')).toBe('30,000원 입금(홍길동) 확인함에 넣었어요.'))
  it('보낸 사람이 없으면 괄호 없이', () => expect(depositReviewMessage(100, ' ')).toBe('100원 입금 확인함에 넣었어요.'))
})
