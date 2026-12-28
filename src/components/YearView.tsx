import { Card, cx } from './ui'
import { SPEND_LABEL, SPEND_ORDER } from './Settlement'
import { yearSummary } from '../lib/calc'
import { shortWon, won } from '../lib/format'
import { periodLabel, periodOf, periodRangeLabel, today } from '../lib/period'
import { useData } from '../store'

const pct = (n: number | null) => (n === null ? '' : `${n}%`)
const COLS = 'grid grid-cols-[44px_1fr_1fr_1fr_44px] items-center gap-1'

/** 연도를 붙인 범위. 시작일이 1이 아니면 연간 범위가 해를 넘어서다. */
const yearRange = (start: string, end: string) => {
  const f = (s: string) => `${s.slice(0, 4)}.${Number(s.slice(5, 7))}.${Number(s.slice(8, 10))}`
  return `${f(start)} ~ ${f(end)}`
}

/**
 * 연간: 기간 키가 그해 1월~12월인 기간 12개. 행 이름은 정산·계획 머리와 같은 기간 이름(periodLabel)이다. 아직 시작하지 않은 기간은 비워 두고 누를 수 없다.
 * 기간을 누르면 onPick(그 기간 키)으로 정산을 연다.
 */
export function YearView({ year, onYear, onPick }: { year: number; onYear: (dir: -1 | 1) => void; onPick: (key: string) => void }) {
  const { household, transactions, categories, accounts } = useData()
  const t = today()
  const y = yearSummary(transactions, { categories, accounts }, household.startDay, year, t)
  // 올해: 오늘이 든 기간 키의 연도(정산·계획 머리가 부르는 연도와 같다)
  const thisYear = Number(periodOf(t, household.startDay).key.slice(0, 4))

  const Arrow = ({ dir }: { dir: -1 | 1 }) => (
    <button
      onClick={() => onYear(dir)}
      aria-label={dir < 0 ? '이전 해' : '다음 해'}
      className="grid size-10 place-items-center rounded-full bg-card text-sub active:bg-line"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d={dir < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
      </svg>
    </button>
  )
  const first = y.rows[0].period
  const last = y.rows[11].period

  return (
    <>
      <div className="flex items-center justify-between">
        <Arrow dir={-1} />
        <div className="text-center">
          <div className="text-[17px] font-semibold">
            {year}년
            {year === thisYear && <span className="ml-1.5 rounded-full bg-brand-soft px-2 py-0.5 align-middle text-[11px] font-semibold text-brand">올해</span>}
          </div>
          <div className="num text-[13px] text-sub">{yearRange(first.start, last.end)}</div>
        </div>
        <Arrow dir={1} />
      </div>

      <Card>
        <div className="text-[14px] font-semibold text-sub">{year === thisYear ? '올해' : `${year}년`} 모은 돈</div>
        <div className="num mt-0.5 text-[32px] font-semibold">{won(y.total.saved)}</div>
        {y.total.savingRate !== null && y.total.saved > 0 && <p className="mt-1 text-[14px] text-sub">수입의 {y.total.savingRate}%를 모았어요.</p>}
        <dl className="mt-4 flex flex-col gap-1.5 border-t border-line pt-4 text-[14px]">
          <div className="flex justify-between">
            <dt className="text-sub">수입</dt>
            <dd className="num font-semibold">{won(y.total.income)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-sub">내 지출</dt>
            <dd className="num font-semibold">{won(y.total.spent)}</dd>
          </div>
        </dl>
      </Card>

      <Card className="px-3">
        <div className={cx(COLS, 'px-2 pb-2 text-right text-[12px] font-semibold text-sub')}>
          <span className="text-left">기간</span>
          <span>수입</span>
          <span>지출</span>
          <span>저축</span>
          <span>저축률</span>
        </div>
        <ul className="flex flex-col">
          {y.rows.map(({ period: p, summary: s }) => (
            <li key={p.key}>
              <button
                disabled={!s}
                onClick={() => onPick(p.key)}
                aria-label={`${periodRangeLabel(p)} 정산 보기`}
                className={cx(COLS, 'num h-11 w-full rounded-[10px] px-2 text-right text-[14px] active:bg-fill disabled:active:bg-transparent')}
              >
                <span className={cx('text-left font-semibold', !s && 'text-faint')}>{periodLabel(p)}</span>
                <span>{s ? shortWon(s.income) : ''}</span>
                <span>{s ? shortWon(s.spent) : ''}</span>
                <span>{s ? shortWon(s.saved) : ''}</span>
                <span className="text-sub">{s ? pct(s.savingRate) : ''}</span>
              </button>
            </li>
          ))}
        </ul>
        {y.rows.some((r) => r.summary) && <div className={cx(COLS, 'num mt-1 border-t border-line px-2 pt-3 text-right text-[14px] font-semibold')}>
          <span className="text-left">합계</span>
          <span>{shortWon(y.total.income)}</span>
          <span>{shortWon(y.total.spent)}</span>
          <span>{shortWon(y.total.saved)}</span>
          <span>{pct(y.total.savingRate)}</span>
        </div>}
      </Card>

      <Card>
        <h2 className="text-[17px] font-semibold">{year === thisYear ? '묶음별 올해 지출' : '묶음별 지출'}</h2>
        <dl className="mt-3 flex flex-col gap-1.5 text-[14px]">
          {SPEND_ORDER.filter((g) => g !== 'none' || y.groups.none > 0).map((g) => (
            <div key={g} className="flex justify-between">
              <dt className="text-sub">{SPEND_LABEL[g]}</dt>
              <dd className="num font-semibold">{won(y.groups[g])}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </>
  )
}
