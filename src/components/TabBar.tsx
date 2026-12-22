import { NavLink } from 'react-router-dom'
import { cx } from './ui'

const icon = (d: string) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
)
const TABS = [
  { to: '/records', label: '기록', icon: icon('M5 4h14v17l-3.5-2-3.5 2-3.5-2L5 21V4zM9 9h6M9 13h6') },
  { to: '/budget', label: '예산', icon: icon('M4 20V10M10 20V4M16 20v-7M21 20H3') },
  { to: '/', label: '홈', icon: icon('M4 11l8-7 8 7v9h-5v-6H9v6H4v-9z'), home: true },
  { to: '/assets', label: '자산', icon: icon('M3 9l9-5 9 5M5 9v9M19 9v9M9.5 12v6M14.5 12v6M3 20h18') },
  { to: '/settings', label: '설정', icon: icon('M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4') },
]

/** 하단 탭 5개. 가운데 홈 버튼이 떠 있다. */
export function TabBar() {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <ul className="mx-auto flex h-16 max-w-[480px] items-stretch">
        {TABS.map((t) => (
          <li key={t.to} className="flex-1">
            <NavLink
              to={t.to}
              end
              className={({ isActive }) =>
                cx('flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold', isActive ? 'text-brand' : 'text-faint')
              }
            >
              {({ isActive }) =>
                t.home ? (
                  <>
                    <span
                      className={cx(
                        '-mt-7 grid size-14 place-items-center rounded-full text-white shadow-lg shadow-brand/30 ring-4 ring-bg',
                        isActive ? 'bg-brand' : 'bg-ink',
                      )}
                    >
                      {t.icon}
                    </span>
                    <span>{t.label}</span>
                  </>
                ) : (
                  <>
                    {t.icon}
                    <span>{t.label}</span>
                  </>
                )
              }
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}
