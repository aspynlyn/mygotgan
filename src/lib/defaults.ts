import { uid } from './format'
import type { Budget, Category, GroupKey } from './types'

// 아직 정해지지 않은 값들. 전부 설정 화면에서 바꿀 수 있다.
export const DEFAULT_APP_NAME = '내 가계부'
export const DEFAULT_START_DAY = 1

/** 이름 뒤 숫자는 임시 예산 금액(원). 없으면 0 */
const DEFAULT_CATEGORIES: Record<GroupKey, [string, number?][]> = {
  income: [['주수입', 3000000], ['부수입'], ['투자수익'], ['지원금'], ['용돈·선물'], ['기타']],
  saving: [['주택청약'], ['예금'], ['적금', 500000], ['연금'], ['목적저금'], ['기타']],
  invest: [['주식', 200000], ['부동산'], ['코인'], ['기타']],
  fixed: [['주거', 600000], ['통신', 70000], ['보험', 100000], ['구독', 30000], ['용돈'], ['기타']],
  variable: [
    ['식비', 400000],
    ['배달', 100000],
    ['카페', 80000],
    ['생활용품', 100000],
    ['건강', 50000],
    ['꾸밈', 100000],
    ['자기계발'],
    ['문화생활', 100000],
    ['자동차', 100000],
    ['여행'],
    ['경조사'],
    ['세금'],
    ['육아'],
    ['반려동물'],
    ['기타', 70000],
  ],
}

export function seed(householdId: string, memberId: string, period: string) {
  const categories: Category[] = []
  const budgets: Budget[] = []
  for (const [groupKey, list] of Object.entries(DEFAULT_CATEGORIES) as [GroupKey, [string, number?][]][]) {
    list.forEach(([name, amount], i) => {
      const c: Category = { id: uid(), householdId, groupKey, name, sort: i, archived: false }
      categories.push(c)
      if (amount) budgets.push({ id: uid(), householdId, period, categoryId: c.id, memberId, amount })
    })
  }
  return { categories, budgets }
}
