// Tauri's events, inside the page: nothing else sends them in a browser, but the app listens for them.

export type UnlistenFn = () => void
export type EventCallback<T> = (event: { event: string; id: number; payload: T }) => void

const listeners = new Map<string, Set<EventCallback<never>>>()
let ids = 0

export async function listen<T>(event: string, handler: EventCallback<T>): Promise<UnlistenFn> {
  const set = listeners.get(event) ?? new Set()
  set.add(handler as EventCallback<never>)
  listeners.set(event, set)
  return () => void set.delete(handler as EventCallback<never>)
}

export async function emit(event: string, payload?: unknown): Promise<void> {
  for (const handler of listeners.get(event) ?? []) (handler as EventCallback<unknown>)({ event, id: ++ids, payload })
}
