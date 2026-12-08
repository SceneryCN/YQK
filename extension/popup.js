import './appearance.js'
import { formatCode, normalizeCode, ROOM_PATTERN } from './common.js'

const byId = id => document.getElementById(id)
const create = byId('create')
const stop = byId('stop')
const copy = byId('copy-code')
const input = byId('room-code')
const notice = byId('notice')
let currentCode = ''
let running = false

const hostStatuses = {
  starting: '正在创建房间…',
  waiting: '等待朋友加入',
  connecting: '正在建立音视频连接…',
  live: '正在共享',
  reconnecting: '正在恢复连接…',
}

async function send(action, params = {}) {
  const result = await chrome.runtime.sendMessage({ to: 'background', action, ...params })
  if (!result.ok) throw new Error(result.error)
  return result
}

function showNotice(message) {
  if (notice.textContent === message && notice.hidden === !message) return
  notice.textContent = message
  notice.hidden = !message
}

function render(state) {
  const changed = currentCode !== (state.room ?? '')
  currentCode = state.room ?? ''
  byId('idle').hidden = !!state.room
  byId('hosting').hidden = !state.room
  if (state.room) {
    if (changed) byId('host-code').textContent = formatCode(state.room)
    const status = hostStatuses[state.status] ?? state.status
    const statusElement = byId('host-status')
    if (statusElement.textContent !== status) statusElement.textContent = status
    statusElement.classList.toggle('live', state.status === 'live')
    byId('host-detail').textContent = state.audio ? '将房间号发给一位朋友。' : '当前采集只有画面。'
  }
  if (state.notice) showNotice(state.notice)
}

async function refresh() {
  if (running) return
  try {
    const state = await send('status')
    if (!running) render(state)
  } catch (error) {
    if (!running) showNotice(error.message)
  }
}

create.addEventListener('click', async () => {
  running = create.disabled = true
  showNotice('')
  create.textContent = '正在采集…'
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab) throw new Error('没有找到可以共享的标签页。')
    render(await send('start', { tabId: tab.id }))
    if (currentCode) copy.focus()
  } catch (error) {
    showNotice(error.message)
  } finally {
    running = create.disabled = false
    create.textContent = '创建房间'
  }
})

stop.addEventListener('click', async () => {
  running = stop.disabled = true
  showNotice('')
  try {
    await send('stop')
    render({})
    create.focus()
  } catch (error) {
    showNotice(error.message)
  } finally {
    running = stop.disabled = false
  }
})

copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(formatCode(currentCode))
    showNotice('房间号已复制。')
  } catch {
    showNotice('无法访问剪贴板，请选中房间号手动复制。')
  }
})

byId('join').addEventListener('submit', async event => {
  event.preventDefault()
  const code = normalizeCode(input.value)
  const error = byId('join-error')
  if (!ROOM_PATTERN.test(code)) {
    error.textContent = '请输入完整的 12 位房间号。'
    error.hidden = false
    input.setAttribute('aria-invalid', 'true')
    input.focus()
    return
  }
  try {
    await chrome.tabs.create({ url: chrome.runtime.getURL('watch.html?room=' + code) })
    window.close()
  } catch {
    showNotice('无法打开播放器，请重试。')
  }
})

input.addEventListener('input', () => {
  input.removeAttribute('aria-invalid')
  byId('join-error').hidden = true
})

byId('settings').href = chrome.runtime.getURL('options.html')
await refresh()
create.disabled = false
setInterval(refresh, 1_000)
