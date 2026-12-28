import { useEffect, useMemo, useState } from 'react'
import { inboxItems, inPeriod, netAmounts, roleOf } from '../lib/calc'
import { won } from '../lib/format'
import { dutchCandidates, inboxOptions, mergeByDefault, moveTwin, type InboxChoice, type InboxOption } from '../lib/inbox'
import { GROUP_LABEL, PAY_LABEL, type GroupKey } from '../lib/types'
import type { Period } from '../lib/period'
import { useData, useStore } from '../store'
import { Button, Chip, Empty, Sheet, Toggle, cx } from './ui'

const OPTION_LABEL: Record<InboxOption, string> = {
  expense: '지출',
  transfer: '내 계좌로 옮긴 돈',
  couple: '커플통장에 넣은 돈',
  skip: '기록 안 함',
  income: '월급·수입',
  dutch: '더치페이로 받은 돈',
  fromMine: '내 계좌에서 온 돈',
}
/** 지출로 고를 때 보여주는 묶음. 커플은 커플통장에 넣은 돈으로 고른다 */
const EXPENSE_GROUPS: GroupKey[] = ['living', 'fixed', 'irregular']
/**
 * 다음부터 자동으로 저장할 수 있는 처리. 나간 돈 기록 안 함은 무시 규칙이 된다.
 * 무시 규칙은 이름이 들어 있기만 하면 맞아서 이름이 겹치는 다른 가게 기록까지 지우므로 토글을 꺼 둔 채로 보여 준다.
 */
const LEARNABLE: InboxOption[] = ['expense', 'transfer', 'couple', 'income', 'skip']

const shortDate = (s: string) => `${Number(s.slice(5, 7))}.${Number(s.slice(8, 10))}`
/** 기록한 시각(한국시간 HH:MM) */
const kstTime = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 9 * 3600_000)
  return Number.isNaN(d.getTime()) ? '' : `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
}

/**
 * 확인함: 확인 필요 기록과 미분류 지출을 한 건씩 처리한다.
 * period 를 주면 그 기간 날짜의 기록만 보인다(정산 화면에서 안내한 건수와 맞춘다).
 */
export function InboxSheet({ open, onClose, period }: { open: boolean; onClose: () => void; period?: Period }) {
  const { household, transactions, activeCategories, accounts, categories } = useData()
  const resolve = useStore((s) => s.resolveInbox)

  /** 이번에 연 시트에서 '다음에 할게요'로 넘긴 기록 */
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  const [startCount, setStartCount] = useState(0)
  const [option, setOption] = useState<InboxOption | null>(null)
  const [pick, setPick] = useState<string | null>(null)
  /** 지금 고른 값이 어느 기록 것인지. 다음 기록으로 넘어간 첫 화면에서 앞 기록의 선택이 적용되지 않게 한다 */
  const [selFor, setSelFor] = useState<string | null>(null)
  const [learn, setLearn] = useState(true)
  /** 같은 이동으로 보이는 반대쪽 기록과 합칠지. 처음 값은 mergeByDefault(이미 기록한 이동이면 켜고, 남의 돈일 수 있으면 끔) */
  const [merge, setMerge] = useState(false)

  const roles = useMemo(() => roleOf(accounts), [accounts])
  const all = useMemo(
    () => inboxItems(transactions, roles).filter((t) => !period || inPeriod(t, period)),
    [transactions, roles, period],
  )
  const queue = useMemo(() => all.filter((t) => !skipped.has(t.id)), [all, skipped])
  const cur = queue[0]

  useEffect(() => {
    if (!open) return
    setSkipped(new Set())
    setStartCount(all.length)
    // 열 때만 센다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const opts = cur ? inboxOptions(cur, accounts) : null
  const candidates = cur && option === 'dutch' ? dutchCandidates(transactions, cur, { categories, accounts }, household.startDay) : []
  useEffect(() => {
    setOption(opts?.options[0] ?? null)
    setPick(null)
    setSelFor(cur?.id ?? null)
    // 다음 기록으로 넘어갈 때만 고른 것을 비운다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur?.id])

  const accName = (id: string | null) => accounts.find((a) => a.id === id)?.name ?? ''
  const catName = new Map(categories.map((c) => [c.id, c.name]))
  const total = Math.max(startCount, queue.length)
  const position = Math.max(1, total - queue.length + 1)

  const choice: InboxChoice | null = (() => {
    if (!cur || !option || selFor !== cur.id) return null
    switch (option) {
      case 'expense':
        return pick ? { type: 'expense', categoryId: pick } : null
      case 'income':
        return pick ? { type: 'income', categoryId: pick } : null
      case 'transfer':
        return pick ? { type: 'transfer', toAccountId: pick } : null
      case 'couple':
        return opts?.couple ? { type: 'transfer', toAccountId: opts.couple.id } : null
      case 'dutch':
        // 고른 뒤 지출이 바뀌어 후보에서 빠졌으면 연결하지 않는다
        return pick && candidates.some((e) => e.id === pick) ? { type: 'dutch', expenseId: pick } : null
      case 'fromMine':
        return pick ? { type: 'fromMine', fromAccountId: pick } : null
      case 'skip':
        return { type: 'skip' }
    }
  })()

  const outgoing = cur?.kind !== 'income'
  const canLearn = !!cur?.merchant.trim() && !!option && LEARNABLE.includes(option) && !(option === 'skip' && !outgoing)
  // 기록 안 함만 꺼 두고 나머지는 켜 둔다
  useEffect(() => setLearn(option !== 'skip'), [option, cur?.id])
  const twin = cur && choice ? moveTwin(transactions, cur, choice, { categories, accounts }) : null
  // 다른 기록으로 넘어가거나 잡힌 반대쪽 기록이 바뀌면 처음 값으로 되돌린다
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setMerge(mergeByDefault(twin)), [cur?.id, twin?.other.id])

  const submit = () => {
    if (!cur || !choice || selFor !== cur.id) return
    resolve(cur.id, choice, canLearn && learn, !!twin && merge)
  }

  /** 반대쪽 기록을 사람이 알아볼 수 있게: 날짜·시각, 계좌, 보낸 곳(받는 곳), 금액 */
  const twinLine = (x: { date: string; createdAt: string; kind: string; accountId: string | null; toAccountId: string | null; merchant: string; amount: number }) => {
    const when = [shortDate(x.date), kstTime(x.createdAt)].filter(Boolean).join(' ')
    const what =
      x.kind === 'transfer'
        ? `이미 기록한 이동 ${accName(x.accountId)} → ${accName(x.toAccountId)}`
        : x.kind === 'income'
          ? `${accName(x.accountId)} 입금 · 보낸 곳 ${x.merchant || '없음'}`
          : `${accName(x.accountId)} 출금 · 받는 곳 ${x.merchant || '없음'}`
    return `${when} · ${what} · ${won(x.amount)}`
  }

  const catChips = (groups: GroupKey[]) =>
    groups.map((g) => {
      const list = activeCategories.filter((c) => c.groupKey === g)
      if (!list.length) return null
      return (
        <div key={g}>
          {groups.length > 1 && <span className="mb-2 block text-[13px] font-medium text-sub">{GROUP_LABEL[g]}</span>}
          <div className="flex flex-wrap gap-2">
            {list.map((c) => (
              <Chip key={c.id} on={pick === c.id} onClick={() => setPick(c.id)}>
                {c.name}
              </Chip>
            ))}
          </div>
        </div>
      )
    })

  const leftOf = netAmounts(transactions)

  return (
    <Sheet open={open} onClose={onClose} title="확인할 기록">
      {!cur || !opts ? (
        <div className="pb-2">
          <Empty>확인할 기록이 없어요.</Empty>
          <Button full tone="plain" onClick={onClose}>
            닫기
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-5 pt-1">
          <div>
            <div className="flex items-center justify-between text-[13px] font-medium text-sub">
              <span>{outgoing ? '나간 돈' : '들어온 돈'}</span>
              <span className="num">
                {position}/{total}
              </span>
            </div>
            <div className={cx('num mt-1 text-[32px] font-semibold', !outgoing && 'text-brand')}>{won(cur.amount)}</div>
            <div className="mt-0.5 truncate text-[16px] font-semibold">{cur.merchant || (outgoing ? '가게 이름 없음' : '보낸 곳 없음')}</div>
            <div className="mt-0.5 text-[13px] text-sub">
              {[shortDate(cur.date), accName(cur.accountId) || null, PAY_LABEL[cur.payMethod]].filter(Boolean).join(' · ')}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {opts.options.map((o) => (
              <Chip
                key={o}
                on={option === o}
                onClick={() => {
                  setOption(o)
                  setPick(null)
                }}
              >
                {OPTION_LABEL[o]}
              </Chip>
            ))}
          </div>

          {option === 'expense' && <div className="flex flex-col gap-4">{catChips(EXPENSE_GROUPS)}</div>}
          {option === 'income' && (
            <div className="flex flex-col gap-4">
              {catChips(['income'])}
              {!activeCategories.some((c) => c.groupKey === 'income') && <p className="text-[14px] text-sub">설정에서 수입 카테고리를 추가해 주세요.</p>}
            </div>
          )}
          {option === 'transfer' && (
            <div className="flex flex-wrap gap-2">
              {opts.moveTo.map((a) => (
                <Chip key={a.id} on={pick === a.id} onClick={() => setPick(a.id)}>
                  {a.name}
                </Chip>
              ))}
            </div>
          )}
          {option === 'fromMine' && (
            <div>
              <div className="flex flex-wrap gap-2">
                {opts.fromAccounts.map((a) => (
                  <Chip key={a.id} on={pick === a.id} onClick={() => setPick(a.id)}>
                    {a.name}
                  </Chip>
                ))}
              </div>
              <p className="mt-2 text-[13px] text-sub">내 계좌끼리 옮긴 돈이라 수입에 넣지 않아요.</p>
            </div>
          )}
          {option === 'couple' && opts.couple && (
            <p className="text-[14px] text-sub">{opts.couple.name}에 넣은 돈은 커플 지출로 쳐요.</p>
          )}
          {option === 'skip' && <p className="text-[14px] text-sub">이 기록을 지워요.</p>}
          {twin && (
            <div className="flex items-center justify-between gap-4 rounded-field bg-fill px-4 py-3">
              <div className="min-w-0">
                <div className="text-[15px] font-semibold">같은 이동이면 하나만 남겨요</div>
                <div className="text-[13px] text-sub">{twinLine(twin.other)}</div>
                <div className="text-[13px] text-sub">{twin.other.kind === 'transfer' ? '켜면 이 기록을 지워요.' : '켜면 위 기록은 이 이동에 합쳐요.'}</div>
              </div>
              <Toggle on={merge} onChange={setMerge} label="같은 이동이면 하나만 남겨요" />
            </div>
          )}
          {option === 'dutch' &&
            (candidates.length ? (
              <div>
                <span className="mb-1 block text-[13px] font-medium text-sub">어느 지출을 나눠 냈나요?</span>
                <ul className="divide-y divide-line">
                  {candidates.map((e) => (
                    <li key={e.id}>
                      <button
                        type="button"
                        aria-pressed={pick === e.id}
                        onClick={() => setPick(e.id)}
                        className={cx('flex w-full items-center justify-between gap-3 px-2 py-3 text-left', pick === e.id && 'rounded-field bg-brand-soft')}
                      >
                        <span className="min-w-0 truncate text-[15px]">
                          <span className="num mr-2 text-sub">{shortDate(e.date)}</span>
                          <span className="font-semibold">{e.merchant || (e.categoryId ? catName.get(e.categoryId) : '') || '이름 없음'}</span>
                        </span>
                        <span className="num shrink-0 text-[15px] font-semibold">{won(leftOf(e))}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[13px] text-sub">고른 지출에서 받은 만큼 빼요.</p>
              </div>
            ) : (
              <p className="text-[14px] text-sub">이번 달에 이 금액을 연결할 지출이 없어요.</p>
            ))}

          {canLearn && (
            <div className="flex items-center justify-between gap-4 rounded-field bg-fill px-4 py-3">
              <div className="min-w-0">
                <div className="text-[15px] font-semibold">다음부터 같은 곳은 자동으로</div>
                <div className="truncate text-[13px] text-sub">
                  {option === 'skip' ? `‘${cur.merchant}’ 이름이 들어간 기록은 다음부터 남기지 않아요.` : `‘${cur.merchant}’ 기록은 다음부터 이렇게 넣어요.`}
                </div>
              </div>
              <Toggle on={learn} onChange={setLearn} label="다음부터 같은 곳은 자동으로" />
            </div>
          )}

          <div className="flex gap-2">
            <Button tone="plain" className="shrink-0 whitespace-nowrap" onClick={() => setSkipped(new Set(skipped).add(cur.id))}>
              다음에 할게요
            </Button>
            <Button full disabled={!choice} onClick={submit}>
              확인
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  )
}
