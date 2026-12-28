// 결제 알림을 그 사람의 기기들(마이곳간 웹앱)로 보낸다. 실패해도 기록에는 영향이 없다.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

export interface PushPayload {
  title: string
  body: string
  url: string
}

/** 기기 하나에 보낸 결과. 시험 알림 화면에 그대로 보여 준다 */
export interface PushResult {
  host: string
  status: number | null
  detail: string
}

export async function sendPush(sb: SupabaseClient, householdId: string, memberId: string, payload: PushPayload): Promise<PushResult[]> {
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')
  if (!publicKey || !privateKey) {
    console.error('push skipped: VAPID keys missing')
    return [{ host: '', status: null, detail: 'VAPID keys missing' }]
  }
  const subject = Deno.env.get('VAPID_SUBJECT') ?? 'https://mygotgan.vercel.app'
  const { data, error } = await sb.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('household_id', householdId).eq('member_id', memberId)
  if (error) {
    console.error('push list failed', error)
    return [{ host: '', status: null, detail: `list failed: ${error.message}` }]
  }
  return await Promise.all(
    (data ?? []).map(async (s): Promise<PushResult> => {
      const host = (() => {
        try {
          return new URL(s.endpoint as string).host
        } catch {
          return ''
        }
      })()
      try {
        const req = webpush.generateRequestDetails(
          { endpoint: s.endpoint as string, keys: { p256dh: s.p256dh as string, auth: s.auth as string } },
          JSON.stringify(payload),
          { vapidDetails: { subject, publicKey, privateKey }, TTL: 3600, urgency: 'high' },
        )
        const headers: Record<string, string> = {}
        for (const [k, v] of Object.entries(req.headers)) if (k.toLowerCase() !== 'content-length') headers[k] = String(v)
        const res = await fetch(req.endpoint, { method: req.method, headers, body: new Uint8Array(req.body as Uint8Array), signal: AbortSignal.timeout(5000) })
        // 앱을 지웠거나 알림을 끈 기기는 구독이 사라진다. 다음부터 보내지 않게 지운다.
        const detail = res.ok ? '' : (await res.text()).slice(0, 200)
        if (res.status === 404 || res.status === 410) await sb.from('push_subscriptions').delete().eq('id', s.id)
        else if (!res.ok) console.error('push failed', host, res.status, detail)
        return { host, status: res.status, detail }
      } catch (e) {
        console.error('push error', host, e)
        return { host, status: null, detail: e instanceof Error ? e.message : String(e) }
      }
    }),
  )
}
