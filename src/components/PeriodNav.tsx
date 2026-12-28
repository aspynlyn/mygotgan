import { periodLabel, periodRangeLabel, shiftKey, type Period } from '../lib/period'

export function PeriodNav({ period, onChange, isCurrent }: { period: Period; onChange: (key: string) => void; isCurrent: boolean }) {
  const Arrow = ({ dir }: { dir: -1 | 1 }) => (
    <button
      onClick={() => onChange(shiftKey(period.key, dir))}
      aria-label={dir < 0 ? '이전 달' : '다음 달'}
      className="grid size-10 place-items-center rounded-full bg-card text-sub active:bg-line"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d={dir < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
      </svg>
    </button>
  )
  return (
    <div className="flex items-center justify-between">
      <Arrow dir={-1} />
      <div className="text-center">
        <div className="text-[17px] font-semibold">
          {period.key.slice(0, 4)}년 {periodLabel(period)}
          {isCurrent && <span className="ml-1.5 rounded-full bg-brand-soft px-2 py-0.5 align-middle text-[11px] font-semibold text-brand">이번 달</span>}
        </div>
        <div className="num text-[13px] text-sub">{periodRangeLabel(period)}</div>
      </div>
      <Arrow dir={1} />
    </div>
  )
}
