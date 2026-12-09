import { hasNativeDns, roomSocket } from './native-socket.js'

export const DEFAULT_ENDPOINT = 'ws://127.0.0.1:18787'
export const ROOM_PATTERN = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$/
export const CLEANUP_TIMEOUT = 25_000
export const TRANSPORT_ERROR = '音视频连接超时。请重试，或在连接设置中配置 TURN 中继。'
export const DEFAULT_STUN_URLS = [
  'stun:stun.cloudflare.com:3478',
  'stun:stun.l.google.com:19302',
]
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

export const PROFILES = {
  cinema: { width: 1920, height: 1080, fps: 60, bitrate: 8_000_000, startKbps: 2_500, audio: 192_000 },
  balanced: { width: 1280, height: 720, fps: 30, bitrate: 3_000_000, startKbps: 1_200, audio: 128_000 },
}

export function roomCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)),
    value => ALPHABET[value % ALPHABET.length]).join('')
}

export function normalizeCode(code) {
  return code.toUpperCase().replace(/[\s-]+/g, '')
}

export function formatCode(code) {
  return code.match(/.{1,4}/g)?.join('-') ?? ''
}

export function parseEndpoint(input) {
  let url
  try {
    url = new URL(input.trim())
  } catch {
    throw new Error('请输入有效的 WebSocket 服务地址。')
  }
  const local = ['localhost', '127.0.0.1'].includes(url.hostname)
  if ((url.protocol !== 'wss:' && !(local && url.protocol === 'ws:')) ||
      url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new Error('请填写以 wss:// 开头的服务地址。本机可使用 ws://。')
  }
  return url.origin
}

const browserStorage = globalThis.chrome?.storage?.local
const VIEWER_STORAGE_KEY = 'watchRoomPreferences'

export async function readSettings() {
  const defaults = {
    endpoint: browserStorage ? DEFAULT_ENDPOINT : '',
    profile: 'cinema',
    uiScale: 100,
    secureDns: false,
    stunUrl: '',
    turnUrl: '',
    turnUser: '',
    turnPassword: '',
  }
  if (browserStorage) return browserStorage.get(defaults)
  return { ...defaults, ...JSON.parse(localStorage.getItem(VIEWER_STORAGE_KEY) ?? '{}') }
}

export async function storeSettings(settings) {
  if (browserStorage) return browserStorage.set(settings)
  localStorage.setItem(VIEWER_STORAGE_KEY, JSON.stringify({ ...await readSettings(), ...settings }))
}

export async function getSettings() {
  const settings = await readSettings()
  if (!settings.endpoint) throw new Error('请先填写房间服务地址。')
  return { ...settings, endpoint: parseEndpoint(settings.endpoint) }
}

export function validateStun(input) {
  const urls = [...new Set(input.trim().split(/\s+/).filter(Boolean))]
  if (!urls.length) return ''
  try {
    if (!urls.every(url => /^stuns?:[^/?#\s]+$/i.test(url))) throw new Error()
    const probe = new RTCPeerConnection({ iceServers: [{ urls }] })
    probe.close()
  } catch {
    throw new Error('请输入有效的 STUN 地址，多个地址用空格分隔。')
  }
  return urls.join(' ')
}

export function validateTurn(url, user, password) {
  const turnUrl = url.trim()
  if (!turnUrl) return { turnUrl: '', turnUser: '', turnPassword: '' }
  const turnUser = user.trim()
  const urls = turnUrl.split(/\s+/)
  if (!urls.every(value => /^turns?:[^/?#\s]+(?:\?transport=(?:udp|tcp))?$/i.test(value)) || !turnUser || !password) {
    throw new Error('请填写有效的 TURN 地址、用户名和密码。')
  }
  try {
    const probe = new RTCPeerConnection({ iceServers: [{ urls, username: turnUser, credential: password }] })
    probe.close()
  } catch {
    throw new Error('浏览器不接受这个 TURN 地址，请检查格式。')
  }
  return { turnUrl, turnUser, turnPassword: password }
}

export function iceServers(settings) {
  const urls = settings.stunUrl ? settings.stunUrl.split(/\s+/) : DEFAULT_STUN_URLS
  const servers = [{ urls }]
  if (settings.turnUrl) {
    servers.push({
      urls: settings.turnUrl.split(/\s+/),
      username: settings.turnUser,
      credential: settings.turnPassword,
    })
  }
  return servers
}

const ROOM_ERRORS = {
  missing: '房间不存在或已经结束，请确认房间号。',
  full: '房间已有一位观众。',
  exists: '房间号已被占用，请重新创建房间。',
  'host-left': '房主已停止共享。',
}

export function openSignaling({ endpoint, code, role, onMessage, onClose, secureDns = false }) {
  const socket = roomSocket(endpoint + '/rooms/' + code + '/' + role, secureDns)
  let accepted = false
  let closing = false
  let timeout
  const ready = new Promise((resolve, reject) => {
    function rejectHandshake(message, code) {
      clearTimeout(timeout)
      reject(Object.assign(new Error(message), { code }))
    }

    timeout = setTimeout(() => {
      rejectHandshake('房间服务响应超时，请检查连接设置。', 'timeout')
      close()
    }, 8_000)

    socket.addEventListener('message', event => {
      let message
      try {
        message = JSON.parse(event.data)
      } catch {}
      if (typeof message?.type !== 'string') {
        if (accepted) return
        rejectHandshake('房间服务返回了无效响应。', 'protocol')
        close()
        return
      }
      if (message.type === 'ready' && !accepted) {
        accepted = true
        clearTimeout(timeout)
        resolve()
      } else if (message.type === 'error' && !accepted) {
        rejectHandshake(ROOM_ERRORS[message.code] ?? '房间服务返回错误。', message.code)
        close()
      } else if (accepted && !closing) {
        onMessage(message)
      }
    })

    socket.addEventListener('close', () => {
      if (!accepted) {
        const message = secureDns && hasNativeDns
          ? '使用加密 DNS 时无法连接房间服务。请检查地址，或关闭加密 DNS 再试。'
          : '房间服务的 WebSocket 未连接。请检查服务地址，或换一个网络再试。'
        rejectHandshake(message, 'unreachable')
      } else if (!closing) {
        onClose()
      }
    })
  })

  function close() {
    closing = true
    clearTimeout(timeout)
    socket.close()
  }

  return {
    ready,
    close,
    send(message) {
      if (accepted && !closing && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(message))
      }
    },
  }
}
