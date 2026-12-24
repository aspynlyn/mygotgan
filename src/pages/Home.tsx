import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Fab, TxSheet, type TxDraft } from '../components/TxSheet'
import { Card, Page, ProgressBar, cx } from '../components/ui'
import { budgetByCategory, budgetByGroup, dailyAllowance, inPeriod, isMySpend, livingAnalysis, netAmounts, roleOf, spentByCategory } from '../lib/calc'
import { allowanceReason, balanceBasisLabel, num, todayMessage, won } from '../lib/format'
import { periodLabel, periodOf, periodRangeLabel, today, type Range } from '../lib/period'
import { useData } from '../store'

export function Home() {
  const { household, activeCategories, categories, budgets, transactions, multi, columns, accounts } = useData()
  const ctx = { categories, accounts }
  const [draft, setDraft] = useState<TxDraft | null>(null)

  const t = today()
  const period = periodOf(t, household.startDay)
  const a = dailyAllowance(transactions, ctx, budgets, period, t)
  const budgetBy = budgetByCategory(budgets, period.key)
  const spentBy = spentByCategory(transactions, ctx, period, t)
  const groupBudget = budgetByGroup(budgets, categories, period.key)
  const roles = roleOf(accounts)

  const rows = (key: 'living' | 'fixed') =>
    categories
      .filter((c) => c.groupKey === key)
      .sort((x, y) => x.sort - y.sort)
      .map((c) => ({ c, budget: budgetBy.get(c.id) ?? 0, spent: spentBy.get(c.id) ?? 0 }))
      .filter((r) => r.budget > 0 || r.spent > 0)
  const fixed = rows('fixed')
  const fixedSpent = fixed.reduce((s, r) => s + r.spent, 0)

  // 합계는 기간 시작~오늘까지만 센다(미리 적은 뒤 날짜 기록과 아직 안 받은 더치페이는 빼고)
  const net = netAmounts(transactions, t)
  const periodTx = transactions.filter((x) => inPeriod(x, period) && x.date <= t)
  const excludedSum = periodTx.filter((x) => x.excluded && isMySpend(x, roles)).reduce((s, x) => s + net(x), 0)
  const hasBudget = a.mode === 'balance' || a.budget > 0

  // 생활비 분석: 카테고리 비중과 지난달 같은 날까지 대비. 예산만 있고 아직 안 쓴 카테고리는 뒤에 붙인다.
  const an = livingAnalysis(transactions, ctx, period, t)
  const nameOf = (id: string) => (id ? (categories.find((c) => c.id === id)?.name ?? '미분류') : '미분류')
  const catRows = [
    ...an.categories,
    ...categories
      .filter((c) => c.groupKey === 'living' && (budgetBy.get(c.id) ?? 0) > 0 && !an.categories.some((r) => r.key === c.id))
      .sort((x, y) => x.sort - y.sort)
      .map((c) => ({ key: c.id, amount: 0, prev: 0, share: 0 })),
  ]
  const diff = an.total - an.prevTotal
  const over = a.todayLeft < 0
  // 잔액을 안 쓰고 예산으로 계산했으면 이유를 짧게 알린다
  const reasonText = allowanceReason(a)
  const livingNames = accounts.filter((x) => x.role === 'living' && !x.archived).map((x) => x.name)
  // 잔액은 있는데 못 쓰는 경우 통장에 돈을 넣으라는 안내는 맞지 않는다
  const hasBalance = a.reason !== 'no-account' && a.reason !== 'no-balance'

  // 사람별 합계(지출만). 사람이 2명 이상일 때만 보인다.
  const byMember = columns.map((m) => ({
    m,
    sum: periodTx
      .filter((x) => x.memberId === m.id && isMySpend(x, roles))
      .reduce((s, x) => s + net(x), 0),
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
              {todayMessage(a)}
            </p>
            <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-white/20 pt-3 text-[13px]">
              <div>
                <dt className="opacity-80">생활비 남은 돈</dt>
                <dd className="num text-[17px] font-bold" data-testid="living-left">
                  {won(a.left)}
                </dd>
                <dd className="num mt-0.5 text-[12px] opacity-75">
                  {a.mode === 'balance' && a.balanceAt ? balanceBasisLabel(livingNames, a.balanceAt, t) : '예산에서 쓴 돈을 뺀 값'}
                </dd>
              </div>
              <div>
                <dt className="opacity-80">오늘 쓴 돈</dt>
                <dd className="num text-[17px] font-bold">{won(a.spentToday)}</dd>
              </div>
            </dl>
          </>
        ) : (
          <>
            <p className="mt-2 text-[18px] font-bold leading-snug">
              {hasBalance ? '생활비 예산을 세우면 하루에 쓸 돈을 알려줄게요.' : '생활비 통장에 돈을 넣거나 생활비 예산을 세우면 하루에 쓸 돈을 알려줄게요.'}
            </p>
            <Link to="/budget" className="mt-4 inline-flex h-11 items-center rounded-field bg-white px-4 text-[15px] font-semibold text-ink">
              예산 세우기
            </Link>
          </>
        )}
        {reasonText && (
          <p className="mt-3 text-[12px] opacity-80" data-testid="balance-reason">
            {reasonText}
          </p>
        )}
      </Card>

      <Card>
        <div className="flex items-baseline justify-between">
          <h2 className="text-[17px] font-bold">생활비</h2>
          <span className="num text-[15px] font-bold" data-testid="living-total">
            {won(an.total)}
          </span>
        </div>
        {/* 지난달 기록이 없으면 비교할 데이터가 없어 비교 문장과 증감을 숨긴다 */}
        {an.hasPrev && (an.total > 0 || an.prevTotal > 0) && (
          <p className="num mt-1 text-[13px] text-sub">
            {diff === 0
              ? '지난달 같은 날까지와 같아요.'
              : `지난달 같은 날까지보다 ${won(Math.abs(diff))} ${diff > 0 ? '더' : '덜'} 썼어요.`}
            <span className="ml-1.5 text-faint">{rangeLabel(an.prev)}</span>
          </p>
        )}
        <ul className="mt-5 flex flex-col gap-4">
          {catRows.map(({ key, amount, prev, share }) => {
            const name = nameOf(key)
            const budget = key ? (budgetBy.get(key) ?? 0) : 0
            const left = budget - amount
            const change = amount - prev
            return (
              <li key={key || 'none'} data-testid={`bar-${name}`}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className={cx('text-[15px] font-semibold', !key && 'text-sub')}>{name}</span>
                  <span className="num flex items-baseline gap-2">
                    <span className={cx('text-[14px] font-semibold', budget > 0 && left < 0 ? 'text-danger' : 'text-ink')}>{won(amount)}</span>
                    <span className="w-9 text-right text-[12px] text-sub">{share}%</span>
                  </span>
                </div>
                {/* 카테고리 예산이 있으면 예산 대비 진행, 없으면 생활비에서 차지하는 비중 */}
                <ProgressBar value={amount} max={budget > 0 ? budget : Math.max(an.total, amount)} className="mt-1.5" />
                <div className="num mt-1 flex justify-between text-[12px] text-sub">
                  <span>{budget > 0 ? (left < 0 ? `${won(-left)} 넘음 · 예산 ${won(budget)}` : `${won(left)} 남음 · 예산 ${won(budget)}`) : ''}</span>
                  {an.hasPrev && change !== 0 && (
                    <span className={change > 0 ? 'text-danger' : 'text-good'}>
                      {change > 0 ? '+' : '-'}
                      {num(Math.abs(change))}
                    </span>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
        {!catRows.length && <p className="mt-4 text-[14px] text-sub">예산을 세우거나 기록을 남기면 카테고리별로 보여줄게요.</p>}

        {an.merchants.length > 0 && (
          <div className="mt-5 border-t border-line pt-4">
            <h3 className="text-[15px] font-bold">많이 쓴 가게</h3>
            <ol className="mt-2.5 flex flex-col gap-2.5">
              {an.merchants.slice(0, 5).map((m, i) => (
                <li key={m.merchant || 'none'} className="flex items-baseline gap-3 text-[15px]" data-testid="merchant-rank">
                  <span className="num w-3 shrink-0 text-[13px] font-semibold text-faint">{i + 1}</span>
                  <span className={cx('min-w-0 flex-1 truncate', !m.merchant && 'text-sub')}>{m.merchant || '가게 없음'}</span>
                  <span className="num shrink-0 text-[13px] text-sub">{m.count}건</span>
                  <b className="num w-[88px] shrink-0 text-right font-semibold">{won(m.amount)}</b>
                </li>
              ))}
            </ol>
          </div>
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
          <p className="mt-3 text-[12px] text-faint">
            {a.mode === 'balance'
              ? '생활비 계좌에서 낸 고정비와 예산에서 뺀 지출은 잔액에서 빠져서 "오늘 쓸 돈"도 줄어요.'
              : '고정비와 예산에서 뺀 지출은 "오늘 쓸 돈"에 들어가지 않아요.'}
          </p>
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

/** 범위 라벨 "11.1~11.24" */
function rangeLabel(r: Range): string {
  const f = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`
  return `${f(r.start)}~${f(r.end)}`
}
