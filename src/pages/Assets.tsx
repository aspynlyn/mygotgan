import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { MerchantList } from '../components/MerchantList'
import { PeriodNav } from '../components/PeriodNav'
import { AmountInput, Button, Card, Empty, Page, Sheet } from '../components/ui'
import { assetAccounts, coupleLedger, estimatedBalance, isManualBalance, netWorth, yearlyEvents } from '../lib/calc'
import { balanceTimeLabel, won } from '../lib/format'
import { dateLabel, periodByKey, periodOf, today } from '../lib/period'
import { ROLE_LABEL, type Account, type Tx } from '../lib/types'
import { useData, useStore } from '../store'

export function Assets() {
  const { accounts, categories, transactions } = useData()
  const ctx = { accounts, categories }
  const [openId, setOpenId] = useState<string | null>(null)
  const t = today()
  const list = assetAccounts(accounts)
  const nw = netWorth(transactions, ctx)
  const hasCouple = list.some((a) => a.role === 'couple')
  const opened = list.find((a) => a.id === openId) ?? null

  return (
    <Page title="자산">
      {list.length === 0 ? (
        <Card>
          <Empty>설정에서 내 계좌를 추가해 주세요.</Empty>
          <Link to="/settings" className="flex h-13 items-center justify-center rounded-field bg-fill text-[16px] font-semibold">
            설정으로 가기
          </Link>
        </Card>
      ) : (
        <>
          <Card>
            <div className="text-[15px] font-semibold text-sub">순자산</div>
            <div className="num mt-1 text-[32px] font-semibold leading-tight" data-testid="net-worth">
              {won(nw.total)}
            </div>
            {(hasCouple || nw.unknown > 0) && (
              <div className="mt-2 flex flex-col gap-0.5 text-[13px] text-sub">
                {hasCouple && <p>커플통장은 넣을 때 내 지출이라 빼고 셌어요.</p>}
                {nw.unknown > 0 && <p>잔액 모르는 계좌 {nw.unknown}개는 빼고 셌어요.</p>}
              </div>
            )}
          </Card>

          <Card className="py-2">
            <ul className="divide-y divide-line">
              {list.map((a) => {
                const b = estimatedBalance(a, transactions, ctx)
                return (
                  <li key={a.id}>
                    <button onClick={() => setOpenId(a.id)} className="flex w-full items-center gap-3 py-3.5 text-left" data-testid="asset-row">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-1.5">
                          <span className="truncate text-[16px] font-semibold">{a.name}</span>
                          <span className="shrink-0 text-[12px] text-faint">{ROLE_LABEL[a.role]}</span>
                        </div>
                        {a.balanceAt && b.amount !== null && (
                          <div className="num mt-0.5 text-[12px] text-sub">
                            {b.estimated && <span className="mr-1 font-semibold text-warn">추정</span>}
                            {balanceTimeLabel(a.balanceAt, t)} {b.estimated ? '잔액에 그 뒤 기록 더함' : '기준'}
                          </div>
                        )}
                      </div>
                      {b.amount === null ? (
                        <span className="shrink-0 text-[14px] text-sub">잔액 몰라요</span>
                      ) : (
                        <b className="num shrink-0 text-[16px] font-semibold">{won(b.amount)}</b>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </Card>
        </>
      )}

      <Sheet open={!!opened} onClose={() => setOpenId(null)} title={opened?.name ?? ''}>
        {opened && <AccountDetail key={opened.id} account={opened} />}
      </Sheet>
    </Page>
  )
}

/** 계좌 상세: 잔액, 손 잔액 입력, 커플통장 장부, 올해 경조사 */
function AccountDetail({ account: a }: { account: Account }) {
  const { household, categories, accounts, transactions } = useData()
  const setBalance = useStore((s) => s.setBalance)
  const t = today()
  const b = estimatedBalance(a, transactions, { accounts, categories })
  // 입력 칸은 화면에 보이는 잔액(추정 포함)으로 시작하고, 저장하거나 기록이 바뀌어 잔액이 바뀌면 맞춘다
  const [input, setInput] = useState(b.amount ?? 0)
  useEffect(() => setInput(b.amount ?? 0), [b.amount])
  const manual = isManualBalance(a, accounts)
  // 잔액을 모르거나 추정이면 같은 값이라도 저장해 기준을 지금으로 맞출 수 있다
  const unchanged = a.balance !== null && !b.estimated && input === a.balance

  return (
    <div className="flex flex-col gap-6 pb-2 pt-1">
      <section>
        {b.amount === null ? (
          <div className="text-[22px] font-semibold text-sub">잔액 몰라요</div>
        ) : (
          <div className="num text-[32px] font-semibold leading-tight">{won(b.amount)}</div>
        )}
        {a.balanceAt && (
          <p className="num mt-1 text-[13px] text-sub">
            {b.estimated
              ? `손으로 넣은 잔액 ${won(a.balance!)} (${balanceTimeLabel(a.balanceAt, t)}) 이후 기록으로 계산했어요.`
              : `${balanceTimeLabel(a.balanceAt, t)} 기준`}
          </p>
        )}
      </section>

      <section>
        <span className="mb-2 block text-[13px] font-medium text-sub">지금 잔액</span>
        <div className="flex gap-2">
          <div className="flex h-13 min-w-0 flex-1 items-center gap-1 rounded-field bg-fill px-4 focus-within:ring-2 focus-within:ring-brand">
            <AmountInput value={input} onChange={setInput} placeholder="0" aria-label="지금 잔액" className="w-full min-w-0 bg-transparent text-[16px]" />
            <span className="text-[15px] text-sub">원</span>
          </div>
          <Button className="shrink-0" disabled={unchanged} onClick={() => setBalance(a.id, input)}>
            저장
          </Button>
        </div>
        {!manual && <p className="mt-2 text-[12px] text-faint">알림이 오면 알림 잔액으로 바뀌어요.</p>}
      </section>

      {a.role === 'couple' && (
        <CoupleSection account={a} startDay={household.startDay} txs={transactions} ctx={{ categories, accounts }} today={t} />
      )}
      {a.role === 'emergency' && <EventSection account={a} />}
    </div>
  )
}

function CoupleSection({
  account,
  startDay,
  txs,
  ctx,
  today: t,
}: {
  account: Account
  startDay: number
  txs: Tx[]
  ctx: Parameters<typeof coupleLedger>[1]
  today: string
}) {
  const currentKey = periodOf(t, startDay).key
  const [key, setKey] = useState(currentKey)
  const period = periodByKey(key, startDay)
  const l = coupleLedger(txs, ctx, account.id, period, t)

  return (
    <section className="border-t border-line pt-5">
      <PeriodNav period={period} onChange={setKey} isCurrent={key === currentKey} />
      <dl className="mt-4 grid grid-cols-2 gap-3">
        <div>
          <dt className="text-[13px] text-sub">넣은 돈</dt>
          <dd className="num text-[19px] font-semibold">{won(l.deposited)}</dd>
        </div>
        <div>
          <dt className="text-[13px] text-sub">쓴 돈</dt>
          <dd className="num text-[19px] font-semibold">{won(l.spent)}</dd>
        </div>
      </dl>
      <p className="mt-2 text-[12px] text-faint">커플통장에서 쓴 돈은 내 지출 합계에 넣지 않아요.</p>

      {l.rows.length === 0 ? (
        <Empty>이 기간에 쓴 기록이 없어요.</Empty>
      ) : (
        <>
          <h3 className="mt-5 text-[15px] font-semibold">많이 쓴 가게</h3>
          <MerchantList merchants={l.merchants} />
          <h3 className="mt-5 text-[15px] font-semibold">쓴 기록</h3>
          <TxRows rows={l.rows} label={(x) => x.merchant.trim() || x.memo || '가게 없음'} />
        </>
      )}
    </section>
  )
}

function EventSection({ account }: { account: Account }) {
  const { categories, transactions } = useData()
  const t = today()
  const ev = yearlyEvents(transactions, categories, account.id, t)
  return (
    <section className="border-t border-line pt-5">
      <div className="flex items-baseline justify-between">
        <h3 className="text-[15px] font-semibold">올해 경조사</h3>
        <b className="num text-[17px] font-semibold">{won(ev.total)}</b>
      </div>
      {ev.rows.length === 0 ? (
        <p className="mt-2 text-[14px] leading-relaxed text-sub">올해 경조사 기록이 없어요. 기록할 때 이 계좌와 경조사를 고르면 여기 모여요.</p>
      ) : (
        <TxRows rows={ev.rows} label={(x) => x.memo || x.merchant.trim() || '경조사'} />
      )}
    </section>
  )
}

function TxRows({ rows, label }: { rows: Tx[]; label: (t: Tx) => string }) {
  return (
    <ul className="mt-2 divide-y divide-line">
      {rows.map((x) => (
        <li key={x.id} className="flex items-center gap-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px]">{label(x)}</div>
            <div className="text-[12px] text-sub">{dateLabel(x.date)}</div>
          </div>
          <b className="num shrink-0 text-[15px] font-semibold">{won(x.amount)}</b>
        </li>
      ))}
    </ul>
  )
}
