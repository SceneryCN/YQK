import { DurableObject } from 'cloudflare:workers'
import { ROOM_ROUTE, RoomProtocol } from './room.mjs'

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url)
    if (pathname === '/health') return new Response('OK', { headers: { 'Access-Control-Allow-Origin': '*' } })
    const route = ROOM_ROUTE.exec(pathname)
    if (!route) return new Response('Not found', { status: 404 })
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket required', { status: 426 })
    }
    return env.ROOMS.getByName(route[1]).fetch(request)
  },
}

export class WatchRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.room = new RoomProtocol(() => ctx.getWebSockets())
  }

  fetch(request) {
    const route = ROOM_ROUTE.exec(new URL(request.url).pathname)
    const [client, server] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(server)
    this.room.join(server, route[2])
    return new Response(null, { status: 101, webSocket: client })
  }

  webSocketMessage(socket, message) {
    this.room.message(socket, message)
  }

  webSocketClose(socket) {
    this.room.leave(socket)
  }

  webSocketError(socket) {
    socket.close(1011, 'WebSocket error')
  }
}
