import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PeriodNav } from '../components/PeriodNav'
import { InboxSheet } from '../components/InboxSheet'
import { Fab, TxSheet, type TxDraft } from '../components/TxSheet'
import { Card, Empty, Page, Segmented, cx } from '../components/ui'
import { countedUntil, dailyAllowance, groupOf, inInbox, inPeriod, isMySpend, netAmounts, roleOf, spentByDate } from '../lib/calc'
import { shortWon, won } from '../lib/format'
import { dateLabel, daysIn, periodByKey, periodOf, today, weekday } from '../lib/period'
import { GROUP_LABEL, PAY_LABEL } from '../lib/types'
import { useData } from '../store'

export function Records() {
  const { household, categories, budgets, transactions, multi, members, columns, accounts } = useData()
  const ctx = { categories, accounts }
  const roles = roleOf(accounts)
  const accName = new Map(accounts.map((a) => [a.id, a.name]))
  const t = today()
  const currentKey = periodOf(t, household.startDay).key
  const [key, setKey] = useState(currentKey)
  const [view, setView] = useState<'list' | 'calendar'>('list')
  const [day, setDay] = useState<string | null>(null)
  const [who, setWho] = useState<string | null>(null)
  const [draft, setDraft] = useState<TxDraft | null>(null)
  const [inboxOpen, setInboxOpen] = useState(false)
  // 결제 알림(웹 푸시)을 누르면 #/records?inbox=1 로 와서 확인함을 바로 연다
  const [params, setParams] = useSearchParams()
  useEffect(() => {
    if (params.get('inbox') !== '1') return
    setInboxOpen(true)
    setParams({}, { replace: true })
  }, [params, setParams])

  const period = periodByKey(key, household.startDay)
  const a = dailyAllowance(transactions, ctx, budgets, period, t)
  const g = useMemo(() => groupOf(categories), [categories])
  const catName = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories])
  const memberName = useMemo(() => new Map(members.map((m) => [m.id, m.name])), [members])

  // 합계와 달력은 기간 끝과 오늘 중 이른 날까지만 센다. 뒤 날짜로 미리 적은 기록은 목록에만 보인다.
  const asOf = countedUntil(period, t)
  const net = netAmounts(transactions, asOf)
  const memberTx = transactions.filter((x) => !multi || !who || x.memberId === who)
  const periodTx = memberTx.filter((x) => inPeriod(x, period))
  const totalSpent = periodTx.filter((x) => x.date <= asOf && isMySpend(x, roles)).reduce((s, x) => s + net(x), 0)
  const byDate = spentByDate(memberTx, ctx, period, t)

  // 확인함은 기간과 상관없이 전체 기록에서 센다
  const inboxCount = transactions.filter((x) => inInbox(x, roles)).length
  const shown = periodTx
    .filter((x) => view === 'list' || !day || x.date === day)
    .sort((x, y) => (x.date === y.date ? y.createdAt.localeCompare(x.createdAt) : y.date.localeCompare(x.date)))
  const dates = [...new Set(shown.map((x) => x.date))]

  const days = daysIn(period)
  const lead = weekday(period.start)

  return (
    <Page title="소비 기록">
      <PeriodNav
        period={period}
        isCurrent={key === currentKey}
        onChange={(k) => {
          setKey(k)
          setDay(null)
        }}
      />

      <Card>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <div className="text-[13px] text-sub">쓴 돈</div>
            <div className="num text-[22px] font-semibold" data-testid="total-spent">
              {won(totalSpent)}
            </div>
          </div>
          <div>
            <div className="text-[13px] text-sub">남은 생활비</div>
            <div className={cx('num text-[22px] font-semibold', a.left < 0 && 'text-danger')}>{won(a.left)}</div>
          </div>
        </div>
        {a.state === 'active' && a.budget > 0 && (
          <p className="mt-3 rounded-field bg-brand-soft px-4 py-2.5 text-[14px] font-medium text-brand">
            {a.left > 0 ? `남은 ${a.daysLeft}일, 하루 ${won(a.perDay)}씩 쓰면 돼요.` : '이번 달 생활비를 다 썼어요.'}
          </p>
        )}
      </Card>

      {multi && (
        <div className="-mx-4 flex gap-2 overflow-x-auto overscroll-x-contain px-4">
          {[{ id: null as string | null, name: '모두' }, ...columns].map((m) => (
            <button
              key={m.id ?? 'all'}
              onClick={() => setWho(m.id)}
              aria-pressed={who === m.id}
              className={cx('h-9 shrink-0 rounded-full px-4 text-[14px] font-semibold', who === m.id ? 'bg-ink text-white' : 'bg-card text-sub')}
            >
              {m.name}
            </button>
          ))}
        </div>
      )}

      <Segmented
        value={view}
        onChange={setView}
        options={[
          { value: 'list', label: '목록' },
          { value: 'calendar', label: '달력' },
        ]}
      />

      {inboxCount > 0 && (
        <button
          onClick={() => setInboxOpen(true)}
          className="flex h-12 items-center justify-between rounded-field bg-card px-4 text-[15px] font-semibold text-ink"
        >
          <span>확인할 기록 {inboxCount}건</span>
          <span className="text-[13px] text-sub">하나씩 처리하기</span>
        </button>
      )}

      {view === 'calendar' && (
        <Card className="px-3">
          <div className="grid grid-cols-7 text-center text-[12px] font-medium text-sub">
            {[...'일월화수목금토'].map((d) => (
              <div key={d} className="pb-2">
                {d}
              </div>
            ))}
            {Array.from({ length: lead }, (_, i) => (
              <div key={`lead${i}`} />
            ))}
            {days.map((d) => {
              const spent = byDate.get(d) ?? 0
              const dd = Number(d.slice(8))
              return (
                <button
                  key={d}
                  onClick={() => setDay(day === d ? null : d)}
                  aria-pressed={day === d}
                  aria-label={`${dateLabel(d)} ${spent ? won(spent) : d <= t ? '무지출' : ''}`}
                  className={cx('flex h-14 flex-col items-center justify-start rounded-xl pt-1.5', day === d && 'bg-brand-soft')}
                >
                  <span
                    className={cx(
                      'num grid h-6 min-w-6 place-items-center rounded-full px-1 text-[13px] font-semibold',
                      d === t ? 'bg-brand text-white' : 'text-ink',
                    )}
                  >
                    {dd === 1 || d === period.start ? `${Number(d.slice(5, 7))}.${dd}` : dd}
                  </span>
                  {spent > 0 ? (
                    <span className="num mt-0.5 text-[11px] font-medium text-danger">{shortWon(spent)}</span>
                  ) : d <= t ? (
                    <span className="mt-1.5 size-1.5 rounded-full bg-good" title="무지출" />
                  ) : null}
                </button>
              )
            })}
          </div>
          <p className="mt-2 flex items-center justify-center gap-1.5 text-[12px] text-sub">
            <span className="size-1.5 rounded-full bg-good" /> 한 푼도 안 쓴 날
          </p>
        </Card>
      )}

      {view === 'calendar' && day && (
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[15px] font-semibold">{dateLabel(day)}</h2>
          <button onClick={() => setDraft({ date: day })} className="h-9 rounded-full bg-brand-soft px-3.5 text-[14px] font-semibold text-brand">
            이 날 기록하기
          </button>
        </div>
      )}

      {dates.length === 0 ? (
        <Card>
          <Empty>
            {view === 'calendar' && day ? '이 날은 기록이 없어요.' : '아직 기록이 없어요.'}
            <br />
            아래 기록 버튼으로 적어 보세요.
          </Empty>
        </Card>
      ) : (
        dates.map((d) => {
          const list = shown.filter((x) => x.date === d)
          const sum = list.filter((x) => isMySpend(x, roles)).reduce((s, x) => s + net(x), 0)
          return (
            <Card key={d} className="py-4">
              <div className="flex items-baseline justify-between">
                <h3 className="text-[14px] font-semibold text-sub">{dateLabel(d)}</h3>
                {/* 오늘 뒤 날짜는 아직 쓴 돈이 아니라 합계를 안 보인다 */}
                {d <= asOf && <span className="num text-[13px] text-sub">{won(sum)}</span>}
              </div>
              <ul className="mt-1 divide-y divide-line">
                {list.map((x) => {
                  const group = x.categoryId ? g.get(x.categoryId) : undefined
                  const income = x.kind === 'income'
                  const transfer = x.kind === 'transfer'
                  const canceled = !!x.canceledAt
                  // 확인 전 입금은 아직 수입이 아니라 회색으로, '+' 없이 보인다
                  const pendingIncome = income && x.review
                  const title = transfer
                    ? '내 계좌 이동'
                    : x.categoryId
                      ? (catName.get(x.categoryId) ?? '지운 카테고리')
                      : income && x.offsetOf
                        ? '더치페이로 받은 돈'
                        : income
                          ? '들어온 돈'
                          : x.kind === 'expense' && x.accountId && roles.get(x.accountId) === 'couple'
                            ? `${accName.get(x.accountId) || '커플통장'}에서 쓴 돈`
                            : '미분류'
                  const sub = [
                    transfer ? `${accName.get(x.accountId ?? '') ?? '?'} → ${accName.get(x.toAccountId ?? '') ?? '?'}` : null,
                    group && group !== 'living' ? GROUP_LABEL[group] : null,
                    x.merchant || null,
                    x.memo ? `“${x.memo}”` : null,
                    multi ? memberName.get(x.memberId) : null,
                    multi && x.payMethod === 'card' && x.payMemberId ? `${memberName.get(x.payMemberId)} 카드` : null,
                    !transfer && x.accountId ? accName.get(x.accountId) : !transfer ? PAY_LABEL[x.payMethod] : null,
                  ].filter(Boolean)
                  return (
                    <li key={x.id}>
                      <button onClick={() => setDraft({ tx: x })} className="flex w-full items-center justify-between gap-3 py-3 text-left">
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5 text-[16px] font-semibold">
                            <span className={cx(canceled && 'text-sub line-through')}>{title}</span>
                            {canceled && <span className="rounded-md bg-danger-soft px-1.5 py-0.5 text-[11px] font-semibold text-danger">취소</span>}
                            {x.review && <span className="rounded-md bg-brand-soft px-1.5 py-0.5 text-[11px] font-semibold text-brand">확인 필요</span>}
                            {x.excluded && <span className="rounded-md bg-fill px-1.5 py-0.5 text-[11px] font-semibold text-sub">예산 제외</span>}
                          </span>
                          <span className="block truncate text-[13px] text-sub">{sub.join(' · ')}</span>
                        </span>
                        <span
                          className={cx(
                            'num shrink-0 text-[16px] font-semibold',
                            income && !pendingIncome && 'text-brand',
                            (transfer || canceled || pendingIncome) && 'text-sub',
                            canceled && 'line-through',
                          )}
                        >
                          {income && !pendingIncome ? '+' : ''}
                          {won(x.amount)}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </Card>
          )
        })
      )}

      <Fab onClick={() => setDraft({ date: view === 'calendar' && day ? day : key === currentKey ? t : period.start })} />
      <TxSheet draft={draft} onClose={() => setDraft(null)} />
      <InboxSheet open={inboxOpen} onClose={() => setInboxOpen(false)} />
    </Page>
  )
}
