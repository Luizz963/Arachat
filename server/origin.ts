// Which web pages may talk to this server.
//
// Browsers don't apply CORS to WebSockets, so the `cors` option alone doesn't protect anything:
// without this check, any website open in the browser could connect to 127.0.0.1:3001 and read or
// send your WhatsApp messages. Browsers always send an Origin header on WebSocket and cross-site
// requests, so checking it here closes that. A request with no Origin comes from a program on this
// computer (not a web page), which already has full access to your files anyway.

export const APP_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173']

export function isAllowedOrigin(origin: string | undefined) {
  if (origin === undefined) return true
  return APP_ORIGINS.includes(origin)
}
