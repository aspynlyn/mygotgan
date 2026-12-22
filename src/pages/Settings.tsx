import { useState, type ReactNode } from 'react'
import { Button, Card, Chip, Page, Segmented, TextInput } from '../components/ui'
import { db } from '../data'
import { GROUP_LABEL, GROUPS, type GroupKey } from '../lib/types'
import { useData, useStore } from '../store'

const START_DAYS = [1, 10, 15, 20, 25]

export function Settings() {
  const { household, people, members, multi, categories } = useData()
  const s = useStore()
  const [groupKey, setGroupKey] = useState<GroupKey>('variable')
  const customDay = !START_DAYS.includes(household.startDay)
  const [custom, setCustom] = useState(customDay)
  const shared = members.find((m) => m.kind === 'shared')
  const list = categories.filter((c) => c.groupKey === groupKey).sort((a, b) => a.sort - b.sort)

  return (
    <Page title="설정">
      <Card>
        <H>앱 이름</H>
        <CommitInput label="앱 이름" value={household.appName} maxLength={12} onCommit={(v) => s.updateHousehold({ appName: v })} />
        <P>화면 위에 보이는 이름이에요. 홈 화면 아이콘 이름은 추가할 때 직접 바꿀 수 있어요.</P>
      </Card>

      <Card>
        <H>한 달 시작일</H>
        <P>월급날에 맞추면 월급에서 월급까지를 한 달로 봐요.</P>
        <div className="mt-3 flex flex-wrap gap-2">
          {START_DAYS.map((d) => (
            <Chip
              key={d}
              on={!custom && household.startDay === d}
              onClick={() => {
                setCustom(false)
                s.updateHousehold({ startDay: d })
              }}
            >
              {d}일
            </Chip>
          ))}
          <Chip on={custom} onClick={() => setCustom(true)}>
            직접
          </Chip>
        </div>
        {custom && (
          <div className="mt-3 flex items-center gap-2">
            <CommitInput
              label="시작일 직접 입력"
              value={String(household.startDay)}
              inputMode="numeric"
              className="w-24 text-center"
              onCommit={(v) => {
                const n = Math.min(28, Math.max(1, Math.round(Number(v)) || 1))
                s.updateHousehold({ startDay: n })
              }}
            />
            <span className="text-[15px] text-sub">일 (1~28)</span>
          </div>
        )}
        <P>시작일을 바꾸면 지난 기록도 새 기준으로 다시 묶여요. 세워 둔 예산은 같은 달 이름으로 남아요.</P>
      </Card>

      <Card>
        <H>함께 쓰는 사람</H>
        <P>
          {multi
            ? '기록할 때 누가 썼는지, 누구 카드인지 고를 수 있어요.'
            : '지금은 혼자 써요. 사람을 추가하면 기록과 예산에 사람별 칸이 생겨요.'}
        </P>
        <ul className="mt-3 flex flex-col gap-2">
          {people.map((m) => (
            <li key={m.id} className="flex items-center gap-2">
              <CommitInput label={`${m.name} 이름`} value={m.name} maxLength={10} onCommit={(v) => s.renameMember(m.id, v)} />
              {m.userId ? (
                <span className="w-16 shrink-0 text-center text-[13px] font-semibold text-brand">나</span>
              ) : (
                <RowButton
                  onClick={() => {
                    const err = s.removeMember(m.id)
                    if (err) alert(err)
                  }}
                >
                  지우기
                </RowButton>
              )}
            </li>
          ))}
          {multi && shared && (
            <li className="flex items-center gap-2">
              <CommitInput label="공동 이름" value={shared.name} maxLength={10} onCommit={(v) => s.renameMember(shared.id, v)} />
              <span className="w-16 shrink-0 text-center text-[13px] text-sub">함께</span>
            </li>
          )}
        </ul>
        <AddRow placeholder="이름" button="사람 추가" onAdd={(v) => s.addMember(v)} />
      </Card>

      <Card>
        <H>카테고리</H>
        <div className="mt-3">
          <Segmented value={groupKey} onChange={setGroupKey} options={GROUPS.map((g) => ({ value: g.key, label: g.label.replace('지출', '') }))} />
        </div>
        <ul className="mt-3 flex flex-col gap-2">
          {list.map((c) => (
            <li key={c.id} className="flex items-center gap-2">
              <CommitInput
                label={`${c.name} 이름`}
                value={c.name}
                maxLength={10}
                className={c.archived ? 'text-faint line-through' : ''}
                onCommit={(v) => s.updateCategory(c.id, { name: v })}
              />
              {c.archived ? (
                <RowButton onClick={() => s.updateCategory(c.id, { archived: false })}>되살리기</RowButton>
              ) : (
                <RowButton onClick={() => s.removeCategory(c.id)}>지우기</RowButton>
              )}
            </li>
          ))}
        </ul>
        <AddRow placeholder="새 카테고리" button="추가" onAdd={(v) => s.addCategory(groupKey, v)} />
        <P>기록이나 예산에 쓰인 카테고리는 지우면 숨겨지기만 해요.</P>
      </Card>

      <RulesCard />

      {db.createCollectToken && db.collectUrl && <CollectCard url={db.collectUrl} create={db.createCollectToken.bind(db)} />}

      <Card>
        <H>저장 위치</H>
        <P>
          {db.mode === 'local'
            ? '이 기기의 브라우저에만 저장하고 있어요. 서버에 연결하면 다른 기기에서도 볼 수 있어요.'
            : '서버에 저장하고 있어요.'}
        </P>
        <div className="mt-4 flex flex-col gap-2">
          {db.mode === 'local' && (
            <Button
              tone="danger"
              full
              onClick={() => {
                if (confirm('이 기기에 저장된 기록과 예산을 모두 지우고 처음 상태로 돌릴까요?')) void s.resetLocal()
              }}
            >
              처음 상태로 되돌리기
            </Button>
          )}
          <Button tone="plain" full onClick={() => void s.signOut()}>
            로그아웃
          </Button>
        </div>
      </Card>
    </Page>
  )
}

/** 자동 분류 규칙: 메모에 키워드가 들어가면 그 카테고리로 넣는다. */
function RulesCard() {
  const { rules, categories, activeCategories } = useData()
  const s = useStore()
  const [keyword, setKeyword] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const catName = new Map(categories.map((c) => [c.id, c.name]))
  const list = [...rules].sort((a, b) => a.keyword.localeCompare(b.keyword, 'ko'))

  return (
    <Card>
      <H>자동 분류</H>
      <P>메모(가게 이름, 받는 사람)에 키워드가 들어가면 그 카테고리로 넣어요. 미분류 기록을 고칠 때도 만들 수 있어요.</P>
      {list.length > 0 && (
        <ul className="mt-2 divide-y divide-line">
          {list.map((r) => (
            <li key={r.id} className="flex items-center gap-2 py-1">
              <span className="min-w-0 flex-1 truncate text-[15px]">
                <span className="font-semibold">{r.keyword}</span>
                <span className="text-sub"> → {catName.get(r.categoryId) ?? '지운 카테고리'}</span>
              </span>
              <RowButton onClick={() => s.removeRule(r.id)}>지우기</RowButton>
            </li>
          ))}
        </ul>
      )}
      <form
        className="mt-3 flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!keyword.trim() || !categoryId) return
          const n = s.saveRule(keyword, categoryId)
          setMsg(n ? `미분류 기록 ${n}건에도 바로 넣었어요.` : null)
          setKeyword('')
        }}
      >
        <div className="flex gap-2">
          <TextInput value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="키워드" aria-label="키워드" maxLength={30} className="h-11 min-w-0 flex-1" />
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            aria-label="카테고리"
            className="h-13 w-36 shrink-0 rounded-field bg-fill px-3 text-[15px] outline-none"
          >
            <option value="">카테고리</option>
            {GROUPS.map((g) => (
              <optgroup key={g.key} label={GROUP_LABEL[g.key]}>
                {activeCategories
                  .filter((c) => c.groupKey === g.key)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </div>
        <Button tone="soft" full disabled={!keyword.trim() || !categoryId} className="h-11 text-[14px]">
          규칙 추가
        </Button>
      </form>
      {msg && <P>{msg}</P>}
    </Card>
  )
}

/** 단축어가 알림을 보낼 주소와 수집 키. 키는 만들 때 한 번만 보인다. */
function CollectCard({ url, create }: { url: string; create: () => Promise<string> }) {
  const [token, setToken] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const make = async () => {
    if (!confirm('새 키를 만들면 이전 키로는 더 이상 기록되지 않아요. 만들까요?')) return
    setBusy(true)
    setErr(null)
    try {
      setToken(await create())
    } catch (e) {
      console.error(e)
      setErr('키를 만들지 못했어요. 잠시 뒤에 다시 해 주세요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <H>단축어 연결</H>
      <P>토스·농협 알림을 단축어로 보내면 자동으로 기록해요. 단축어에 아래 주소와 키를 넣어 주세요.</P>
      <CopyRow label="주소" value={url} />
      {token && (
        <>
          <CopyRow label="키" value={token} />
          <P>키는 지금 한 번만 보여요. 단축어에 넣은 뒤에는 다시 볼 수 없어요.</P>
        </>
      )}
      {err && <p className="mt-2 text-[13px] text-danger">{err}</p>}
      <Button tone="soft" full className="mt-3" disabled={busy} onClick={() => void make()}>
        {token ? '키 다시 만들기' : '키 만들기'}
      </Button>
    </Card>
  )
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="mt-3 flex items-center gap-2">
      <span className="w-8 shrink-0 text-[13px] font-semibold text-sub">{label}</span>
      <code className="min-w-0 flex-1 truncate rounded-xl bg-fill px-3 py-2.5 text-[13px]">{value}</code>
      <button
        onClick={() => {
          void navigator.clipboard.writeText(value).then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          })
        }}
        className="h-10 shrink-0 rounded-xl px-3 text-[13px] font-semibold text-brand active:bg-fill"
      >
        {copied ? '복사됨' : '복사'}
      </button>
    </div>
  )
}

const H = ({ children }: { children: ReactNode }) => <h2 className="text-[17px] font-bold">{children}</h2>
const P = ({ children }: { children: ReactNode }) => <p className="mt-2 text-[13px] leading-relaxed text-sub">{children}</p>

function RowButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className="h-11 w-16 shrink-0 rounded-xl text-[13px] font-semibold text-sub active:bg-fill">
      {children}
    </button>
  )
}

/** 칸을 벗어나거나 엔터를 누르면 저장하는 입력 */
function CommitInput({
  value,
  onCommit,
  label,
  className,
  ...p
}: { value: string; onCommit: (v: string) => void; label: string; className?: string; maxLength?: number; inputMode?: 'numeric' }) {
  const [v, setV] = useState<string | null>(null)
  return (
    <TextInput
      {...p}
      aria-label={label}
      value={v ?? value}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        const next = (v ?? value).trim()
        if (next && next !== value) onCommit(next)
        setV(null)
      }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      className={`mt-0 h-11 ${className ?? ''}`}
    />
  )
}

function AddRow({ placeholder, button, onAdd }: { placeholder: string; button: string; onAdd: (v: string) => void }) {
  const [v, setV] = useState('')
  return (
    <form
      className="mt-3 flex gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (!v.trim()) return
        onAdd(v.trim())
        setV('')
      }}
    >
      <TextInput value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} aria-label={placeholder} maxLength={10} className="h-11" />
      <Button tone="soft" disabled={!v.trim()} className="h-11 shrink-0 px-4 text-[14px]">
        {button}
      </Button>
    </form>
  )
}
