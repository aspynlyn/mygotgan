import { useEffect, useState } from 'react'
import { today } from '../lib/period'
import { GROUPS, PAY_LABEL, type GroupKey, type PayMethod, type Tx } from '../lib/types'
import { useData, useStore } from '../store'
import { AmountInput, Button, Chip, Field, Sheet, TextInput, Toggle } from './ui'

export type TxDraft = { tx?: Tx; date?: string }

/** 소비 기록 입력/수정 시트 */
export function TxSheet({ draft, onClose }: { draft: TxDraft | null; onClose: () => void }) {
  const { categories, columns, people, multi, me } = useData()
  const saveTx = useStore((s) => s.saveTx)
  const deleteTx = useStore((s) => s.deleteTx)
  const saveRule = useStore((s) => s.saveRule)

  const [amount, setAmount] = useState(0)
  const [date, setDate] = useState(today())
  const [groupKey, setGroupKey] = useState<GroupKey>('variable')
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [memberId, setMemberId] = useState(me.id)
  const [payMethod, setPayMethod] = useState<PayMethod>('card')
  const [payMemberId, setPayMemberId] = useState(me.id)
  const [memo, setMemo] = useState('')
  const [excluded, setExcluded] = useState(false)
  const [learn, setLearn] = useState(true)

  const editing = draft?.tx
  useEffect(() => {
    if (!draft) return
    const t = draft.tx
    setAmount(t?.amount ?? 0)
    setDate(t?.date ?? draft.date ?? today())
    setGroupKey(categories.find((c) => c.id === t?.categoryId)?.groupKey ?? 'variable')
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
  const isSpend = groupKey === 'fixed' || groupKey === 'variable'
  const canSave = amount > 0 && !!categoryId && !!date
  // 미분류 기록에 처음 카테고리를 붙일 때, 같은 메모가 다음에 오면 자동으로 분류할지 묻는다.
  const canLearn = !!editing && !editing.categoryId && !!memo.trim()

  const save = () => {
    if (!canSave) return
    saveTx({
      id: editing?.id,
      amount,
      date,
      categoryId,
      // 혼자 쓸 때는 화면에 묻지 않고 본인으로 채운다.
      memberId: multi ? memberId : (editing?.memberId ?? me.id),
      payMethod,
      payMemberId: payMethod === 'card' ? (multi ? payMemberId : (editing?.payMemberId ?? me.id)) : null,
      memo: memo.trim(),
      excluded: isSpend && excluded,
    })
    if (canLearn && learn && categoryId) saveRule(memo.trim(), categoryId)
    onClose()
  }

  return (
    <Sheet open={!!draft} onClose={onClose} title={editing ? '기록 고치기' : '기록하기'}>
      <div className="flex flex-col gap-5 pt-2">
        <div className="flex items-baseline gap-1 border-b-2 border-line pb-2 focus-within:border-brand">
          <AmountInput
            value={amount}
            onChange={setAmount}
            placeholder="0"
            aria-label="금액"
            autoFocus={!editing}
            className="w-full min-w-0 bg-transparent text-[32px] font-bold"
          />
          <span className="text-[22px] font-bold">원</span>
        </div>

        <Field label="날짜">
          <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>

        <div>
          <span className="mb-2 block text-[13px] font-medium text-sub">구분</span>
          <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
            {[...GROUPS].reverse().map((g) => (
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
          <TextInput value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="어디서, 무엇을" maxLength={60} />
        </Field>

        {canLearn && (
          <div className="flex items-center justify-between gap-4 rounded-field bg-fill px-4 py-3">
            <div className="min-w-0">
              <div className="text-[15px] font-semibold">다음부터 자동으로 분류</div>
              <div className="text-[13px] text-sub">메모에 ‘{memo.trim()}’이(가) 들어가면 이 카테고리로 넣어요.</div>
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
