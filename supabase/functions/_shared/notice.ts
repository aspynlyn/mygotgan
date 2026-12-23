// 알림으로 기록한 직후 단축어가 띄울 한 줄. "오늘 쓸 돈"은 앱 홈과 같은 계산(src/lib/calc.ts)을 쓴다.
import { dailyAllowance } from '../../../src/lib/calc.ts'
import { periodOf } from '../../../src/lib/period.ts'
import type { Budget, Category, Tx } from '../../../src/lib/types.ts'

const won = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`

export interface NoticeInput {
  tx: Pick<Tx, 'amount' | 'memo' | 'categoryId' | 'date'>
  startDay: number
  categories: Pick<Category, 'id' | 'name' | 'groupKey'>[]
  budgets: Budget[]
  /** 이번 기록을 포함한 기간 안의 기록 */
  transactions: Tx[]
  /** 받은 날, 한국 날짜 'YYYY-MM-DD' */
  today: string
}

export function paymentNotice({ tx, startDay, categories, budgets, transactions, today }: NoticeInput): string {
  const cat = categories.find((c) => c.id === tx.categoryId)
  if (!cat) return `${won(tx.amount)}${tx.memo ? `(${tx.memo})` : ''} 기록했어요. 아직 미분류예요.`
  const head = `${cat.name} ${won(tx.amount)} 기록했어요.`
  if (cat.groupKey !== 'variable' || tx.date !== today) return head

  const a = dailyAllowance(transactions, categories as Category[], budgets, periodOf(today, startDay), today)
  if (a.state !== 'active' || a.budget <= 0) return head
  return a.todayLeft >= 0
    ? `${head} 오늘 쓸 돈 ${won(a.todayLeft)} 남았어요.`
    : `${head} 오늘 쓸 돈보다 ${won(-a.todayLeft)} 더 썼어요.`
}
