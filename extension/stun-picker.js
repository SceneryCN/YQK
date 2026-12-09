import { DEFAULT_STUN_URLS, validateStun } from './common.js'
import { STUN_PRESETS } from './stun-presets.js'

const CUSTOM = 'custom'
const CONCURRENCY = 8
const PROBE_TIMEOUT = 4_500

export async function probeStun(url, signal) {
  if (signal?.aborted) return null
  let connection
  try {
    connection = new RTCPeerConnection({ iceServers: [{ urls: url }] })
  } catch {
    return null
  }

  return new Promise(resolve => {
    const start = performance.now()
    let finished = false

    function finish(elapsed) {
      if (finished) return
      finished = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      connection.onicecandidate = null
      connection.close()
      resolve(elapsed)
    }

    const abort = () => finish(null)
    const timer = setTimeout(abort, PROBE_TIMEOUT)
    signal?.addEventListener('abort', abort, { once: true })
    connection.onicecandidate = ({ candidate }) => {
      if (!candidate) finish(null)
      else if (candidate.type === 'srflx') finish(Math.max(1, Math.round(performance.now() - start)))
    }

    try {
      connection.createDataChannel('stun-probe')
      connection.createOffer()
        .then(offer => finished ? undefined : connection.setLocalDescription(offer))
        .catch(abort)
    } catch {
      abort()
    }
  })
}

export function bindStunPicker(element, dialog) {
  const select = element.querySelector('select')
  const button = element.querySelector('button')
  const input = element.querySelector('input')
  const custom = element.querySelector('.stun-custom')
  const feedback = element.querySelector('.stun-feedback')
  const options = new Map()
  const results = new Map()
  let activeTest

  for (const address of STUN_PRESETS) {
    const option = new Option(address.slice(5) + ' · 待测', address)
    options.set(address, option)
    select.add(option, select.options[select.options.length - 1])
  }

  function updateCustom() {
    custom.hidden = select.value !== CUSTOM
  }

  function updateLabel(address) {
    const option = options.get(address)
    if (!option) return
    const elapsed = results.get(address)
    const status = results.has(address) ? (elapsed === null ? '未收到映射' : elapsed + ' ms') : '待测'
    option.textContent = address.slice(5) + ' · ' + status
  }

  function updateOptions() {
    const selected = select.value
    const ordered = STUN_PRESETS.slice().sort((a, b) => {
      const latency = url => results.get(url) ?? (results.has(url) ? Infinity : Number.MAX_VALUE)
      return (latency(a) - latency(b)) || a.localeCompare(b)
    })
    const group = document.createDocumentFragment()
    for (const address of ordered) {
      updateLabel(address)
      group.append(options.get(address))
    }
    select.insertBefore(group, select.options[select.options.length - 1])
    select.value = selected
  }

  function stop() {
    activeTest?.abort()
  }

  select.addEventListener('change', updateCustom)
  dialog?.addEventListener('close', stop)
  window.addEventListener('pagehide', stop)

  button.addEventListener('click', async () => {
    if (activeTest) {
      stop()
      return
    }

    let customAddresses = []
    try {
      if (select.value === CUSTOM && input.value.trim()) {
        customAddresses = validateStun(input.value).split(' ')
      }
    } catch (error) {
      feedback.textContent = error.message
      feedback.hidden = false
      feedback.dataset.tone = 'error'
      return
    }

    const test = new AbortController()
    activeTest = test
    const extras = select.value === '' ? DEFAULT_STUN_URLS : customAddresses
    const addresses = [...new Set([...STUN_PRESETS, ...extras])]
    results.clear()
    updateOptions()
    feedback.hidden = false
    feedback.dataset.tone = ''
    button.textContent = '停止测试'
    let cursor = 0
    let completed = 0
    let reachable = 0

    function progress() {
      feedback.textContent = '正在测试 ' + completed + '/' + addresses.length + '，已连通 ' + reachable
    }
    progress()
    async function runProbes() {
      while (cursor < addresses.length && !test.signal.aborted) {
        const address = addresses[cursor++]
        const elapsed = await probeStun(address, test.signal)
        if (test.signal.aborted) return
        results.set(address, elapsed)
        updateLabel(address)
        completed += 1
        if (elapsed !== null) reachable += 1
        progress()
      }
    }

    try {
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, addresses.length) }, runProbes))
      updateOptions()
      const percent = completed ? Math.round(100 * reachable / completed) : 0
      if (test.signal.aborted) {
        feedback.textContent = '已停止。已测 ' + completed + '/' + addresses.length + '，连通 ' + reachable + '。'
      } else {
        feedback.textContent = '本机连通率 ' + percent + '%（' + reachable + '/' + completed + '）。'
        feedback.dataset.tone = reachable ? 'success' : 'error'
      }
    } finally {
      button.textContent = '测试全部'
      activeTest = undefined
    }
  })

  return {
    load(address) {
      const value = address ?? ''
      select.value = !value || options.has(value) ? value : CUSTOM
      input.value = select.value === CUSTOM ? value : ''
      updateCustom()
    },
    value() {
      return select.value === CUSTOM ? validateStun(input.value) : select.value
    },
  }
}
