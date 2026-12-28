import { useEffect, useMemo, useState } from 'react'
import { frequentItems, keptToAccount, type FrequentItem } from '../lib/calc'
import { won } from '../lib/format'
import { today } from '../lib/period'
import { GROUPS, PAY_LABEL, ROLE_LABEL, SPEND_GROUPS, type GroupKey, type PayMethod, type Tx } from '../lib/types'
import { useData, useStore } from '../store'
import { AmountInput, Button, Chip, Field, Sheet, TextInput, Toggle } from './ui'

export type TxDraft = { tx?: Tx; date?: string }

/** 소비 기록 입력/수정 시트 */
export function TxSheet({ draft, onClose }: { draft: TxDraft | null; onClose: () => void }) {
  const { categories, columns, people, multi, me, activeAccounts, accounts, transactions } = useData()
  const saveTx = useStore((s) => s.saveTx)
  const deleteTx = useStore((s) => s.deleteTx)
  const saveRule = useStore((s) => s.saveRule)

  const [amount, setAmount] = useState(0)
  const [date, setDate] = useState(today())
  const [groupKey, setGroupKey] = useState<GroupKey>('living')
  const [accountId, setAccountId] = useState<string | null>(null)
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [memberId, setMemberId] = useState(me.id)
  const [payMethod, setPayMethod] = useState<PayMethod>('card')
  const [payMemberId, setPayMemberId] = useState(me.id)
  const [memo, setMemo] = useState('')
  const [excluded, setExcluded] = useState(false)
  const [learn, setLearn] = useState(true)

  const editing = draft?.tx
  // 새 기록일 때만 지난 손 입력에서 자주 쓰는 항목을 뽑는다
  const frequent = useMemo(
    () => (draft && !editing ? frequentItems(transactions, { categories, accounts }, today()) : []),
    [draft, editing, transactions, categories, accounts],
  )
  // 누르면 칸만 채운다. 날짜는 그대로 두고 저장은 기록하기로 한다
  const fill = (i: FrequentItem) => {
    setGroupKey(i.groupKey)
    setCategoryId(i.categoryId)
    setAccountId(i.accountId)
    setMemo(i.memo)
    setAmount(i.amount)
    setPayMethod(i.payMethod)
  }
  useEffect(() => {
    if (!draft) return
    const t = draft.tx
    setAmount(t?.amount ?? 0)
    setDate(t?.date ?? draft.date ?? today())
    // 카테고리 없는 입금(확인 전 입금, 더치페이)은 수입 구분으로 연다. 지출로 바뀌지 않게
    setGroupKey(categories.find((c) => c.id === t?.categoryId)?.groupKey ?? (t?.kind === 'income' ? 'income' : 'living'))
    setAccountId(t ? t.accountId : (activeAccounts.find((a) => a.role === 'living')?.id ?? null))
    setCategoryId(t?.categoryId ?? null)
    setMemberId(t?.memberId ?? me.id)
    setPayMethod(t?.payMethod ?? 'card')
    setPayMemberId(t?.payMemberId ?? me.id)
    setMemo(t?.memo ?? '')
    setExcluded(t?.excluded ?? false)
    setLearn(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft])

  // 숨긴 카테고리라도 수정 중인 기록이 쓰고 있으면 보여준다.
  const options = categories
    .filter((c) => c.groupKey === groupKey && (!c.archived || c.id === editing?.categoryId))
    .sort((a, b) => a.sort - b.sort)
  const isTransfer = editing?.kind === 'transfer'
  const isSpend = SPEND_GROUPS.includes(groupKey)
  // 커플통장 안에서 쓴 돈은 별도 장부라 카테고리 없이도 저장한다
  const inCouple = groupKey !== 'income' && accounts.find((a) => a.id === accountId)?.role === 'couple'
  const canSave = amount > 0 && !!date && (isTransfer || !!categoryId || inCouple)
  // 알림으로 들어온 기록에 처음 카테고리를 붙일 때, 같은 가게면 다음부터 자동으로 분류할지 묻는다.
  const canLearn = !!editing && !isTransfer && !editing.categoryId && !!editing.merchant
  const accName = (id: string | null) => accounts.find((a) => a.id === id)?.name ?? '계좌 없음'

  const save = () => {
    if (!canSave) return
    const kind = isTransfer ? 'transfer' : groupKey === 'income' ? 'income' : 'expense'
    saveTx({
      id: editing?.id,
      amount,
      date,
      kind,
      accountId,
      review: false,
      categoryId: isTransfer ? null : categoryId,
      // 커플통장 입금을 다른 카테고리·수입·다른 계좌로 고치면 받는 계좌를 지워 커플 입금으로 세지 않는다. 이동은 그대로 둔다.
      ...(isTransfer ? {} : { toAccountId: keptToAccount(editing, { kind, accountId, categoryId }, { categories, accounts }) }),
      // 카테고리를 골라 저장하면 더치페이 연결을 푼다(수입으로도 세고 지출에서도 빼는 일이 없게).
      offsetOf: null,
      // 혼자 쓸 때는 화면에 묻지 않고 본인으로 채운다.
      memberId: multi ? memberId : (editing?.memberId ?? me.id),
      payMethod,
      payMemberId: payMethod === 'card' ? (multi ? payMemberId : (editing?.payMemberId ?? me.id)) : null,
      memo: memo.trim(),
      excluded: isSpend && excluded,
    })
    if (canLearn && learn && categoryId) saveRule(editing!.merchant, { action: 'category', categoryId }, true)
    onClose()
  }

  return (
    <Sheet open={!!draft} onClose={onClose} title={editing ? '기록 고치기' : '기록하기'}>
      <div className="flex flex-col gap-5 pt-2">
        {frequent.length > 0 && (
          <div>
            <span className="mb-2 block text-[13px] font-medium text-sub">자주 쓰는 항목</span>
            <div className="-mx-5 flex gap-2 overflow-x-auto overscroll-x-contain px-5 pb-1">
              {frequent.map((i) => (
                <Chip key={i.key} className="whitespace-nowrap" onClick={() => fill(i)}>
                  <span className="inline-block max-w-[10rem] truncate align-bottom">{i.label}</span>
                  <span className="ml-1 text-[12px] opacity-60">{won(i.amount)}</span>
                </Chip>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-baseline gap-1 border-b-2 border-line pb-2 focus-within:border-brand">
          <AmountInput
            value={amount}
            onChange={setAmount}
            placeholder="0"
            aria-label="금액"
            autoFocus={!editing}
            className="w-full min-w-0 bg-transparent text-[32px] font-semibold"
          />
          <span className="text-[22px] font-semibold">원</span>
        </div>

        <Field label="날짜">
          <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>

        {editing?.merchant && (
          <div className="flex items-baseline justify-between gap-3 rounded-field bg-fill px-4 py-3">
            <span className="text-[13px] font-medium text-sub">가게</span>
            <span className="min-w-0 truncate text-[15px] font-semibold">{editing.merchant}</span>
          </div>
        )}
        {editing?.canceledAt && (
          <p className="rounded-field bg-danger-soft px-4 py-3 text-[14px] font-semibold text-danger">취소된 결제라 합계에 넣지 않아요.</p>
        )}

        {isTransfer ? (
          <div className="rounded-field bg-fill px-4 py-3">
            <div className="text-[13px] font-medium text-sub">내 계좌끼리 옮긴 돈</div>
            <div className="mt-0.5 text-[15px] font-semibold">
              {accName(editing!.accountId)} → {accName(editing!.toAccountId)}
            </div>
            <div className="mt-1 text-[13px] text-sub">지출이 아니라서 쓴 돈에 넣지 않아요.</div>
          </div>
        ) : (
          <>
          <div>
            <span className="mb-2 block text-[13px] font-medium text-sub">구분</span>
            <div className="-mx-5 flex gap-2 overflow-x-auto overscroll-x-contain px-5 pb-1">
              {GROUPS.map((g) => (
                <Chip
                  key={g.key}
                  on={g.key === groupKey}
                  onClick={() => {
                    setGroupKey(g.key)
                    setCategoryId(null)
                  }}
                >
                  {g.label}
                </Chip>
              ))}
            </div>
          </div>

          <div>
            <span className="mb-2 block text-[13px] font-medium text-sub">종류</span>
            <div className="flex flex-wrap gap-2">
              {options.map((c) => (
                <Chip key={c.id} on={c.id === categoryId} onClick={() => setCategoryId(c.id)}>
                  {c.name}
                </Chip>
              ))}
              {!options.length && <p className="text-[14px] text-sub">설정에서 카테고리를 추가해 주세요.</p>}
            </div>
          </div>
          </>
        )}

        {multi && (
          <div>
            <span className="mb-2 block text-[13px] font-medium text-sub">누가</span>
            <div className="flex flex-wrap gap-2">
              {columns.map((m) => (
                <Chip key={m.id} on={m.id === memberId} onClick={() => setMemberId(m.id)}>
                  {m.name}
                </Chip>
              ))}
            </div>
          </div>
        )}

        {activeAccounts.length > 0 && !isTransfer && (
          <div>
            <span className="mb-2 block text-[13px] font-medium text-sub">{groupKey === 'income' ? '들어온 계좌' : '나간 계좌'}</span>
            <div className="flex flex-wrap gap-2">
              {activeAccounts.map((a) => (
                <Chip key={a.id} on={a.id === accountId} onClick={() => setAccountId(a.id)}>
                  {a.name}
                  <span className="ml-1 text-[12px] opacity-60">{ROLE_LABEL[a.role]}</span>
                </Chip>
              ))}
            </div>
          </div>
        )}

        <div>
          <span className="mb-2 block text-[13px] font-medium text-sub">결제수단</span>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(PAY_LABEL) as PayMethod[]).map((k) => (
              <Chip key={k} on={k === payMethod} onClick={() => setPayMethod(k)}>
                {PAY_LABEL[k]}
              </Chip>
            ))}
          </div>
          {multi && payMethod === 'card' && (
            <div className="mt-3">
              <span className="mb-2 block text-[13px] font-medium text-sub">누구 카드</span>
              <div className="flex flex-wrap gap-2">
                {people.map((m) => (
                  <Chip key={m.id} on={m.id === payMemberId} onClick={() => setPayMemberId(m.id)}>
                    {m.name} 카드
                  </Chip>
                ))}
              </div>
            </div>
          )}
        </div>

        <Field label="메모">
          <TextInput value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="나만 보는 메모" maxLength={60} />
        </Field>

        {canLearn && !!categoryId && (
          <div className="flex items-center justify-between gap-4 rounded-field bg-fill px-4 py-3">
            <div className="min-w-0">
              <div className="text-[15px] font-semibold">다음부터 자동으로 분류</div>
              <div className="text-[13px] text-sub">‘{editing!.merchant}’에서 결제하면 다음부터 이 카테고리로 넣어요.</div>
            </div>
            <Toggle on={learn} onChange={setLearn} label="다음부터 자동으로 분류" />
          </div>
        )}

        {isSpend && (
          <div className="flex items-center justify-between gap-4 rounded-field bg-fill px-4 py-3">
            <div>
              <div className="text-[15px] font-semibold">예산에서 빼기</div>
              <div className="text-[13px] text-sub">가끔 나가는 큰돈은 이번 달 예산 계산에 넣지 않아요.</div>
            </div>
            <Toggle on={excluded} onChange={setExcluded} label="예산에서 빼기" />
          </div>
        )}

        <div className="flex gap-2">
          {editing && (
            <Button
              tone="danger"
              className="shrink-0 whitespace-nowrap"
              onClick={() => {
                if (confirm('이 기록을 지울까요?')) {
                  deleteTx(editing.id)
                  onClose()
                }
              }}
            >
              지우기
            </Button>
          )}
          <Button full disabled={!canSave} onClick={save}>
            {editing ? '고치기' : '기록하기'}
          </Button>
        </div>
      </div>
    </Sheet>
  )
}

export function Fab({ onClick }: { onClick: () => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+84px)] z-30 mx-auto flex max-w-[480px] justify-end px-4">
      <button
        onClick={onClick}
        aria-label="기록하기"
        className="pointer-events-auto flex h-13 items-center gap-1.5 rounded-full bg-brand pl-4 pr-5 text-[16px] font-semibold text-white shadow-lg shadow-brand/30 active:scale-95"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
          <path d="M12 5v14M5 12h14" />
        </svg>
        기록
      </button>
    </div>
  )
}
