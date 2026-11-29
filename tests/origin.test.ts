import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Server } from 'socket.io'
import { io } from 'socket.io-client'
import { isAllowedOrigin } from '../server/origin.ts'

test('only the Chat Zap page (and programs on this computer) may connect', () => {
  assert.equal(isAllowedOrigin('http://localhost:5173'), true)
  assert.equal(isAllowedOrigin('http://127.0.0.1:5173'), true)
  assert.equal(isAllowedOrigin(undefined), true)
  assert.equal(isAllowedOrigin('https://evil.example'), false)
  assert.equal(isAllowedOrigin('http://localhost:5173.evil.example'), false)
  assert.equal(isAllowedOrigin('null'), false)
})

test('another website cannot open a WebSocket to the server and read your chats', async () => {
  const http = createServer()
  const server = new Server(http, { allowRequest: (req, callback) => callback(null, isAllowedOrigin(req.headers.origin)) })
  server.on('connection', (socket) => socket.emit('snapshot', 'chats'))
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
  const { port } = http.address() as AddressInfo
  const tryOrigin = (origin: string) =>
    new Promise<string>((resolve) => {
      const client = io(`http://127.0.0.1:${port}`, { transports: ['websocket'], extraHeaders: { Origin: origin }, reconnection: false, timeout: 2000 })
      const done = (result: string) => {
        client.close()
        resolve(result)
      }
      client.on('snapshot', () => done('connected'))
      client.on('connect_error', () => done('refused'))
      setTimeout(() => done('timeout'), 3000).unref()
    })
  try {
    assert.equal(await tryOrigin('https://evil.example'), 'refused')
    assert.equal(await tryOrigin('http://localhost:5173'), 'connected')
  } finally {
    server.close()
    http.close()
  }
})
