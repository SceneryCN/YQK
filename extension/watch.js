import { applyUiScale, uiScale } from './appearance.js'
import { hasNativeDns } from './native-socket.js'
import { bindServiceCheck } from './service-check.js'
import {
  formatCode, getSettings, normalizeCode, openSignaling, parseEndpoint, PROFILES,
  readSettings, ROOM_PATTERN, storeSettings, TRANSPORT_ERROR, validateTurn,
} from './common.js'
import { createPeer } from './rtc.js'

const byId = id => document.getElementById(id)
const video = byId('video')
const layout = byId('layout')
const screen = byId('screen')
const message = byId('stage-message')
const controls = byId('player-bar')
const quality = byId('quality')
const retry = byId('retry')
const play = byId('play')
const leave = byId('leave')
const join = byId('join')
const input = byId('room-code')
const dialog = byId('connection-dialog')
const endpoint = byId('viewer-endpoint')
const scale = byId('viewer-ui-scale')
const secureDns = byId('viewer-secure-dns')
byId('viewer-dns-setting').hidden = !hasNativeDns
const settingsError = byId('settings-error')
const turn = {
  url: byId('viewer-turn-url'),
  user: byId('viewer-turn-user'),
  password: byId('viewer-turn-password'),
}

const url = new URL(location.href)
let code = normalizeCode(url.searchParams.get('room') ?? '')
let session

function show(mode, text, action) {
  screen.dataset.mode = mode
  message.hidden = false
  byId('state').textContent = text
  retry.hidden = action !== 'retry'
  play.hidden = action !== 'play'
}

function setJoined(joined) {
  layout.classList.toggle('joined', joined)
  join.hidden = joined
}

function closeSession() {
  const old = session
  session = undefined
  old?.signal?.close()
  old?.peer?.close()
  clearInterval(old?.stats)
  video.srcObject = null
  video.hidden = quality.hidden = controls.hidden = true
  leave.hidden = true
  if (document.fullscreenElement === screen) document.exitFullscreen().catch(() => {})
}

function fail(current, text) {
  if (session !== current) return
  closeSession()
  setJoined(false)
  show('error', text, 'retry')
}

async function start() {
  closeSession()
  const current = { stream: new MediaStream(), hasPlayed: false }
  session = current
  const roomLabel = byId('room-label')
  roomLabel.textContent = '房间 ' + formatCode(code)
  roomLabel.hidden = false
  leave.hidden = false
  input.value = formatCode(code)
  setJoined(true)
  show('connecting', '正在加入房间…')
  try {
    if (!(await readSettings()).endpoint) {
      fail(current, '请先填写房间服务地址。')
      await openSettings()
      return
    }
    const settings = await getSettings()
    if (session !== current) return
    let queue = Promise.resolve()
    current.signal = openSignaling({
      endpoint: settings.endpoint, code, role: 'viewer', secureDns: settings.secureDns,
      onMessage(signal) {
        queue = queue.then(() => handleSignal(current, settings, signal)).catch(() => {
          fail(current, TRANSPORT_ERROR)
        })
      },
      onClose() { fail(current, '房间服务连接已断开。') },
    })
    await current.signal.ready
    if (session === current) show('connecting', '正在接收共享画面…')
  } catch (error) {
    fail(current, error.message)
  }
}

async function handleSignal(current, settings, signal) {
  if (session !== current) return
  if (signal.type === 'host-left') {
    fail(current, '房主已停止共享。')
    return
  }
  if (signal.type === 'failed') {
    fail(current, TRANSPORT_ERROR)
    return
  }
  if (signal.type === 'paired') {
    current.pair = signal.pair
    current.peer = createPeer({
      role: 'viewer', settings, pair: current.pair, send: current.signal.send,
      onState(state) {
        if (session !== current) return
        if (state === 'disconnected') show('connecting', '正在恢复音视频连接…')
        if (state === 'connected' && video.srcObject && current.hasPlayed) {
          screen.dataset.mode = 'playing'
          message.hidden = true
        }
      },
      onFailure(error) { fail(current, error) },
      onTrack({ track }) {
        if (session !== current) return
        current.stream.addTrack(track)
        if (track.kind === 'video') {
          video.srcObject = current.stream
          video.hidden = false
          startPlayback(current)
        }
      },
    })
    current.stats = setInterval(() => renderStats(current), 1_500)
  }
  if (signal.type === 'signal' && current.pair === signal.pair) {
    await current.peer.receive(signal, PROFILES.cinema)
  }
}

async function startPlayback(current) {
  try {
    await video.play()
    if (session !== current) return
    current.hasPlayed = true
    controls.hidden = false
    screen.dataset.mode = 'playing'
    message.hidden = true
  } catch {
    if (session === current) show('ready', '已连接，点按播放', 'play')
  }
}

async function renderStats(current) {
  const reports = await current.peer.connection.getStats().catch(() => new Map())
  if (session !== current || !video.videoWidth) return
  const entries = [...reports.values()]
  const media = entries.find(report => report.type === 'inbound-rtp' && report.kind === 'video')
  const transport = entries.find(report => report.type === 'transport' && report.selectedCandidatePairId)
  const pair = transport && reports.get(transport.selectedCandidatePairId)
  const relayed = pair && [pair.localCandidateId, pair.remoteCandidateId]
    .some(id => reports.get(id)?.candidateType === 'relay')
  const path = pair ? (relayed ? 'TURN 中继' : '设备直连') : ''
  const audio = current.stream.getAudioTracks().length ? '标签页音频' : '无音频轨'
  const fps = media?.framesPerSecond ? Math.round(media.framesPerSecond) + ' fps' : ''
  quality.textContent = [video.videoWidth + ' × ' + video.videoHeight, fps, audio, path].filter(Boolean).join(' · ')
  quality.hidden = false
}

function showSettingsError(text = '') {
  settingsError.textContent = text
  settingsError.hidden = !text
}

async function openSettings() {
  showSettingsError()
  if (!dialog.open) dialog.showModal()
  try {
    const settings = await readSettings()
    if (!dialog.open) return
    endpoint.value = settings.endpoint
    scale.value = uiScale(settings.uiScale)
    secureDns.checked = Boolean(settings.secureDns)
    turn.url.value = settings.turnUrl
    turn.user.value = settings.turnUser
    turn.password.value = settings.turnPassword
    byId('viewer-turn').open = Boolean(settings.turnUrl)
  } catch (error) {
    showSettingsError(error.message)
  }
}

bindServiceCheck({
  input: endpoint, button: byId('viewer-check'), result: byId('viewer-service-feedback'), dialog,
  dnsSwitch: hasNativeDns ? secureDns : undefined, dnsShortcut: byId('viewer-secure-dns-settings'),
})

secureDns.addEventListener('change', async () => {
  try {
    await storeSettings({ secureDns: secureDns.checked })
  } catch (error) {
    secureDns.checked = !secureDns.checked
    showSettingsError(error.message)
  }
})

byId('open-settings').addEventListener('click', openSettings)
byId('close-settings').addEventListener('click', () => dialog.close())
byId('viewer-settings').addEventListener('submit', async event => {
  event.preventDefault()
  const save = byId('viewer-save')
  save.disabled = true
  try {
    const address = endpoint.value.trim() ? parseEndpoint(endpoint.value) : ''
    const settings = await readSettings()
    if (!address && (settings.endpoint || ROOM_PATTERN.test(code))) {
      throw new Error('请先填写房间服务地址。')
    }
    if (address && !globalThis.chrome?.storage?.local && !address.startsWith('wss:')) {
      throw new Error('客户端请使用以 wss:// 开头的房间服务地址。')
    }
    const size = uiScale(scale.value)
    await storeSettings({
      endpoint: address,
      uiScale: size,
      ...validateTurn(turn.url.value, turn.user.value, turn.password.value),
    })
    applyUiScale(size)
    dialog.close()
    if (!session && ROOM_PATTERN.test(code)) start()
  } catch (error) {
    showSettingsError(error.message)
  } finally {
    save.disabled = false
  }
})

join.addEventListener('submit', event => {
  event.preventDefault()
  const normalized = normalizeCode(input.value)
  const error = byId('join-error')
  if (!ROOM_PATTERN.test(normalized)) {
    error.textContent = '请输入完整的 12 位房间号。'
    error.hidden = false
    input.setAttribute('aria-invalid', 'true')
    input.focus()
    return
  }
  code = normalized
  url.searchParams.set('room', code)
  history.replaceState(null, '', url)
  start()
})

input.addEventListener('input', () => {
  input.removeAttribute('aria-invalid')
  byId('join-error').hidden = true
})
retry.addEventListener('click', start)
play.addEventListener('click', () => { if (session) startPlayback(session) })
leave.addEventListener('click', () => {
  closeSession()
  url.searchParams.delete('room')
  history.replaceState(null, '', url)
  code = ''
  byId('room-label').hidden = true
  setJoined(false)
  show('idle', '等待加入房间')
  input.focus()
})

const toggle = byId('toggle-play')
toggle.addEventListener('click', () => {
  if (!session) return
  if (video.paused) startPlayback(session)
  else video.pause()
})
for (const event of ['play', 'pause']) {
  video.addEventListener(event, () => { toggle.textContent = video.paused ? '播放' : '暂停' })
}

const sound = byId('toggle-sound')
sound.addEventListener('click', () => {
  video.muted = !video.muted
  sound.setAttribute('aria-pressed', String(video.muted))
  sound.textContent = video.muted ? '取消静音' : '静音'
})

const fullscreen = byId('fullscreen')
fullscreen.hidden = !document.fullscreenEnabled
fullscreen.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await screen.requestFullscreen()
  } catch {
    fullscreen.hidden = true
  }
})
document.addEventListener('fullscreenchange', () => {
  fullscreen.textContent = document.fullscreenElement ? '退出全屏' : '全屏'
})

window.addEventListener('pagehide', closeSession)
window.addEventListener('pageshow', event => {
  if (event.persisted && ROOM_PATTERN.test(code)) start()
})

if (ROOM_PATTERN.test(code)) start()
