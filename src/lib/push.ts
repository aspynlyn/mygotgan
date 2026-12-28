// 웹 푸시(결제 알림). 아이폰은 홈 화면에 추가한 웹앱(iOS 16.4 이상)에서만 된다.

/** 서버(collect)가 푸시에 서명하는 키의 공개 쪽. 공개해도 되는 값이다. */
export const VAPID_PUBLIC_KEY = 'BFCpWIbO6aNa08CYh4M1jrDmvR31NwAi5uItF7Jy7SaaAgcjD4vtJ9jDCbZewwg1trx_0pNd-W9QbDmIpUwamyw'

export interface PushKeys {
  endpoint: string
  p256dh: string
  auth: string
}

export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

/** 홈 화면에 추가해서 연 앱인지(아이폰은 이때만 알림을 받을 수 있다) */
export function isStandalone(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
}

function keyBytes(base64url: string): Uint8Array {
  const b64 = base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64url.length % 4)) % 4)
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
}

function toBase64url(buf: ArrayBuffer | null): string {
  if (!buf) return ''
  return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function toKeys(sub: PushSubscription): PushKeys {
  return { endpoint: sub.endpoint, p256dh: toBase64url(sub.getKey('p256dh')), auth: toBase64url(sub.getKey('auth')) }
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null
  const reg = await navigator.serviceWorker.ready
  return reg.pushManager.getSubscription()
}

/** 알림 허용을 묻고 이 기기를 구독한다. 허용하지 않으면 null */
export async function subscribePush(): Promise<PushKeys | null> {
  if (!pushSupported()) return null
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') return null
  const reg = await navigator.serviceWorker.ready
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) as BufferSource }))
  return toKeys(sub)
}
