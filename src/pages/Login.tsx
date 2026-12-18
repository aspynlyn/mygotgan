import { useState, type FormEvent } from 'react'
import { Button, Field, TextInput } from '../components/ui'
import { db } from '../data'
import { DEFAULT_APP_NAME } from '../lib/defaults'
import { useStore } from '../store'

export function Login() {
  const signIn = useStore((s) => s.signIn)
  const local = db.mode === 'local'
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [signUp, setSignUp] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      const pending = await signIn(local ? { name } : { email, password, signUp })
      if (pending) setMsg(pending)
    } catch (err) {
      console.error(err)
      setMsg(local ? '시작하지 못했어요.' : '로그인하지 못했어요. 메일과 비밀번호를 확인해 주세요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto flex min-h-full max-w-[480px] flex-col justify-between px-6 pb-[calc(env(safe-area-inset-bottom)+24px)] pt-[calc(env(safe-area-inset-top)+72px)]">
      <div>
        <img src="/icon.svg" alt="" className="size-16 rounded-[18px]" />
        <h1 className="mt-6 text-[28px] font-bold leading-tight">
          {DEFAULT_APP_NAME}
          <br />
          <span className="text-sub">오늘 쓸 돈부터 알려줄게요</span>
        </h1>
      </div>

      <form onSubmit={submit} className="flex flex-col gap-4">
        {local ? (
          <>
            <Field label="이름">
              <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="나" maxLength={10} autoComplete="nickname" />
            </Field>
            <p className="rounded-field bg-brand-soft px-4 py-3 text-[13px] leading-relaxed text-brand">
              아직 서버에 연결하지 않아서 기록이 이 기기의 브라우저에만 저장돼요. 브라우저 데이터를 지우면 함께 사라져요.
            </p>
          </>
        ) : (
          <>
            <Field label="메일">
              <TextInput type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </Field>
            <Field label="비밀번호">
              <TextInput
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={signUp ? 'new-password' : 'current-password'}
              />
            </Field>
          </>
        )}
        {msg && (
          <p role="alert" className="text-[14px] text-danger">
            {msg}
          </p>
        )}
        <Button full disabled={busy}>
          {local ? '시작하기' : signUp ? '가입하기' : '로그인'}
        </Button>
        {!local && (
          <button type="button" onClick={() => setSignUp(!signUp)} className="h-11 text-[14px] font-medium text-sub">
            {signUp ? '이미 계정이 있어요' : '처음이에요, 가입할게요'}
          </button>
        )}
      </form>
    </div>
  )
}
