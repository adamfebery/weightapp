import { PATHS } from '../core/docs';
import type { Rec } from '../core/types';
import { store } from './store';

interface PushConfig extends Rec { publicKey: string }
const DEVICE = 'device.v1';

export const pushKey = () => store.list<PushConfig>(PATHS.config).find((r) => r.id === 'push')?.publicKey ?? null;
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function deviceId(): string {
  const id = localStorage.getItem(DEVICE) ?? crypto.randomUUID();
  localStorage.setItem(DEVICE, id);
  return id;
}
const keyBytes = (key: string) =>
  Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function pushOn(): Promise<boolean> {
  if (!pushSupported()) return false;
  const reg = await navigator.serviceWorker.getRegistration();
  return Boolean(await reg?.pushManager.getSubscription());
}

function remember(sub: PushSubscription) {
  const id = deviceId();
  const subscription = JSON.parse(JSON.stringify(sub));
  const saved = store.list<Rec & { subscription: unknown }>(PATHS.push).find((r) => r.id === id);
  if (JSON.stringify(saved?.subscription) !== JSON.stringify(subscription)) {
    store.put(PATHS.push, { id, subscription } as never);
  }
}

export async function enablePush(): Promise<string | null> {
  const key = pushKey();
  if (!key) return 'Connect your data repository first, then sync.';
  if ((await Notification.requestPermission()) !== 'granted') return 'Notifications are blocked. Allow them in the site settings.';
  const reg = await navigator.serviceWorker.ready;
  remember(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
  return null;
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  await (await reg?.pushManager.getSubscription())?.unsubscribe();
  store.remove(PATHS.push, deviceId());
}

/** Browsers can replace a subscription, so the saved one is refreshed on launch. */
export async function refreshPush() {
  if (!pushSupported() || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) remember(sub);
}
