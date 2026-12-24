import { uid } from './format'
import type { Account, AccountRole, Category, GroupKey } from './types'

export const DEFAULT_APP_NAME = '마이곳간'
export const DEFAULT_START_DAY = 1

/** 기본 카테고리. DB 의 private.seed_categories(0004_accounts.sql)와 같게 둔다. */
const DEFAULT_CATEGORIES: Record<GroupKey, string[]> = {
  living: ['식비', '카페·간식', '쇼핑', '교통', '생활', '여가', '기타'],
  fixed: ['주거', '통신', '보험', '구독', '기타'],
  couple: ['커플통장'],
  irregular: ['경조사', '여행', '세금', '큰 지출'],
  income: ['월급', '부수입', '기타'],
}

export function seedCategories(householdId: string): Category[] {
  return (Object.entries(DEFAULT_CATEGORIES) as [GroupKey, string[]][]).flatMap(([groupKey, names]) =>
    names.map((name, sort) => ({ id: uid(), householdId, groupKey, name, sort, archived: false })),
  )
}

/** 설정의 "기본 계좌 만들기": 월급·생활비·커플·비상금 계좌 */
export const PRESET_ACCOUNTS: { name: string; role: AccountRole; bank: string }[] = [
  { name: '농협 월급통장', role: 'salary', bank: '농협' },
  { name: '토스 생활비통장', role: 'living', bank: '토스뱅크' },
  { name: '커플통장', role: 'couple', bank: '토스뱅크' },
  { name: '파킹통장', role: 'emergency', bank: '' },
]

export function newAccount(householdId: string, memberId: string, a: { name: string; role: AccountRole; bank: string; matchText?: string }, sort: number): Account {
  return {
    id: uid(),
    householdId,
    memberId,
    name: a.name,
    role: a.role,
    bank: a.bank,
    matchText: a.matchText ?? '',
    balance: null,
    balanceAt: null,
    sort,
    archived: false,
    createdAt: new Date().toISOString(),
  }
}
