import type { MerchantRank } from '../lib/calc'
import { won } from '../lib/format'
import { cx } from './ui'

/** 많이 쓴 가게 상위 5개 */
export function MerchantList({ merchants }: { merchants: MerchantRank[] }) {
  return (
    <ol className="mt-2.5 flex flex-col gap-2.5">
      {merchants.slice(0, 5).map((m, i) => (
        <li key={m.merchant || 'none'} className="flex items-baseline gap-3 text-[15px]" data-testid="merchant-rank">
          <span className="num w-3 shrink-0 text-[13px] font-semibold text-faint">{i + 1}</span>
          <span className={cx('min-w-0 flex-1 truncate', !m.merchant && 'text-sub')}>{m.merchant || '가게 없음'}</span>
          <span className="num shrink-0 text-[13px] text-sub">{m.count}건</span>
          <b className="num w-[88px] shrink-0 text-right font-semibold">{won(m.amount)}</b>
        </li>
      ))}
    </ol>
  )
}
