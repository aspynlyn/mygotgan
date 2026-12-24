// 알림으로 기록한 직후 단축어가 띄울 한 줄. "오늘 쓸 돈"은 앱 홈과 같은 계산(src/lib/calc.ts)을 쓴다.
import { dailyAllowance, groupOf, isLivingSpend, roleOf } from '../../../src/lib/calc.ts'
import { periodOf } from '../../../src/lib/period.ts'
import type { Account, Budget, Category, Tx } from '../../../src/lib/types.ts'

const won = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`

export interface NoticeInput {
  /** 방금 기록한 거래(transactions 에도 들어 있어야 한다) */
  tx: Tx
  startDay: number
  categories: Category[]
  accounts: Account[]
  budgets: Budget[]
  /** 이번 기간 기록 */
  transactions: Tx[]
  /** 받은 날, 한국 날짜 'YYYY-MM-DD' */
  today: string
}

export function paymentNotice({ tx, startDay, categories, accounts, budgets, transactions, today }: NoticeInput): string {
  const roles = roleOf(accounts)
  const groups = groupOf(categories)
  const cat = categories.find((c) => c.id === tx.categoryId)
  const name = cat?.name ?? ''
  const where = tx.merchant ? `(${tx.merchant})` : ''

  if (tx.kind === 'transfer') {
    const to = accounts.find((a) => a.id === tx.toAccountId)
    return `${won(tx.amount)} ${to ? `${to.name}(으)로 ` : ''}옮긴 돈으로 기록했어요.`
  }
  if (tx.accountId && roles.get(tx.accountId) === 'couple') return `커플통장 ${name || tx.merchant} ${won(tx.amount)} 기록했어요.`

  const head = cat ? `${name} ${won(tx.amount)} 기록했어요.` : `${won(tx.amount)}${where} 기록했어요.`
  const tail = cat ? '' : ' 아직 미분류예요.'
  if (!isLivingSpend(tx, groups, roles) || tx.date !== today) return head + tail

  // accounts 에는 이 알림에서 읽은 잔액이 들어 있다(withAlertBalance). 앱 홈과 같은 계산이다.
  const a = dailyAllowance(transactions, { categories, accounts }, budgets, periodOf(today, startDay), today)
  if (a.state !== 'active' || (a.mode === 'budget' && a.budget <= 0)) return head + tail
  const left = a.todayLeft >= 0 ? ` 오늘 쓸 돈 ${won(a.todayLeft)} 남았어요.` : ` 오늘 쓸 돈보다 ${won(-a.todayLeft)} 더 썼어요.`
  return head + left + tail
}
