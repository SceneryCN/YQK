import { getSettings } from './common.js'

const OFFSCREEN_PATH = 'offscreen.html'
let commands = Promise.resolve()

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.to !== 'background' || sender.id !== chrome.runtime.id) return false
  const run = commands.then(() => handle(message))
  commands = run.catch(() => {})
  run.then(result => respond({ ok: true, ...result }),
    error => respond({ ok: false, error: error.message }))
  return true
})

async function hasOffscreen() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_PATH)],
  })
  return contexts.length > 0
}

async function handle(message) {
  const exists = await hasOffscreen()
  if (message.action === 'status') {
    return exists ? chrome.runtime.sendMessage({ to: 'offscreen', action: 'status' }) : {}
  }
  if (message.action === 'stop' && exists) {
    await chrome.runtime.sendMessage({ to: 'offscreen', action: 'stop' })
    await chrome.offscreen.closeDocument()
  }
  if (message.action !== 'start') return {}
  const settings = await getSettings()
  if (!exists) {
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_PATH,
      reasons: ['USER_MEDIA'],
      justification: '在弹窗关闭后继续分享标签页的画面与声音。',
    })
  }
  try {
    let streamId
    try {
      streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: message.tabId })
    } catch {
      throw new Error('无法共享该标签页。请打开普通网页，在该网页上重新点击扩展。')
    }
    const result = await chrome.runtime.sendMessage({ to: 'offscreen', action: 'start', streamId, settings })
    if (result.error) throw new Error(result.error)
    return result
  } catch (error) {
    const state = await chrome.runtime.sendMessage({ to: 'offscreen', action: 'status' }).catch(() => ({}))
    if (!state.room) await chrome.offscreen.closeDocument()
    throw error
  }
}
