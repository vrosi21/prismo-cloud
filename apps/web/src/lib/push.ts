import { api } from '../api'

// Notifications on this device (Web Push). The server sends reminders and
// the morning brief (apps/api/internal/push); the service worker
// (public/sw.js) shows them, also with the app closed. Turning them on
// asks the browser, subscribes at its push service with the server's key,
// and tells the server where to send.

export type PushState = 'unsupported' | 'blocked' | 'off' | 'on'

export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** The browser's subscription on this device, if there is one. */
async function current(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null
  const reg = await navigator.serviceWorker.getRegistration()
  return (await reg?.pushManager.getSubscription()) ?? null
}

export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  return (await current()) ? 'on' : 'off'
}

const keyBytes = (b64url: string) => {
  const s = atob(b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}

/** A name for this device in the list: "Android · Chrome (app)". */
export function deviceLabel(): string {
  const ua = navigator.userAgent
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'device'
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'browser'
  const app = window.matchMedia('(display-mode: standalone)').matches ? ' (app)' : ''
  return `${os} · ${browser}${app}`
}

export async function pushOn(): Promise<void> {
  if (!pushSupported()) throw new Error('this browser cannot show notifications')
  const allowed = await Notification.requestPermission()
  if (allowed !== 'granted') throw new Error('notifications are blocked for this site: allow them in the browser settings')
  const reg = await navigator.serviceWorker.ready
  const { key } = await api.pushKey()
  let sub = await reg.pushManager.getSubscription()
  // A subscription made with another key (a new server key) is replaced.
  const want = keyBytes(key)
  const have = sub?.options.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null
  if (sub && (!have || have.length !== want.length || have.some((b, i) => b !== want[i]))) {
    await sub.unsubscribe()
    sub = null
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want })
  const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } }
  await api.addPushDevice({ endpoint: json.endpoint, keys: json.keys, label: deviceLabel(), time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone })
}

/** Off on this device: the browser forgets it; the server drops it at the next send. */
export async function pushOff(): Promise<void> {
  const sub = await current()
  await sub?.unsubscribe()
}
