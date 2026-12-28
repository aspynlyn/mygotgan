import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { num, parseAmount } from '../lib/format'

const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ')
export { cx }

export function Card({ children, className, tone = 'bg-card' }: { children: ReactNode; className?: string; tone?: string }) {
  return <section className={cx('rounded-card p-5', tone, className)}>{children}</section>
}

export function Page({ title, right, children }: { title: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-full max-w-[480px] flex-col gap-3 px-4 pb-[calc(env(safe-area-inset-bottom)+152px)] pt-[calc(env(safe-area-inset-top)+16px)]">
      <header className="flex h-11 items-center justify-between px-1">
        <h1 className="text-[22px] font-semibold">{title}</h1>
        {right}
      </header>
      {children}
    </div>
  )
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'brand' | 'soft' | 'plain' | 'danger'; full?: boolean }
export function Button({ tone = 'brand', full, className, ...p }: BtnProps) {
  return (
    <button
      {...p}
      className={cx(
        'h-13 rounded-field px-5 text-[16px] font-semibold transition-[transform,background-color,opacity] duration-150 ease-out active:scale-[0.98] disabled:opacity-40',
        tone === 'brand' && 'bg-brand text-white',
        tone === 'soft' && 'bg-brand-soft text-brand',
        tone === 'plain' && 'bg-fill text-ink',
        tone === 'danger' && 'bg-danger-soft text-danger',
        full && 'w-full',
        className,
      )}
    />
  )
}

export function Chip({ on, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      {...p}
      className={cx(
        'h-10 shrink-0 rounded-full px-4 text-[15px] font-medium transition',
        on ? 'bg-brand text-white' : 'bg-fill text-sub',
        className,
      )}
    />
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}) {
  return (
    <div className="flex rounded-field bg-fill p-1" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx(
            'h-9 flex-1 rounded-[10px] text-[14px] font-semibold transition',
            o.value === value ? 'bg-card text-ink shadow-sm' : 'text-sub',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[13px] font-medium text-sub">{label}</span>
      {children}
    </label>
  )
}

export function TextInput({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...p}
      className={cx(
        'h-13 w-full rounded-field bg-fill px-4 text-[16px] outline-none placeholder:text-faint focus:ring-2 focus:ring-brand',
        className,
      )}
    />
  )
}

/** 쉼표가 찍히는 금액 입력. 값은 숫자로 주고받는다. */
export function AmountInput({
  value,
  onChange,
  className,
  ...p
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: number; onChange: (n: number) => void }) {
  return (
    <input
      {...p}
      inputMode="numeric"
      value={value ? num(value) : ''}
      onChange={(e) => onChange(parseAmount(e.target.value))}
      className={cx('num outline-none placeholder:text-faint', className)}
    />
  )
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={cx('relative h-8 w-13 shrink-0 rounded-full transition-colors duration-150 ease-out', on ? 'bg-brand' : 'bg-line')}
    >
      <span className={cx('absolute left-1 top-1 size-6 rounded-full bg-white shadow transition-transform duration-150 ease-out', on && 'translate-x-5')} />
    </button>
  )
}

/** 예산 진행 막대. 넘으면 빨강, 80% 넘으면 주황 */
export function ProgressBar({ value, max, className }: { value: number; max: number; className?: string }) {
  const ratio = max > 0 ? value / max : value > 0 ? 1 : 0
  const over = max > 0 ? value > max : value > 0
  return (
    <div
      className={cx('h-2.5 overflow-hidden rounded-full bg-fill', className)}
      role="progressbar"
      aria-valuenow={Math.round(ratio * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={cx('h-full rounded-full transition-[width,background-color] duration-300 ease-out', over ? 'bg-danger' : ratio >= 0.8 ? 'bg-warn' : 'bg-brand')}
        style={{ width: `${Math.min(100, Math.max(ratio > 0 ? 3 : 0, ratio * 100))}%` }}
      />
    </div>
  )
}

/** 아래에서 올라오는 시트 */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative flex max-h-[92dvh] w-full max-w-[480px] flex-col rounded-t-[28px] bg-card">
        <div className="flex items-center justify-between px-5 pb-2 pt-5">
          <h2 className="text-[19px] font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="닫기" className="-mr-2 grid size-10 place-items-center rounded-full text-sub">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="overflow-y-auto overflow-x-hidden overscroll-contain px-5 pb-[calc(env(safe-area-inset-bottom)+20px)]">{children}</div>
      </div>
    </div>
  )
}

/** 가운데 뜨는 확인 창. 되돌리기 어려운 동작(로그아웃 등) 전에 한 번 묻는다. */
export function ConfirmDialog({
  open,
  title,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  confirmLabel: string
  onConfirm: () => void
  onClose: () => void
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-8" role="alertdialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full max-w-[320px] rounded-[24px] bg-card px-5 pb-5 pt-7">
        <p className="text-center text-[17px] font-semibold">{title}</p>
        <div className="mt-6 flex gap-2">
          <Button tone="plain" full onClick={onClose}>
            취소
          </Button>
          <Button full onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-[15px] leading-relaxed text-sub">{children}</p>
}
