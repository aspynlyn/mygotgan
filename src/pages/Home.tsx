import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Fab, TxSheet, type TxDraft } from '../components/TxSheet'
import { Card, Page, ProgressBar, cx } from '../components/ui'
import { budgetByCategory, budgetByGroup, dailyAllowance, inPeriod, isMySpend, roleOf, spentByCategory } from '../lib/calc'
import { num, won } from '../lib/format'
import { periodLabel, periodOf, periodRangeLabel, today } from '../lib/period'
import { useData } from '../store'

export function Home() {
  const { household, activeCategories, categories, budgets, transactions, multi, columns, accounts } = useData()
  const ctx = { categories, accounts }
  const [draft, setDraft] = useState<TxDraft | null>(null)

  const t = today()
  const period = periodOf(t, household.startDay)
  const a = dailyAllowance(transactions, ctx, budgets, period, t)
  const budgetBy = budgetByCategory(budgets, period.key)
  const spentBy = spentByCategory(transactions, ctx, period)
  const groupBudget = budgetByGroup(budgets, categories, period.key)
  const roles = roleOf(accounts)

  const rows = (key: 'living' | 'fixed') =>
    categories
      .filter((c) => c.groupKey === key)
      .sort((x, y) => x.sort - y.sort)
      .map((c) => ({ c, budget: budgetBy.get(c.id) ?? 0, spent: spentBy.get(c.id) ?? 0 }))
      .filter((r) => r.budget > 0 || r.spent > 0)
  const variable = rows('living')
  const fixed = rows('fixed')
  const fixedSpent = fixed.reduce((s, r) => s + r.spent, 0)

  const periodTx = transactions.filter((x) => inPeriod(x, period))
  const excludedSum = periodTx.filter((x) => x.excluded && isMySpend(x, roles)).reduce((s, x) => s + x.amount, 0)
  const hasBudget = a.budget > 0
  const over = a.todayLeft < 0

  // 사람별 합계(지출만). 사람이 2명 이상일 때만 보인다.
  const byMember = columns.map((m) => ({
    m,
    sum: periodTx
      .filter((x) => x.memberId === m.id && isMySpend(x, roles))
      .reduce((s, x) => s + x.amount, 0),
  }))

  return (
    <Page
      title={household.appName}
      right={
        <span className="num text-[13px] font-medium text-sub">
          {periodLabel(period)} · {periodRangeLabel(period)}
        </span>
      }
    >
      <Card className="text-white" tone={!hasBudget ? 'bg-ink' : over ? 'bg-danger' : 'bg-brand'}>
        <div className="text-[15px] font-semibold opacity-85">오늘 쓸 돈</div>
        {hasBudget ? (
          <>
            <div className="num mt-1 text-[40px] font-extrabold leading-tight" data-testid="today-left">
              {over ? '-' : ''}
              {num(Math.abs(a.todayLeft))}
              <span className="ml-0.5 text-[24px] font-bold">원</span>
            </div>
            <p className="mt-1 text-[14px] opacity-90">
              {over
                ? `오늘 몫보다 ${won(-a.todayLeft)} 더 썼어요.`
                : a.left <= 0
                  ? '이번 달 생활비를 다 썼어요.'
                  : `남은 ${a.daysLeft}일, 하루 ${won(a.perDay)}씩 쓰면 돼요.`}
            </p>
            <dl className="mt-4 grid grid-cols-2 gap-2 text-[13px]">
              <div className="rounded-field bg-white/15 px-3 py-2.5">
                <dt className="opacity-80">오늘 쓴 돈</dt>
                <dd className="num text-[16px] font-bold">{won(a.spentToday)}</dd>
              </div>
              <div className="rounded-field bg-white/15 px-3 py-2.5">
                <dt className="opacity-80">남은 생활비</dt>
                <dd className="num text-[16px] font-bold">{won(a.left)}</dd>
              </div>
            </dl>
          </>
        ) : (
          <>
            <p className="mt-2 text-[18px] font-bold leading-snug">생활비 통장에 돈을 넣거나 생활비 예산을 세우면 하루에 쓸 돈을 알려줄게요.</p>
            <Link to="/budget" className="mt-4 inline-flex h-11 items-center rounded-field bg-white px-4 text-[15px] font-semibold text-ink">
              예산 세우기
            </Link>
          </>
        )}
      </Card>

      <Card>
        <div className="flex items-baseline justify-between">
          <h2 className="text-[17px] font-bold">생활비</h2>
          <span className="num text-[13px] text-sub">
            {num(a.spent)} / {won(a.budget)}
          </span>
        </div>
        <ProgressBar value={a.spent} max={a.budget} className="mt-3 h-3" />
        <ul className="mt-5 flex flex-col gap-4">
          {variable.map(({ c, budget, spent }) => {
            const left = budget - spent
            return (
              <li key={c.id} data-testid={`bar-${c.name}`}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[15px] font-semibold">{c.name}</span>
                  <span className={cx('num text-[14px] font-semibold', budget > 0 && left < 0 ? 'text-danger' : 'text-ink')}>
                    {budget > 0 ? (left < 0 ? `${won(-left)} 넘음` : `${won(left)} 남음`) : won(spent)}
                  </span>
                </div>
                {/* 카테고리 예산이 없으면 생활비에서 차지하는 비중을 보여준다 */}
                <ProgressBar value={spent} max={budget > 0 ? budget : Math.max(a.spent, spent)} className="mt-1.5" />
                <div className="num mt-1 text-[12px] text-sub">
                  {budget > 0 ? `${num(spent)} / ${won(budget)}` : `생활비의 ${a.spent > 0 ? Math.round((spent / a.spent) * 100) : 0}%`}
                </div>
              </li>
            )
          })}
        </ul>
        {!variable.length && <p className="mt-4 text-[14px] text-sub">예산을 세우거나 기록을 남기면 카테고리별로 보여줄게요.</p>}
        {(spentBy.get('') ?? 0) > 0 && (
          <p className="num mt-4 text-[13px] text-sub">종류를 정하지 않은 기록 {won(spentBy.get('') ?? 0)}</p>
        )}
      </Card>

      {(fixed.length > 0 || excludedSum > 0) && (
        <Card>
          {fixed.length > 0 && (
            <>
              <div className="flex items-baseline justify-between">
                <h2 className="text-[17px] font-bold">고정비</h2>
                <span className="num text-[13px] text-sub">
                  {num(fixedSpent)} / {won(groupBudget.fixed)}
                </span>
              </div>
              <ul className="mt-3 flex flex-col gap-2.5">
                {fixed.map(({ c, budget, spent }) => (
                  <li key={c.id} className="flex items-center justify-between text-[15px]">
                    <span>{c.name}</span>
                    <span className="num text-sub">
                      <b className={cx('font-semibold', spent > budget ? 'text-danger' : 'text-ink')}>{num(spent)}</b> / {won(budget)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {excludedSum > 0 && (
            <p className={cx('num flex justify-between text-[14px] text-sub', fixed.length > 0 && 'mt-4 border-t border-line pt-4')}>
              <span>예산에서 뺀 지출</span>
              <b className="font-semibold text-ink">{won(excludedSum)}</b>
            </p>
          )}
          <p className="mt-3 text-[12px] text-faint">고정비와 예산에서 뺀 지출은 "오늘 쓸 돈"에 들어가지 않아요.</p>
        </Card>
      )}

      {multi && (
        <Card>
          <h2 className="text-[17px] font-bold">사람별 쓴 돈</h2>
          <ul className="mt-3 flex flex-col gap-2.5">
            {byMember.map(({ m, sum }) => (
              <li key={m.id} className="flex justify-between text-[15px]">
                <span>{m.name}</span>
                <b className="num font-semibold">{won(sum)}</b>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {activeCategories.length === 0 && (
        <Card>
          <p className="text-[14px] text-sub">카테고리가 없어요. 설정에서 추가해 주세요.</p>
        </Card>
      )}

      <Fab onClick={() => setDraft({})} />
      <TxSheet draft={draft} onClose={() => setDraft(null)} />
    </Page>
  )
}
