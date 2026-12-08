export const ROOM_ROUTE = /^\/rooms\/([23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12})\/(host|viewer)$/
const OPEN = 1
const MAX_MESSAGE = 48_000

function send(socket, message) {
  if (socket?.readyState === OPEN) socket.send(JSON.stringify(message))
}

export class RoomProtocol {
  constructor(peers) {
    this.peers = peers
  }

  find(role) {
    return this.peers().find(socket => socket.readyState === OPEN &&
      socket.deserializeAttachment()?.role === role)
  }

  join(socket, role) {
    const host = this.find('host')
    const viewer = this.find('viewer')
    const error = role === 'host' ? (host && 'exists') : (!host ? 'missing' : viewer && 'full')
    if (error) {
      send(socket, { type: 'error', code: error })
      socket.close(1008, error)
      return
    }
    socket.serializeAttachment(role === 'host'
      ? { role } : { role, pair: crypto.randomUUID(), messages: 0 })
    send(socket, { type: 'ready' })
    if (role === 'viewer') {
      const { pair } = socket.deserializeAttachment()
      send(socket, { type: 'paired', pair })
      send(host, { type: 'paired', pair })
    }
  }

  message(socket, raw) {
    const context = socket.deserializeAttachment()
    if (!context || typeof raw !== 'string' || raw.length > MAX_MESSAGE) return
    let message
    try { message = JSON.parse(raw) } catch { return }
    const viewer = this.find('viewer')
    const viewerContext = viewer?.deserializeAttachment()
    if (!viewerContext || message?.pair !== viewerContext.pair) return

    if (context.role === 'host' && message.type === 'dismiss') {
      send(viewer, { type: 'failed' })
      viewer.close(1000, 'dismissed')
      return
    }
    if (message.type !== 'signal' || !validSignal(context.role, message)) return
    if (viewerContext.messages >= 256) return
    viewer.serializeAttachment({ ...viewerContext, messages: viewerContext.messages + 1 })
    const target = context.role === 'host' ? viewer : this.find('host')
    send(target, { type: 'signal', kind: message.kind, pair: message.pair, data: message.data })
  }

  leave(socket) {
    const context = socket.deserializeAttachment()
    if (context?.role === 'viewer') {
      send(this.find('host'), { type: 'viewer-left', pair: context.pair })
    } else if (context?.role === 'host') {
      const viewer = this.find('viewer')
      if (!viewer) return
      send(viewer, { type: 'host-left' })
      viewer.close(1000, 'host-left')
    }
  }
}

function validSignal(role, { kind, data }) {
  if (!data || typeof data !== 'object') return false
  if (kind === 'ice') return typeof data.candidate === 'string' && data.candidate.length <= 2_000
  if (kind !== (role === 'host' ? 'offer' : 'answer')) return false
  return data.type === kind && typeof data.sdp === 'string' && data.sdp.length <= 32_000
}
