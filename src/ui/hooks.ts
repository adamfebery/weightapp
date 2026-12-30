import { useEffect, useReducer, useState } from 'preact/hooks';
import type { Dataset } from '../core/types';
import { store } from '../data/store';
import { sync } from '../data/sync';

function useSubscription(subscribe: (fn: () => void) => () => void) {
  const [, render] = useReducer((n: number) => n + 1, 0);
  useEffect(() => subscribe(() => render(undefined as never)), []);
}

export function useData(): Dataset {
  useSubscription(store.subscribe);
  return store.dataset();
}

export function useSyncStatus() {
  useSubscription(sync.subscribe);
  return sync.status();
}

export type Route = 'today' | 'trends' | 'settings';
const readRoute = (): Route => {
  const hash = location.hash.slice(1);
  return hash === 'trends' || hash === 'settings' ? hash : 'today';
};
export function useRoute(): Route {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const update = () => {
      setRoute(readRoute());
      scrollTo(0, 0);
    };
    addEventListener('hashchange', update);
    return () => removeEventListener('hashchange', update);
  }, []);
  return route;
}

export interface Toast {
  text: string;
  action?: { label: string; run: () => void };
}
let current: Toast | null = null;
let hide: ReturnType<typeof setTimeout> | undefined;
const watchers = new Set<() => void>();
const setToast = (next: Toast | null) => {
  current = next;
  watchers.forEach((fn) => fn());
};
export function toast(text: string, action?: Toast['action']) {
  clearTimeout(hide);
  setToast({ text, action });
  hide = setTimeout(() => setToast(null), 6000);
}
export function useToast() {
  useSubscription((fn) => {
    watchers.add(fn);
    return () => void watchers.delete(fn);
  });
  return { toast: current, dismiss: () => setToast(null) };
}

/** Reads a typed number, or null when the box is empty or not a number. */
export function parseNum(text: string): number | null {
  const n = Number(text.trim().replace(',', '.'));
  return text.trim() === '' || !Number.isFinite(n) || n < 0 ? null : n;
}
export const asText = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));
