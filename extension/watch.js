import { bindStunPicker } from './stun-picker.js'
import { applyUiScale, uiScale } from './appearance.js'
import { hasNativeDns } from './native-socket.js'
import { bindServiceCheck } from './service-check.js'
import {
  formatCode, getSettings, normalizeCode, openSignaling, parseEndpoint, PROFILES,
  readSettings, ROOM_PATTERN, storeSettings, TRANSPORT_ERROR, validateTurn,
} from './common.js'
import { createPeer, icePathLabel } from './rtc.js'

const byId = id => document.getElementById(id)
const video = byId('video')
const cinema = byId('cinema-main')
const layout = byId('layout')
const screen = byId('screen')
const message = byId('stage-message')
const controls = byId('player-bar')
const quality = byId('quality')
const qualityVideo = byId('quality-video')
const qualityAudio = byId('quality-audio')
const qualityPath = byId('quality-path')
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
const stunPicker = bindStunPicker(byId('viewer-stun-picker'), dialog)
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
  cinema.style.removeProperty('--video-ratio')
  video.style.removeProperty('object-view-box')
  setVolumePanel(false)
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
  trimVideoBorders(current)
  const media = [...reports.values()].find(report => report.type === 'inbound-rtp' && report.kind === 'video')
  const path = icePathLabel(reports, media)
  const audio = current.stream.getAudioTracks().length ? '标签页音频' : '无音频轨'
  const fps = media?.framesPerSecond ? Math.round(media.framesPerSecond) + ' fps' : ''
  qualityVideo.textContent = [video.videoWidth + ' × ' + video.videoHeight, fps].filter(Boolean).join(' · ')
  qualityAudio.textContent = audio
  qualityPath.textContent = path
  qualityPath.hidden = !path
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
    stunPicker.load(settings.stunUrl)
    turn.url.value = settings.turnUrl
    turn.user.value = settings.turnUser
    turn.password.value = settings.turnPassword
    byId('viewer-turn').open = Boolean(settings.stunUrl || settings.turnUrl)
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
      stunUrl: stunPicker.value(),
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

function fitVideo() {
  const { videoWidth, videoHeight } = video
  if (!video.srcObject || !videoWidth || !videoHeight) return
  const { horizontal = 0, vertical = 0 } = session?.crop ?? {}
  const ratio = videoWidth * (1 - 2 * horizontal) / (videoHeight * (1 - 2 * vertical))
  cinema.style.setProperty('--video-ratio', ratio)
  video.style.objectViewBox = horizontal || vertical
    ? 'inset(' + (vertical * 100) + '% ' + (horizontal * 100) + '%)'
    : 'none'
}

const sampleSize = 128
const sampleCanvas = document.createElement('canvas')
sampleCanvas.width = sampleCanvas.height = sampleSize
const sampleContext = CSS.supports('object-view-box', 'inset(1%)')
  ? sampleCanvas.getContext('2d', { willReadFrequently: true })
  : null

function trimVideoBorders(current) {
  if (!sampleContext || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return
  let pixels
  try {
    sampleContext.drawImage(video, 0, 0, sampleSize, sampleSize)
    pixels = sampleContext.getImageData(0, 0, sampleSize, sampleSize).data
  } catch {
    return
  }
  function darkLine(index, horizontal) {
    let brightPixels = 0
    // Ignore the corners so perpendicular borders do not mask the picture.
    for (let cross = 24; cross < sampleSize - 24; cross++) {
      const offset = 4 * (horizontal ? index * sampleSize + cross : cross * sampleSize + index)
      if (Math.max(pixels[offset], pixels[offset + 1], pixels[offset + 2]) > 20) brightPixels++
    }
    return brightPixels <= 2
  }
  function symmetricBorder(horizontal) {
    const limit = Math.floor(sampleSize / 5)
    let first = 0
    let last = 0
    while (first <= limit && darkLine(first, horizontal)) first++
    while (last <= limit && darkLine(sampleSize - 1 - last, horizontal)) last++
    if (first > limit || last > limit) return null
    if (Math.abs(first - last) > 2) return 0
    return Math.round((first + last) / 2) / sampleSize
  }
  const horizontal = symmetricBorder(false)
  const vertical = symmetricBorder(true)
  if (horizontal === null || vertical === null) return
  const previous = current.sample
  current.sample = { horizontal, vertical }
  // Agree on two consecutive frames before resizing the player.
  if (previous?.horizontal !== horizontal || previous?.vertical !== vertical) return
  if (current.crop?.horizontal === horizontal && current.crop?.vertical === vertical) return
  current.crop = current.sample
  fitVideo()
}

video.addEventListener('loadedmetadata', fitVideo)
video.addEventListener('resize', fitVideo)

const volume = byId('volume')
const volumeToggle = byId('volume-toggle')
const volumePanel = byId('volume-panel')
const volumeValue = byId('volume-value')
function setVolumePanel(open, returnFocus = false) {
  volumeToggle.setAttribute('aria-expanded', String(open))
  volumePanel.hidden = !open
  if (open) volume.focus({ preventScroll: true })
  else if (returnFocus) volumeToggle.focus({ preventScroll: true })
}

volumeToggle.addEventListener('click', () => setVolumePanel(volumePanel.hidden))
document.addEventListener('pointerdown', event => {
  if (!volumePanel.hidden && !volumeToggle.parentElement.contains(event.target)) setVolumePanel(false)
})
document.addEventListener('focusin', event => {
  if (!volumePanel.hidden && !volumeToggle.parentElement.contains(event.target)) setVolumePanel(false)
})
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !volumePanel.hidden) {
    event.preventDefault()
    setVolumePanel(false, true)
  }
})
function updateVolume() {
  video.volume = volume.valueAsNumber / 100
  const percent = volume.value + '%'
  volume.setAttribute('aria-valuetext', percent)
  volumeValue.textContent = percent
}
volume.addEventListener('input', updateVolume)
updateVolume()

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
  setVolumePanel(false)
  byId('fullscreen-label').textContent = document.fullscreenElement === screen ? '退出全屏' : '全屏'
})

window.addEventListener('pagehide', closeSession)
window.addEventListener('pageshow', event => {
  if (event.persisted && ROOM_PATTERN.test(code)) start()
})

if (ROOM_PATTERN.test(code)) start()
