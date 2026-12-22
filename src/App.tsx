import { useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { TabBar } from './components/TabBar'
import { Assets } from './pages/Assets'
import { Budget } from './pages/Budget'
import { Home } from './pages/Home'
import { Login } from './pages/Login'
import { Records } from './pages/Records'
import { Settings } from './pages/Settings'
import { useStore } from './store'

export function App() {
  const status = useStore((s) => s.status)
  const appName = useStore((s) => s.household?.appName)
  const notice = useStore((s) => s.notice)
  const clearNotice = useStore((s) => s.clearNotice)
  const init = useStore((s) => s.init)

  useEffect(() => {
    void init()
  }, [init])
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
