import { useState } from 'react'
import { PeriodNav } from '../components/PeriodNav'
import { Settlement } from '../components/Settlement'
import { YearView } from '../components/YearView'
import { AmountInput, Button, Card, Page, Segmented, cx } from '../components/ui'
import { budgetByAccount, budgetByGroup, livingBudget, type LivingBudget } from '../lib/calc'
import { won } from '../lib/format'
import { periodByKey, periodOf, shiftKey, today } from '../lib/period'
import { GROUP_LABEL, ROLE_LABEL, SAVING_ROLES, type GroupKey } from '../lib/types'
import { useData, useStore } from '../store'

/** 예산 화면 순서: 들어오는 돈 → 모으는 돈 → 나가는 돈 */
const ORDER: GroupKey[] = ['income', 'fixed', 'couple', 'living', 'irregular']
const HINT: Record<GroupKey, string> = {
  income: '들어오는 돈',
  fixed: '매달 똑같이 나가는 돈',
  couple: '커플통장에 넣는 돈. 내 지출로 쳐요.',
  living: '"오늘 쓸 돈"은 잔액을 알면 잔액으로, 모르면 이 예산으로 계산해요.',
  irregular: '가끔 나가는 큰돈. 생활비와 따로 봐요.',
}
type View = 'plan' | 'settle' | 'year'
const VIEWS: { value: View; label: string }[] = [
  { value: 'plan', label: '계획' },
  { value: 'settle', label: '정산' },
  { value: 'year', label: '연간' },
]
const TITLE: Record<View, string> = { plan: '예산 세우기', settle: '정산', year: '연간' }
/** 지금 생활비 예산이 어디서 왔는지 */
const LIVING_SOURCE: Record<LivingBudget['source'], string> = {
  account: '직접 정한 금액이에요',
  category: '카테고리 예산을 더한 금액이에요',
  transfer: '이번 달 다른 계좌에서 생활비 통장에 넣은 돈이에요',
  none: '아직 정하지 않았어요',
}

export function Budget() {
  const { household, categories, budgets, transactions, accounts, columns, multi, activeAccounts } = useData()
  const setBudget = useStore((s) => s.setBudget)
  const setAccountBudget = useStore((s) => s.setAccountBudget)
  const copyPrev = useStore((s) => s.copyBudgetFromPrev)
  const currentKey = periodOf(today(), household.startDay).key
  // 기간은 계획, 정산, 연간이 같이 쓴다
  const [key, setKey] = useState(currentKey)
  const [view, setView] = useState<View>('plan')
  const period = periodByKey(key, household.startDay)

  const mine = budgets.filter((b) => b.period === key)
  const amountOf = (categoryId: string, memberId: string) =>
    mine.find((b) => b.categoryId === categoryId && b.memberId === memberId)?.amount ?? 0
  const sum = budgetByGroup(budgets, categories, key)
  const byAcc = budgetByAccount(budgets, key)
  const savingAccounts = activeAccounts.filter((a) => SAVING_ROLES.includes(a.role))
  const saving = savingAccounts.reduce((s, a) => s + (byAcc.get(a.id) ?? 0), 0)
  const accountAmountOf = (accountId: string, memberId: string) =>
    mine.find((b) => b.accountId === accountId && b.memberId === memberId)?.amount ?? 0
  const livingAccounts = activeAccounts.filter((a) => a.role === 'living')
  // 넣은 돈은 오늘까지 들어온 것만 센다(지난 기간은 기간 끝까지)
  const living = livingBudget(transactions, budgets, { categories, accounts }, period, today())
  /** 묶음별 예산. 생활비는 실제로 "오늘 쓸 돈"이 쓰는 생활비 예산 */
  const groupAmount = (k: GroupKey) => (k === 'living' ? living.amount : sum[k])
  const unassigned = sum.income - saving - sum.fixed - sum.couple - living.amount - sum.irregular
  const summary: { label: string; amount: number; sign: string }[] = [
    { label: GROUP_LABEL.income, amount: sum.income, sign: '' },
    { label: '저축·투자', amount: saving, sign: '−' },
    ...ORDER.filter((k) => k !== 'income').map((k) => ({ label: GROUP_LABEL[k], amount: groupAmount(k), sign: '−' })),
  ]
  const prevCount = budgets.filter((b) => b.period === shiftKey(key, -1)).length
  // 숨긴 카테고리도 이 달에 예산이 있으면 보여준다.
  const visible = categories
    .filter((c) => !c.archived || mine.some((b) => b.categoryId === c.id))
    .sort((a, b) => a.sort - b.sort)

  return (
    <Page title={TITLE[view]}>
      <Segmented value={view} options={VIEWS} onChange={setView} />

      {view === 'settle' && <Settlement period={period} isCurrent={key === currentKey} onChange={setKey} budgetOf={groupAmount} />}
      {view === 'year' && (
        <YearView
          year={Number(key.slice(0, 4))}
          onYear={(dir) => setKey(shiftKey(key, dir * 12))}
          onPick={(k) => {
            setKey(k)
            setView('settle')
          }}
        />
      )}

      {view === 'plan' && (
        <>
          <PeriodNav period={period} isCurrent={key === currentKey} onChange={setKey} />

          <Card>
            <div className="text-[14px] font-semibold text-sub">아직 정하지 않은 돈</div>
            <div
              className={cx('num mt-0.5 text-[32px] font-extrabold', unassigned < 0 ? 'text-danger' : unassigned === 0 && sum.income > 0 ? 'text-good' : 'text-ink')}
              data-testid="unassigned"
            >
              {won(unassigned)}
            </div>
            <p className="mt-1 text-[14px] text-sub">
              {sum.income === 0
                ? '수입부터 적어 주세요.'
                : unassigned === 0
                  ? '모든 돈의 쓸 곳을 정했어요.'
                  : unassigned > 0
                    ? '0원이 될 때까지 쓸 곳을 정해 주세요.'
                    : '들어오는 돈보다 많이 잡았어요.'}
            </p>
            <dl className="mt-4 flex flex-col gap-1.5 border-t border-line pt-4 text-[14px]">
              {summary.map((r) => (
                <div key={r.label} className="flex justify-between">
                  <dt className="text-sub">{r.label}</dt>
                  <dd className="num font-semibold">
                    {r.sign} {won(r.amount)}
                  </dd>
                </div>
              ))}
            </dl>
            {prevCount > 0 && (
              <Button
                tone="soft"
                full
                className="mt-4"
                onClick={() => {
                  const n = copyPrev(key)
                  if (!n) alert('지난달과 같은 칸은 이미 채워져 있어요.')
                }}
              >
                지난달 예산 가져오기
              </Button>
            )}
          </Card>

          {ORDER.map((gk, i) => {
            const list = visible.filter((c) => c.groupKey === gk)
            return (
              <div key={gk} className="contents">
              {i === 1 && (
                <Card>
                  <div className="flex items-baseline justify-between">
                    <h2 className="text-[17px] font-bold">저축·투자</h2>
                    <span className="num text-[15px] font-bold">{won(saving)}</span>
                  </div>
                  <p className="mt-0.5 text-[13px] text-sub">비상금·적금·투자 계좌로 옮길 돈</p>
                  <ul className="mt-2 flex flex-col gap-2">
                    {savingAccounts.map((a) => (
                      <li key={a.id} className="flex items-center gap-2">
                        <span className={cx('shrink-0 truncate text-[15px] font-medium', multi ? 'w-[60px]' : 'flex-1')}>
                          {a.name}
                          <span className="ml-1 text-[12px] text-sub">{ROLE_LABEL[a.role]}</span>
                        </span>
                        {columns.map((m) => (
                          <BudgetCell
                            key={m.id + key}
                            label={multi ? `${a.name} ${m.name} 예산` : `${a.name} 예산`}
                            value={accountAmountOf(a.id, m.id)}
                            onCommit={(n) => setAccountBudget(key, a.id, m.id, n)}
                            compact={multi}
                          />
                        ))}
                      </li>
                    ))}
                  </ul>
                  {!savingAccounts.length && <p className="mt-3 text-[14px] text-sub">설정 → 내 계좌에서 비상금·적금·투자 계좌를 추가해 주세요.</p>}
                </Card>
              )}
              <Card>
                <div className="flex items-baseline justify-between">
                  <h2 className="text-[17px] font-bold">{GROUP_LABEL[gk]}</h2>
                  <span className="num text-[15px] font-bold">{won(groupAmount(gk))}</span>
                </div>
                <p className="mt-0.5 text-[13px] text-sub">{HINT[gk]}</p>

                {gk === 'living' && (
                  <div className="mt-4 border-b border-line pb-4">
                    {/* 금액은 카드 제목 옆에 이미 있으니 여기서는 어디서 온 값인지만 보인다 */}
                    <p className="text-[15px] font-semibold">
                      생활비 예산 <span className="ml-1 text-[13px] font-normal text-sub" data-testid="living-source">{LIVING_SOURCE[living.source]}</span>
                    </p>
                    <ul className="mt-3 flex flex-col gap-2">
                      {livingAccounts.map((a) => (
                        <li key={a.id} className="flex items-center gap-2">
                          <span className={cx('shrink-0 truncate text-[15px] font-medium', multi ? 'w-[60px]' : 'flex-1')}>
                            {a.name}
                            <span className="ml-1 text-[12px] text-sub">직접 정하기</span>
                          </span>
                          {columns.map((m) => (
                            <BudgetCell
                              key={m.id + key}
                              label={multi ? `${a.name} ${m.name} 생활비 예산` : `${a.name} 생활비 예산`}
                              value={accountAmountOf(a.id, m.id)}
                              onCommit={(n) => setAccountBudget(key, a.id, m.id, n)}
                              compact={multi}
                            />
                          ))}
                        </li>
                      ))}
                    </ul>
                    {livingAccounts.length > 0 ? (
                      <p className="mt-2 text-[12px] text-faint">0으로 지우면 기본값으로 돌아가요.</p>
                    ) : (
                      <p className="mt-3 text-[14px] text-sub">설정 → 내 계좌에서 생활비 계좌를 추가해 주세요.</p>
                    )}
                  </div>
                )}

                {multi && (
                  <div className="mt-3 flex items-center gap-2 text-[12px] font-semibold text-sub">
                    <span className="w-[60px] shrink-0" />
                    {columns.map((m) => (
                      <span key={m.id} className="min-w-0 flex-1 truncate text-right">
                        {m.name}
                      </span>
                    ))}
                  </div>
                )}
                <ul className="mt-2 flex flex-col gap-2">
                  {list.map((c) => (
                    <li key={c.id} className="flex items-center gap-2">
                      <span className={cx('shrink-0 truncate text-[15px] font-medium', multi ? 'w-[60px]' : 'flex-1')}>{c.name}</span>
                      {columns.map((m) => (
                        <BudgetCell
                          key={m.id + key}
                          label={multi ? `${c.name} ${m.name} 예산` : `${c.name} 예산`}
                          value={amountOf(c.id, m.id)}
                          onCommit={(n) => setBudget(key, c.id, m.id, n)}
                          compact={multi}
                        />
                      ))}
                    </li>
                  ))}
                </ul>
                {!list.length && <p className="mt-3 text-[14px] text-sub">설정에서 카테고리를 추가해 주세요.</p>}
              </Card>
              </div>
            )
          })}
        </>
      )}
    </Page>
  )
}

/** 입력 중에는 로컬 값만 바꾸고, 칸을 벗어날 때 저장한다. */
function BudgetCell({ value, onCommit, label, compact }: { value: number; onCommit: (n: number) => void; label: string; compact: boolean }) {
  const [v, setV] = useState(value)
  const [editing, setEditing] = useState(false)
  const shown = editing ? v : value
  return (
    <div className={cx('flex h-11 items-center rounded-xl bg-fill focus-within:ring-2 focus-within:ring-brand', compact ? 'min-w-0 flex-1 px-1' : 'w-[150px] px-3')}>
      <AmountInput
        aria-label={label}
        value={shown}
        placeholder="0"
        onFocus={() => {
          setV(value)
          setEditing(true)
        }}
        onChange={setV}
        onBlur={() => {
          setEditing(false)
          if (v !== value) onCommit(v)
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        className={cx('w-full min-w-0 bg-transparent text-right font-semibold', compact ? 'text-[11.5px] tracking-tighter' : 'text-[15px]')}
      />
      {!compact && <span className="ml-1 text-[14px] text-sub">원</span>}
    </div>
  )
}
