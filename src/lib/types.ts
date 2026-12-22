export type GroupKey = 'income' | 'saving' | 'invest' | 'fixed' | 'variable'
export type PayMethod = 'card' | 'cash' | 'transfer'
export type MemberKind = 'person' | 'shared'

export interface Household {
  id: string
  appName: string
  /** 예산 기간이 시작하는 날(월급날). 1~28 */
  startDay: number
  createdAt: string
}

export interface Member {
  id: string
  householdId: string
  name: string
  /** shared 는 "공동". 사람이 2명 이상이 될 때 만들어진다. */
  kind: MemberKind
  sort: number
  /** 로그인 계정과 연결된 구성원만 값이 있다. */
  userId: string | null
}

export interface Category {
  id: string
  householdId: string
  groupKey: GroupKey
  name: string
  sort: number
  archived: boolean
}

export interface Budget {
  id: string
  householdId: string
  /** 예산 기간 키. 'YYYY-MM' (lib/period.ts 참고) */
  period: string
  categoryId: string
  memberId: string
  amount: number
}

export interface Tx {
  id: string
  householdId: string
  /** 'YYYY-MM-DD' */
  date: string
  categoryId: string | null
  amount: number
  /** 누가 */
  memberId: string
  payMethod: PayMethod
  /** 누구 카드 */
  payMemberId: string | null
  memo: string
  /** manual: 손 입력. notification: 단축어로 받은 알림. */
  source: string
  raw: string | null
  /** 예산 제외 */
  excluded: boolean
  createdAt: string
}

/** 자동 분류 규칙: 메모(가맹점·받는 사람)에 keyword 가 들어가면 categoryId 로 분류한다. */
export interface Rule {
  id: string
  householdId: string
  keyword: string
  categoryId: string
  createdAt: string
}

export interface Snapshot {
  household: Household
  members: Member[]
  categories: Category[]
  budgets: Budget[]
  transactions: Tx[]
  rules: Rule[]
}

export interface Tables {
  members: Member
  categories: Category
  budgets: Budget
  transactions: Tx
  rules: Rule
}
export type TableName = keyof Tables

export interface AuthUser {
  id: string
  name: string
}

export const GROUPS: { key: GroupKey; label: string }[] = [
  { key: 'income', label: '수입' },
  { key: 'saving', label: '저축' },
  { key: 'invest', label: '투자' },
  { key: 'fixed', label: '고정지출' },
  { key: 'variable', label: '변동지출' },
]
export const GROUP_LABEL = Object.fromEntries(GROUPS.map((g) => [g.key, g.label])) as Record<GroupKey, string>
export const PAY_LABEL: Record<PayMethod, string> = { card: '카드', cash: '현금', transfer: '이체' }
