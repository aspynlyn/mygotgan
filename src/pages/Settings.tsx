import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Button, Card, Chip, ConfirmDialog, Page, Segmented, TextInput } from '../components/ui'
import { db } from '../data'
import { today } from '../lib/period'
import { inboxStatusLabel, receivedLabel, type InboxEntry } from '../lib/received'
import { currentSubscription, isStandalone, pushSupported, subscribePush, toKeys } from '../lib/push'
import { GROUP_LABEL, GROUPS, ROLE_LABEL, ROLES, type AccountRole, type GroupKey } from '../lib/types'
import { useData, useStore, type RuleTarget } from '../store'

const START_DAYS = [1, 10, 15, 20, 25]

export function Settings() {
  const { household, people, members, multi, categories, me } = useData()
  const s = useStore()
  const [leaving, setLeaving] = useState(false)
  const [groupKey, setGroupKey] = useState<GroupKey>('living')
  const customDay = !START_DAYS.includes(household.startDay)
  const [custom, setCustom] = useState(customDay)
  const shared = members.find((m) => m.kind === 'shared')
  const list = categories.filter((c) => c.groupKey === groupKey).sort((a, b) => a.sort - b.sort)

  return (
    <Page title="설정">
      <Card>
        <H>앱 이름</H>
        <CommitInput label="앱 이름" value={household.appName} maxLength={12} onCommit={(v) => s.updateHousehold({ appName: v })} />
        <P>화면 위에 보이는 이름이에요.</P>
      </Card>

      <Card>
        <H>한 달 시작일</H>
        <P>월급날로 맞추면 월급부터 다음 월급 전날까지가 한 달이에요.</P>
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
        <P>바꾸면 지난 기록도 새 기준으로 다시 묶여요.</P>
      </Card>

      <Card>
        <H>함께 쓰는 사람</H>
        <P>
          {multi
            ? '기록할 때 누가 썼는지, 누구 카드인지 고를 수 있어요.'
            : '사람을 추가하면 기록과 예산에 사람별 칸이 생겨요.'}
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

      <AccountsCard />

      <RulesCard />

      {db.createCollectToken && db.collectUrl && <CollectCard url={db.collectUrl} create={db.createCollectToken.bind(db)} />}
      {db.recentInbox && <RecentInboxCard householdId={household.id} />}
      {db.savePushSubscription && <PushCard householdId={household.id} memberId={me.id} />}

      {db.mode === 'local' && (
        <Card>
          <H>저장 위치</H>
          <P>이 기기의 브라우저에만 저장하고 있어요.</P>
          <Button
            tone="danger"
            full
            className="mt-4"
            onClick={() => {
              if (confirm('이 기기에 저장된 기록과 예산을 모두 지우고 처음 상태로 돌릴까요?')) void s.resetLocal()
            }}
          >
            처음 상태로 되돌리기
          </Button>
        </Card>
      )}

      <button className="self-center px-4 py-3 text-[14px] text-faint" onClick={() => setLeaving(true)}>
        로그아웃
      </button>
      <ConfirmDialog
        open={leaving}
        title="로그아웃할까요?"
        confirmLabel="로그아웃"
        onClose={() => setLeaving(false)}
        onConfirm={() => {
          setLeaving(false)
          void s.signOut()
        }}
      />
    </Page>
  )
}

/** 내 계좌: 거래가 어느 계좌에서 나갔는지로 생활비·커플·저축을 가른다. */
function AccountsCard() {
  const { activeAccounts } = useData()
  const s = useStore()
  const [name, setName] = useState('')
  const [role, setRole] = useState<AccountRole>('living')
  const [bank, setBank] = useState('')

  return (
    <Card>
      <H>내 계좌</H>
      <P>알림의 은행 이름과 카드 이름으로 어느 계좌인지 알아봐요. 계좌끼리 옮긴 돈은 지출이 아니에요.</P>
      {activeAccounts.length === 0 && (
        <Button tone="soft" full className="mt-3" onClick={() => s.addPresetAccounts()}>
          기본 계좌 만들기 (월급·생활비·커플·파킹)
        </Button>
      )}
      <ul className="mt-2 divide-y divide-line">
        {activeAccounts.map((a) => (
          <li key={a.id} className="flex flex-col gap-2 py-3">
            <div className="flex items-center gap-2">
              <CommitInput label="계좌 이름" value={a.name} maxLength={20} onCommit={(v) => s.updateAccount(a.id, { name: v })} className="flex-1" />
              <RowButton onClick={() => s.removeAccount(a.id)}>지우기</RowButton>
            </div>
            <div className="flex items-center gap-2 text-[13px]">
              <select
                value={a.role}
                onChange={(e) => s.updateAccount(a.id, { role: e.target.value as AccountRole })}
                aria-label={`${a.name} 역할`}
                className="h-9 rounded-xl bg-fill px-2 font-semibold outline-none"
              >
                {ROLES.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label}
                  </option>
                ))}
              </select>
              <div className="w-24">
                <CommitInput label={`${a.name} 은행`} value={a.bank} placeholder="은행" allowEmpty maxLength={10} onCommit={(v) => s.updateAccount(a.id, { bank: v })} className="h-9! text-[13px]" />
              </div>
              <div className="min-w-0 flex-1">
                <CommitInput
                  label={`${a.name} 알림 구분 글`}
                  value={a.matchText}
                  placeholder="알림 구분 글(선택)"
                  allowEmpty
                  maxLength={30}
                  onCommit={(v) => s.updateAccount(a.id, { matchText: v })}
                  className="h-9! text-[13px]"
                />
              </div>
            </div>
            <p className="text-[12px] text-sub">
              {ROLES.find((r) => r.key === a.role)?.hint}
              {a.balance !== null && ` · 잔액 ${a.balance.toLocaleString('ko-KR')}원`}
            </p>
          </li>
        ))}
      </ul>
      <form
        className="mt-2 flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) return
          s.addAccount({ name: name.trim(), role, bank: bank.trim() })
          setName('')
          setBank('')
        }}
      >
        <div className="flex gap-2">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="계좌 이름" aria-label="새 계좌 이름" maxLength={20} className="h-11 min-w-0 flex-1" />
          <select value={role} onChange={(e) => setRole(e.target.value as AccountRole)} aria-label="새 계좌 역할" className="h-13 w-28 shrink-0 rounded-field bg-fill px-3 text-[15px] outline-none">
            {ROLES.map((r) => (
              <option key={r.key} value={r.key}>
                {r.label}
              </option>
            ))}
          </select>
        </div>
        <TextInput value={bank} onChange={(e) => setBank(e.target.value)} placeholder="은행 (농협, 토스뱅크)" aria-label="새 계좌 은행" maxLength={10} className="h-11" />
        <Button tone="soft" full disabled={!name.trim()} className="h-11 text-[14px]">
          계좌 추가
        </Button>
      </form>
      <P>알림 구분 글: 같은 은행 계좌가 여러 개일 때 그 계좌 알림에만 있는 글. 예: 토스뱅크 체크카드</P>
    </Card>
  )
}

/** 자동 분류 규칙: 가게·받는 곳에 키워드가 들어가면 카테고리로 넣거나, 내 계좌 이동으로 보거나, 무시한다. */
function RulesCard() {
  const { rules, categories, activeCategories, accounts, activeAccounts } = useData()
  const s = useStore()
  const [keyword, setKeyword] = useState('')
  const [target, setTarget] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const catName = new Map(categories.map((c) => [c.id, c.name]))
  const accName = new Map(accounts.map((a) => [a.id, a.name]))
  const list = [...rules].sort((a, b) => a.keyword.localeCompare(b.keyword, 'ko'))
  const label = (r: (typeof rules)[number]) =>
    r.action === 'ignore'
      ? '기록 안 함'
      : r.action === 'transfer'
        ? `${accName.get(r.toAccountId ?? '') ?? '지운 계좌'}(으)로 이동`
        : (catName.get(r.categoryId ?? '') ?? '지운 카테고리')
  const parse = (v: string): RuleTarget | null =>
    v === 'ignore' ? { action: 'ignore' } : v.startsWith('c:') ? { action: 'category', categoryId: v.slice(2) } : v.startsWith('t:') ? { action: 'transfer', toAccountId: v.slice(2) } : null

  return (
    <Card>
      <H>자동 분류</H>
      <P>가게나 받는 곳 이름에 키워드가 있으면 그 카테고리로 넣어요.</P>
      {list.length > 0 && (
        <ul className="mt-2 divide-y divide-line">
          {list.map((r) => (
            <li key={r.id} className="flex items-center gap-2 py-1">
              <span className="min-w-0 flex-1 truncate text-[15px]">
                <span className="font-semibold">{r.keyword}</span>
                <span className="text-sub"> → {label(r)}</span>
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
          const t = parse(target)
          if (!keyword.trim() || !t) return
          const n = s.saveRule(keyword, t)
          setMsg(n ? `아직 분류 안 된 기록 ${n}건에도 바로 적용했어요.` : null)
          setKeyword('')
        }}
      >
        <div className="flex gap-2">
          <TextInput value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="키워드" aria-label="키워드" maxLength={30} className="h-11 min-w-0 flex-1" />
          <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="하는 일" className="h-13 w-36 shrink-0 rounded-field bg-fill px-3 text-[15px] outline-none">
            <option value="">하는 일</option>
            {GROUPS.map((g) => (
              <optgroup key={g.key} label={GROUP_LABEL[g.key]}>
                {activeCategories
                  .filter((c) => c.groupKey === g.key)
                  .map((c) => (
                    <option key={c.id} value={`c:${c.id}`}>
                      {c.name}
                    </option>
                  ))}
              </optgroup>
            ))}
            {activeAccounts.length > 0 && (
              <optgroup label="계좌로 이동">
                {activeAccounts.map((a) => (
                  <option key={a.id} value={`t:${a.id}`}>
                    {a.name}({ROLE_LABEL[a.role]})
                  </option>
                ))}
              </optgroup>
            )}
            <option value="ignore">기록 안 함</option>
          </select>
        </div>
        <Button tone="soft" full disabled={!keyword.trim() || !parse(target)} className="h-11 text-[14px]">
          규칙 추가
        </Button>
      </form>
      {msg && <P>{msg}</P>}
    </Card>
  )
}

/** 결제 알림을 이 기기의 마이곳간 앱 알림(웹 푸시)으로 받기. 누르면 마이곳간이 열린다. */
function PushCard({ householdId, memberId }: { householdId: string; memberId: string }) {
  const [state, setState] = useState<'loading' | 'unsupported' | 'denied' | 'off' | 'on'>('loading')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (!pushSupported() || !isStandalone()) return setState('unsupported')
    if (Notification.permission === 'denied') return setState('denied')
    // 이 기기 구독이 있으면 지금 계정으로 다시 저장해 둔다(지난번 저장이 실패했어도 켜진 표시와 실제가 맞게)
    void (async () => {
      try {
        const sub = await currentSubscription()
        if (!sub || Notification.permission !== 'granted') return setState('off')
        await db.savePushSubscription!(householdId, memberId, toKeys(sub))
        setState('on')
      } catch (e) {
        console.error(e)
        setState('off')
      }
    })()
  }, [householdId, memberId])

  const turnOn = async () => {
    setBusy(true)
    setErr(null)
    try {
      const keys = await subscribePush()
      if (!keys) return setState(Notification.permission === 'denied' ? 'denied' : 'off')
      await db.savePushSubscription!(householdId, memberId, keys)
      setState('on')
    } catch (e) {
      console.error(e)
      setErr('알림을 켜지 못했어요.')
    } finally {
      setBusy(false)
    }
  }

  const [test, setTest] = useState<string | null>(null)
  const sendTest = async () => {
    setBusy(true)
    setTest(null)
    try {
      const r = await db.testPush!()
      if (!r.length) setTest('저장된 기기가 없어요. 알림을 껐다가 다시 켜 주세요.')
      else
        setTest(
          r
            .map((x) => (x.status && x.status < 300 ? `보냈어요(${x.host} ${x.status})` : `못 보냈어요(${x.host || '서버'} ${x.status ?? ''} ${x.detail})`))
            .join('\n'),
        )
    } catch (e) {
      console.error(e)
      setTest(`못 보냈어요(${e instanceof Error ? e.message : String(e)})`)
    } finally {
      setBusy(false)
    }
  }

  const turnOff = async () => {
    setBusy(true)
    setErr(null)
    try {
      const sub = await currentSubscription()
      if (sub) {
        await db.removePushSubscription!(sub.endpoint)
        await sub.unsubscribe()
      }
      setState('off')
    } catch (e) {
      console.error(e)
      setErr('알림을 끄지 못했어요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <H>결제 알림</H>
      {state === 'unsupported' && <P>홈 화면에 추가한 마이곳간에서 켤 수 있어요.</P>}
      {state === 'denied' && <P>알림이 꺼져 있어요. 아이폰 설정 → 알림 → 마이곳간에서 허용해 주세요.</P>}
      {state === 'off' && <P>기록할 때마다 이 기기로 알림을 보내요.</P>}
      {state === 'on' && <P>이 기기로 알림을 받아요. 단축어의 알림 띄우기는 지워도 돼요.</P>}
      {err && <p className="mt-2 text-[13px] text-danger">{err}</p>}
      {state === 'on' && (
        <>
          <Button tone="soft" full className="mt-3" disabled={busy} onClick={() => void sendTest()}>
            시험 알림 보내기
          </Button>
          {test && <p className="mt-2 whitespace-pre-line break-all text-[13px] text-sub">{test}</p>}
        </>
      )}
      {(state === 'off' || state === 'on') && (
        <Button tone={state === 'on' ? 'plain' : 'soft'} full className={state === 'on' ? 'mt-2' : 'mt-3'} disabled={busy} onClick={() => void (state === 'on' ? turnOff() : turnOn())}>
          {state === 'on' ? '알림 끄기' : '결제 알림 받기'}
        </Button>
      )}
    </Card>
  )
}

/** 단축어가 알림을 보낼 주소와 수집 키. 키는 만들 때 한 번만 보인다. */
function CollectCard({ url, create }: { url: string; create: () => Promise<string> }) {
  const [token, setToken] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const make = async () => {
    if (!confirm('새 키를 만들면 이전 키는 막혀요. 만들까요?')) return
    setBusy(true)
    setErr(null)
    try {
      setToken(await create())
    } catch (e) {
      console.error(e)
      setErr('키를 만들지 못했어요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <H>단축어 연결</H>
      <P>단축어에 아래 주소와 키를 넣으면 토스·농협 알림이 자동으로 기록돼요.</P>
      <CopyRow label="주소" value={url} />
      {token && (
        <>
          <CopyRow label="키" value={token} />
          <P>키는 지금 한 번만 보여요.</P>
        </>
      )}
      {err && <p className="mt-2 text-[13px] text-danger">{err}</p>}
      <Button tone="soft" full className="mt-3" disabled={busy} onClick={() => void make()}>
        {token ? '키 다시 만들기' : '키 만들기'}
      </Button>
    </Card>
  )
}

const RECENT_LIMIT = 20

/** 단축어가 보낸 알림 최근 20개와 처리 결과. 알림은 왔는데 기록이 없을 때 원문을 복사해 보낼 수 있게 한다. */
function RecentInboxCard({ householdId }: { householdId: string }) {
  const [list, setList] = useState<InboxEntry[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setBusy(true)
    setErr(null)
    try {
      setList(await db.recentInbox!(householdId, RECENT_LIMIT))
    } catch (e) {
      console.error(e)
      setErr(`알림을 불러오지 못했어요(${e instanceof Error ? e.message : String(e)})`)
    } finally {
      setBusy(false)
    }
  }, [householdId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const t = today()
  return (
    <Card>
      <H>최근 받은 알림</H>
      <P>단축어가 보낸 알림을 어떻게 처리했는지 보여요. 누르면 원문 전체를 보고 복사할 수 있어요.</P>
      {err && <p className="mt-2 text-[13px] text-danger">{err}</p>}
      {list && list.length === 0 && <P>아직 받은 알림이 없어요.</P>}
      {list && list.length > 0 && (
        <ul className="mt-2 divide-y divide-line">
          {list.map((e) => {
            const s = inboxStatusLabel(e)
            const isOpen = open === e.id
            return (
              <li key={e.id} className="py-3">
                <button className="block w-full text-left" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : e.id)}>
                  <span className="flex items-center justify-between gap-2 text-[13px]">
                    <span className={s.alert ? 'font-semibold text-danger' : 'font-semibold text-ink'}>{s.label}</span>
                    <span className="num shrink-0 text-sub">{receivedLabel(e.receivedAt, t)}</span>
                  </span>
                  <span className={`mt-1 block whitespace-pre-line break-words break-keep text-[13px] leading-relaxed text-sub ${isOpen ? '' : 'line-clamp-2'}`}>{e.text}</span>
                </button>
                {isOpen && (
                  <button
                    onClick={() => {
                      void navigator.clipboard.writeText(e.text).then(() => {
                        setCopied(e.id)
                        setTimeout(() => setCopied(null), 1500)
                      })
                    }}
                    className="-ml-3 mt-1 h-10 rounded-xl px-3 text-[13px] font-semibold text-brand active:bg-fill"
                  >
                    {copied === e.id ? '복사됨' : '원문 복사'}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <Button tone="plain" full className="mt-3" disabled={busy} onClick={() => void refresh()}>
        {busy ? '불러오는 중' : '새로고침'}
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

const H = ({ children }: { children: ReactNode }) => <h2 className="text-[17px] font-semibold">{children}</h2>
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
  allowEmpty,
  ...p
}: {
  value: string
  onCommit: (v: string) => void
  label: string
  className?: string
  maxLength?: number
  inputMode?: 'numeric'
  placeholder?: string
  /** 비운 채로 저장할 수 있게 한다 */
  allowEmpty?: boolean
}) {
  const [v, setV] = useState<string | null>(null)
  return (
    <TextInput
      {...p}
      aria-label={label}
      value={v ?? value}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        const next = (v ?? value).trim()
        if ((next || allowEmpty) && next !== value) onCommit(next)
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
