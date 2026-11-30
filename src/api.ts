import { io, type Socket } from 'socket.io-client'

/** The online demo (`--mode demo`): invented chats running inside the page, no server needed. */
export const DEMO = import.meta.env.MODE === 'demo'

// The demo code is only loaded (and only bundled) in demo mode.
export const socket: Socket = DEMO
  ? (await import('./demo/socket')).createDemoSocket()
  : io('http://127.0.0.1:3001', {
      transports: ['websocket', 'polling'],
      autoConnect: true,
    })

type Reply = { ok?: boolean; error?: string }

/**
 * Emits an event and waits for the server's ack, but never forever: if the server dies or
 * takes longer than `timeoutMs`, it resolves with { ok: false, error } instead of hanging the UI.
 */
export function request<T extends object = Reply>(event: string, payload?: unknown, timeoutMs = 90_000) {
  return new Promise<T & Reply>((resolve) => {
    const done = (err: Error | null, res?: T & Reply) => {
      if (!err) {
        resolve((res ?? {}) as T & Reply)
        return
      }
      resolve({
        ok: false,
        error: socket.connected ? 'O servidor demorou demais para responder' : 'Sem conexão com o servidor',
      } as T & Reply)
    }
    if (payload === undefined) socket.timeout(timeoutMs).emit(event, done)
    else socket.timeout(timeoutMs).emit(event, payload, done)
  })
}

/** How long a text message may wait for the server before it counts as failed. */
export const SEND_TIMEOUT_MS = 20_000

/**
 * Like `request`, but fails right away when there's no connection. Socket.IO would keep the
 * event and send it after reconnecting: by then the person already saw "failed" and may have
 * sent it again, so the message would arrive twice.
 */
export function requestNow<T extends object = Reply>(event: string, payload: unknown, timeoutMs = SEND_TIMEOUT_MS) {
  if (!socket.connected) return Promise.resolve({ ok: false, error: 'Sem conexão com o servidor' } as T & Reply)
  return request<T>(event, payload, timeoutMs)
}
