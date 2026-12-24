import { useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { TabBar } from './components/TabBar'
import { Assets } from './pages/Assets'
import { Budget } from './pages/Budget'
import { Home } from './pages/Home'
import { Login } from './pages/Login'
import { Records } from './pages/Records'
import { Settings } from './pages/Settings'
import { today } from './lib/period'
import { useStore } from './store'

export function App() {
  const status = useStore((s) => s.status)
  const appName = useStore((s) => s.household?.appName)
  const notice = useStore((s) => s.notice)
  const clearNotice = useStore((s) => s.clearNotice)
  const init = useStore((s) => s.init)
  const refresh = useStore((s) => s.refresh)

  useEffect(() => {
    void init()
  }, [init])
  // 홈 화면 앱은 며칠씩 켜진 채로 남는다. 다시 보이거나 켜 둔 채 날짜가 바뀌면 서버 기록(알림으로 들어온 결제, 잔액)을 다시 받는다.
  // 다시 받은 데이터로 화면이 다시 그려지면서 오늘 날짜도 새로 계산된다.
  // 다시 받기에 성공했을 때만 그 날짜를 기억한다. 실패하면 1분 뒤 타이머가 다시 시도한다.
  useEffect(() => {
    let day = today()
    const reload = async () => {
      const d = today()
      if (await refresh()) day = d
    }
    const onShow = () => {
      if (document.visibilityState === 'visible') void reload()
    }
    const tick = setInterval(() => {
      if (document.visibilityState === 'visible' && today() !== day) void reload()
    }, 60000)
    document.addEventListener('visibilitychange', onShow)
    return () => {
      clearInterval(tick)
      document.removeEventListener('visibilitychange', onShow)
    }
  }, [refresh])
  useEffect(() => {
    if (appName) document.title = appName
  }, [appName])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(clearNotice, 4000)
    return () => clearTimeout(t)
  }, [notice, clearNotice])

  return (
    <>
      {status === 'loading' ? (
        <div className="grid h-full place-items-center text-sub">불러오는 중이에요</div>
      ) : status === 'signedOut' ? (
        <Login />
      ) : (
        <HashRouter>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/records" element={<Records />} />
            <Route path="/budget" element={<Budget />} />
            <Route path="/assets" element={<Assets />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          <TabBar />
        </HashRouter>
      )}
      {notice && (
        <div role="status" className="fixed inset-x-4 top-[calc(env(safe-area-inset-top)+12px)] z-[60] mx-auto max-w-[448px] rounded-field bg-ink px-4 py-3 text-[14px] font-medium text-white shadow-lg">
          {notice}
        </div>
      )}
    </>
  )
}
