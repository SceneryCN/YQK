import { openSignaling, parseEndpoint, roomCode } from './common.js'

export function bindServiceCheck({ input, button, result, dialog, dnsSwitch, dnsShortcut }) {
  let cancelCheck

  function feedback(text = '', tone = '') {
    result.textContent = text
    result.hidden = !text
    result.dataset.tone = tone
  }

  function reset() {
    cancelCheck?.()
    feedback()
  }

  if (dnsShortcut && globalThis.chrome?.tabs?.create) {
    dnsShortcut.hidden = false
    dnsShortcut.addEventListener('click', async () => {
      try {
        await chrome.tabs.create({ url: 'chrome://settings/security' })
      } catch {
        feedback('请在 Chrome 地址栏打开 chrome://settings/security，找到「使用安全 DNS」。', 'error')
      }
    })
  }

  input.addEventListener('input', reset)
  dialog?.addEventListener('close', reset)
  dnsSwitch?.addEventListener('change', reset)

  button.addEventListener('click', async () => {
    let connection
    let cancelled = false
    button.disabled = true
    feedback('正在测试房间连接…')
    cancelCheck = () => {
      cancelled = true
      connection?.close()
    }
    try {
      if (!input.value.trim()) throw new Error('请先填写房间服务地址。')
      const endpoint = parseEndpoint(input.value)
      if (!globalThis.chrome?.storage?.local && !endpoint.startsWith('wss:')) {
        throw new Error('客户端请使用以 wss:// 开头的房间服务地址。')
      }

      // A random viewer room probes the real signaling route without creating a room.
      connection = openSignaling({
        endpoint, code: roomCode(), role: 'viewer', secureDns: dnsSwitch?.checked,
        onMessage() {}, onClose() {},
      })
      await connection.ready
      if (!cancelled) feedback('房间服务可达。此测试只验证信令。', 'success')
    } catch (error) {
      if (cancelled) return
      if (error.code === 'missing') feedback('房间服务可达。此测试只验证信令。', 'success')
      else feedback(error.message, 'error')
    } finally {
      connection?.close()
      cancelCheck = undefined
      button.disabled = false
    }
  })
}
