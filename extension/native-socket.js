const bridge = globalThis.yiqikanRoomDns
export const hasNativeDns = typeof bridge?.connect === 'function'
let createNativeSocket

if (hasNativeDns) {
  const sockets = new Map()
  globalThis.yiqikanNativeSocketEvent = (id, type, data) => sockets.get(id)?.receive(type, data)

  class AndroidRoomSocket extends EventTarget {
    id = crypto.randomUUID()
    readyState = WebSocket.CONNECTING

    constructor(url) {
      super()
      sockets.set(this.id, this)
      bridge.connect(this.id, url)
    }

    send(data) {
      if (this.readyState === WebSocket.OPEN) bridge.send(this.id, data)
    }

    close() {
      if (!sockets.delete(this.id)) return
      bridge.disconnect(this.id)
      this.readyState = WebSocket.CLOSED
      queueMicrotask(() => this.dispatchEvent(new Event('close')))
    }

    receive(type, data) {
      if (type === 'open') {
        this.readyState = WebSocket.OPEN
      } else if (type === 'message') {
        this.dispatchEvent(new MessageEvent('message', { data }))
      } else if (type === 'close') {
        sockets.delete(this.id)
        this.readyState = WebSocket.CLOSED
        this.dispatchEvent(new Event('close'))
      }
    }
  }

  createNativeSocket = url => new AndroidRoomSocket(url)
}

export function roomSocket(url, secureDns) {
  if (secureDns && hasNativeDns) return createNativeSocket(url)
  return new WebSocket(url)
}
