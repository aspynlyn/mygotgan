// 마이곳간 결제 알림(웹 푸시). vite-plugin-pwa 가 만든 서비스 워커가 이 파일을 불러온다.
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }
  event.waitUntil(
    // 아이폰은 알림 아래에 "from 마이곳간"을 붙이니, 제목에는 기록 문장을 바로 넣는다
    self.registration.showNotification(data.title || '마이곳간', {
      body: data.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url: data.url || '/' },
    }),
  )
})

// 알림을 누르면 마이곳간을 연다. 이미 열려 있으면 그 창으로 가서 주소를 바꾼다.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href
  event.waitUntil(
    (async () => {
      // 열린 마이곳간 창이 있으면 그 창을 그 주소로 옮기고 앞으로 가져온다. 안 되면 새로 연다.
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const c of list) {
        try {
          const moved = 'navigate' in c ? await c.navigate(url) : null
          await (moved || c).focus()
          return
        } catch {
          // 이 창은 옮길 수 없다(서비스 워커가 맡지 않은 창 등). 다음 창이나 새 창으로.
        }
      }
      await self.clients.openWindow(url)
    })(),
  )
})
