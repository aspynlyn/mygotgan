import { useState } from 'react'
import { InboxSheet } from './InboxSheet'
import { PeriodNav } from './PeriodNav'
import { Button, Card, Empty, ProgressBar, cx } from './ui'
import { inboxItems, inPeriod, periodSummary, roleOf, type SpendGroup } from '../lib/calc'
import { balanceTimeLabel, won } from '../lib/format'
import { today, type Period } from '../lib/period'
import { GROUP_LABEL } from '../lib/types'
import { useData, useStore } from '../store'

export const SPEND_LABEL: Record<SpendGroup, string> = {
  living: GROUP_LABEL.living,
  fixed: GROUP_LABEL.fixed,
  couple: GROUP_LABEL.couple,
  irregular: GROUP_LABEL.irregular,
  none: '미분류',
}
/** 정산에 보이는 묶음 순서. 미분류는 0보다 클 때만 보인다 */
export const SPEND_ORDER: SpendGroup[] = ['living', 'fixed', 'couple', 'irregular', 'none']

/**
 * 정산: 고른 기간 한 화면 요약과 확정. 숫자는 늘 거래에서 다시 계산한다(정산 줄에는 금액을 저장하지 않는다).
 * budgetOf: 묶음별 예산(계획 화면과 같은 값). 0이면 막대 없이 금액만 보인다.
 */
export function Settlement({
  period,
  isCurrent,
  onChange,
  budgetOf,
}: {
  period: Period
  isCurrent: boolean
  onChange: (key: string) => void
  budgetOf: (g: Exclude<SpendGroup, 'none'>) => number
}) {
  const { transactions, categories, accounts, settlements, me } = useData()
  const confirm = useStore((s) => s.confirmSettlement)
  const reopen = useStore((s) => s.reopenSettlement)
  const [inboxOpen, setInboxOpen] = useState(false)
  const t = today()
  const s = periodSummary(transactions, { categories, accounts }, period, t)
  // 다른 기간 기록은 이 정산 숫자를 바꾸지 않아서 이 기간 것만 센다
  const inboxCount = inboxItems(transactions, roleOf(accounts)).filter((x) => inPeriod(x, period)).length
  const done = settlements.find((x) => x.period === period.key && x.memberId === me.id)
  const canConfirm = t >= period.end

  return (
    <>
      <PeriodNav period={period} isCurrent={isCurrent} onChange={onChange} />

      {!s ? (
        <Empty>아직 시작하지 않은 기간이에요.</Empty>
      ) : (
        <>
          {inboxCount > 0 && (
            <button
              onClick={() => setInboxOpen(true)}
              className="flex h-12 items-center justify-between rounded-field bg-card px-4 text-[15px] font-semibold text-ink"
            >
              <span>이 기간에 확인할 기록 {inboxCount}건</span>
              <span className="flex items-center gap-1 text-[13px] text-sub">
                먼저 정리하면 정확해요
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 5l7 7-7 7" />
                </svg>
              </span>
            </button>
          )}

          <Card>
            <div className="text-[14px] font-semibold text-sub">남은 돈</div>
            <div className={cx('num mt-0.5 text-[32px] font-semibold', s.left < 0 ? 'text-danger' : 'text-ink')} data-testid="settle-left">
              {won(s.left)}
            </div>
            {s.savingRate !== null && s.saved > 0 && <p className="mt-1 text-[14px] text-sub">수입의 {s.savingRate}%를 모았어요.</p>}
            <dl className="mt-4 flex flex-col gap-1.5 border-t border-line pt-4 text-[14px]">
              {[
                { label: '수입', amount: s.income, sign: '' },
                { label: '내 지출', amount: s.spent, sign: '−' },
                { label: '저축', amount: s.saved, sign: '−' },
              ].map((r) => (
                <div key={r.label} className="flex justify-between">
                  <dt className="text-sub">{r.label}</dt>
                  <dd className="num font-semibold">
                    {r.sign} {won(r.amount)}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card>
            <h2 className="text-[17px] font-semibold">묶음별 지출</h2>
            <ul className="mt-3 flex flex-col gap-4">
              {SPEND_ORDER.filter((g) => g !== 'none' || s.groups.none.spent > 0).map((g) => {
                const v = s.groups[g]
                const budget = g === 'none' ? 0 : budgetOf(g)
                return (
                  <li key={g}>
                    <div className="flex items-baseline justify-between">
                      <span className="text-[15px] font-semibold">{SPEND_LABEL[g]}</span>
                      <span className="num text-[15px] font-semibold">{won(v.spent)}</span>
                    </div>
                    {budget > 0 && (
                      <>
                        <ProgressBar className="mt-2" value={v.spent - v.excluded} max={budget} />
                        <p className="num mt-1 text-right text-[12px] text-sub">예산 {won(budget)}</p>
                      </>
                    )}
                    {v.excluded > 0 && <p className="mt-1 text-[12px] text-faint">예산 제외 {won(v.excluded)}도 들어 있어요.</p>}
                  </li>
                )
              })}
            </ul>
          </Card>

          <Card>
            {done ? (
              <div className="flex items-center justify-between gap-3">
                <p className="text-[15px] font-semibold">{balanceTimeLabel(done.confirmedAt, t)}에 확정했어요</p>
                <Button tone="plain" className="h-11 shrink-0 text-[15px]" onClick={() => reopen(period)}>
                  다시 열기
                </Button>
              </div>
            ) : (
              <>
                <Button full disabled={!canConfirm} onClick={() => confirm(period)}>
                  정산 확정하기
                </Button>
                <p className="mt-2 text-center text-[13px] text-sub">
                  {canConfirm ? '확정해도 기록은 고칠 수 있어요.' : '기간 마지막 날부터 확정할 수 있어요.'}
                </p>
              </>
            )}
          </Card>
        </>
      )}

      <InboxSheet open={inboxOpen} onClose={() => setInboxOpen(false)} period={period} />
    </>
  )
}
