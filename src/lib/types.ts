export type GroupKey = 'income' | 'living' | 'fixed' | 'couple' | 'irregular'
export type TxKind = 'expense' | 'income' | 'transfer'
export type AccountRole = 'salary' | 'living' | 'couple' | 'emergency' | 'saving' | 'invest' | 'other'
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

/** 내 계좌. 거래는 계좌에 붙고, 계좌 역할로 생활비·커플·저축을 가른다. */
export interface Account {
  id: string
  householdId: string
  memberId: string
  name: string
  role: AccountRole
  /** 알림에서 은행을 알아보는 이름(농협, 토스뱅크) */
  bank: string
  /** 같은 은행 안에서 계좌를 가르는 글(카드 이름, 모임통장 이름 등). 비어 있으면 그 은행의 기본 계좌 */
  matchText: string
  /** 알림에 찍힌 잔액 또는 직접 넣은 잔액 */
  balance: number | null
  balanceAt: string | null
  sort: number
  archived: boolean
  createdAt: string
}

/** 예산 한 칸: 카테고리 예산 또는 계좌 예산(생활비 직접 정하기, 저축 계획) 중 하나 */
export interface Budget {
  id: string
  householdId: string
  /** 예산 기간 키. 'YYYY-MM' (lib/period.ts 참고) */
  period: string
  categoryId: string | null
  accountId: string | null
  memberId: string
  amount: number
}

export interface Tx {
  id: string
  householdId: string
  /** 'YYYY-MM-DD' */
  date: string
  /** 지출 / 수입 / 내 계좌끼리 이동 */
  kind: TxKind
  /** 돈이 나간 계좌(수입이면 들어온 계좌) */
  accountId: string | null
  /** 이동한 곳. 이동, 커플통장 입금에 쓴다 */
  toAccountId: string | null
  categoryId: string | null
  /** 늘 양수 */
  amount: number
  /** 가게. 알림에서 채우고 대표 이름으로 정리한다. 분류 규칙과 가게 순위가 본다 */
  merchant: string
  /** 결제 취소 시각. 값이 있으면 합계에서 뺀다 */
  canceledAt: string | null
  /** 더치페이로 받은 돈이면 줄여 주는 지출 id */
  offsetOf: string | null
  /** 확인 필요 */
  review: boolean
  /** 누가 */
  memberId: string
  payMethod: PayMethod
  /** 누구 카드 */
  payMemberId: string | null
  /** 내가 쓰는 메모 */
  memo: string
  /** manual: 손 입력. notification: 단축어로 받은 알림. */
  source: string
  raw: string | null
  /** 예산 제외 */
  excluded: boolean
  createdAt: string
}

/** 자동 분류 규칙: 가게·받는 곳에 keyword 가 들어가면 카테고리로 / 내 계좌로 이동 / 무시 */
export interface Rule {
  id: string
  householdId: string
  keyword: string
  action: 'category' | 'transfer' | 'ignore'
  categoryId: string | null
  toAccountId: string | null
  createdAt: string
}

export interface Settlement {
  id: string
  householdId: string
  period: string
  memberId: string
  confirmedAt: string
}

export interface Snapshot {
  household: Household
  members: Member[]
  categories: Category[]
  budgets: Budget[]
  transactions: Tx[]
  rules: Rule[]
  accounts: Account[]
  settlements: Settlement[]
}

export interface Tables {
  members: Member
  categories: Category
  budgets: Budget
  transactions: Tx
  rules: Rule
  accounts: Account
  settlements: Settlement
}
export type TableName = keyof Tables

export interface AuthUser {
  id: string
  name: string
}

export const GROUPS: { key: GroupKey; label: string }[] = [
  { key: 'living', label: '생활비' },
  { key: 'fixed', label: '고정비' },
  { key: 'couple', label: '커플' },
  { key: 'irregular', label: '비정기' },
  { key: 'income', label: '수입' },
]
/** 지출 묶음(수입 빼고) */
export const SPEND_GROUPS: GroupKey[] = ['living', 'fixed', 'couple', 'irregular']

export const ROLES: { key: AccountRole; label: string; hint: string }[] = [
  { key: 'salary', label: '월급', hint: '월급이 들어오고 고정비가 나가는 통장' },
  { key: 'living', label: '생활비', hint: '평소에 쓰는 돈. 오늘 쓸 돈은 이 계좌로 계산해요' },
  { key: 'couple', label: '커플', hint: '넣을 때 내 지출로 잡고, 안에서 쓴 돈은 따로 봐요' },
  { key: 'emergency', label: '비상금', hint: '여기로 옮긴 돈은 저축으로 쳐요' },
  { key: 'saving', label: '적금', hint: '여기로 옮긴 돈은 저축으로 쳐요' },
  { key: 'invest', label: '투자', hint: '여기로 옮긴 돈은 투자로 쳐요' },
  { key: 'other', label: '기타', hint: '' },
]
export const ROLE_LABEL = Object.fromEntries(ROLES.map((r) => [r.key, r.label])) as Record<AccountRole, string>
/** 이 역할의 계좌로 옮긴 돈은 저축·투자로 센다 */
export const SAVING_ROLES: AccountRole[] = ['emergency', 'saving', 'invest']
export const GROUP_LABEL = Object.fromEntries(GROUPS.map((g) => [g.key, g.label])) as Record<GroupKey, string>
export const PAY_LABEL: Record<PayMethod, string> = { card: '카드', cash: '현금', transfer: '이체' }
