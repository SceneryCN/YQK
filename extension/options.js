import { applyUiScale, uiScale } from './appearance.js'
import { parseEndpoint, readSettings, storeSettings, validateTurn } from './common.js'

const byId = id => document.getElementById(id)
const form = byId('settings-form')
const endpoint = byId('endpoint')
const profile = form.elements.namedItem('profile')
const scale = byId('ui-scale')
const turnDetails = byId('turn-details')
const turnUrl = byId('turn-url')
const turnUser = byId('turn-user')
const turnPassword = byId('turn-password')
const check = byId('check')
const save = byId('save')
let activeCheck

function feedback(id, message = '', tone = '') {
  const result = byId(id)
  result.textContent = message
  result.hidden = !message
  result.dataset.tone = tone
}

form.addEventListener('submit', async event => {
  event.preventDefault()
  save.disabled = true
  try {
    const address = parseEndpoint(endpoint.value)
    const turn = validateTurn(turnUrl.value, turnUser.value, turnPassword.value)
    const size = uiScale(scale.value)
    await storeSettings({ endpoint: address, profile: profile.value, uiScale: size, ...turn })
    endpoint.value = address
    if (!turn.turnUrl) turnUser.value = turnPassword.value = ''
    applyUiScale(size)
    feedback('feedback', '已保存。连接和画质设置会在下一次入房或建房时生效。', 'success')
  } catch (error) {
    feedback('feedback', error.message, 'error')
  } finally {
    save.disabled = false
  }
})

endpoint.addEventListener('input', () => {
  activeCheck?.abort()
  feedback('service-feedback')
})
form.addEventListener('input', () => feedback('feedback'))

check.addEventListener('click', async () => {
  const controller = new AbortController()
  activeCheck = controller
  check.disabled = true
  const timeout = setTimeout(() => controller.abort('timeout'), 5_000)
  feedback('service-feedback', '正在测试房间服务…')
  try {
    const address = parseEndpoint(endpoint.value)
    const response = await fetch(address.replace(/^ws/, 'http') + '/health', {
      signal: controller.signal,
    })
    if (!response.ok || (await response.text()).trim() !== 'OK') throw new Error()
    feedback('service-feedback', '房间服务可达。', 'success')
  } catch (error) {
    if (!controller.signal.aborted || controller.signal.reason === 'timeout') {
      feedback('service-feedback', error?.message?.startsWith('请') ? error.message : '无法访问房间服务，请检查地址和服务状态。', 'error')
    }
  } finally {
    clearTimeout(timeout)
    activeCheck = undefined
    check.disabled = false
  }
})

try {
  const settings = await readSettings()
  endpoint.value = settings.endpoint
  profile.value = settings.profile
  scale.value = uiScale(settings.uiScale)
  turnUrl.value = settings.turnUrl
  turnUser.value = settings.turnUser
  turnPassword.value = settings.turnPassword
  turnDetails.open = Boolean(settings.turnUrl)
} catch (error) {
  feedback('feedback', error.message, 'error')
}
save.disabled = false
