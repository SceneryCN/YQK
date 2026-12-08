import { ROOM_ROUTE, RoomProtocol } from './room.mjs'

const rooms = new Map()

function getRoom(code) {
  if (!rooms.has(code)) {
    const sockets = new Set()
    rooms.set(code, { sockets, protocol: new RoomProtocol(() => [...sockets]) })
  }
  return rooms.get(code)
}

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: Number(process.env.WATCH_PORT || 18787),
  fetch(request, server) {
    const { pathname } = new URL(request.url)
    if (pathname === '/health') {
      return new Response('OK', { headers: { 'Access-Control-Allow-Origin': '*' } })
    }
    const route = ROOM_ROUTE.exec(pathname)
    if (!route) return new Response('Not found', { status: 404 })
    if (server.upgrade(request, { data: { code: route[1], role: route[2] } })) return undefined
    return new Response('WebSocket required', { status: 426 })
  },
  websocket: {
    maxPayloadLength: 48_000,
    idleTimeout: 0,
    open(ws) {
      const { sockets, protocol } = getRoom(ws.data.code)
      const socket = {
        get readyState() { return ws.readyState },
        send: message => ws.send(message),
        close: (code, reason) => ws.close(code, reason),
        serializeAttachment: value => { ws.data.attachment = value },
        deserializeAttachment: () => ws.data.attachment,
      }
      ws.data.socket = socket
      sockets.add(socket)
      protocol.join(socket, ws.data.role)
    },
    message(ws, message) {
      rooms.get(ws.data.code)?.protocol.message(ws.data.socket, message)
    },
    close(ws) {
      const room = rooms.get(ws.data.code)
      if (!room) return
      room.sockets.delete(ws.data.socket)
      room.protocol.leave(ws.data.socket)
      if (!room.sockets.size) rooms.delete(ws.data.code)
    },
  },
})

console.log('一起看房间服务 · ' + server.url)
