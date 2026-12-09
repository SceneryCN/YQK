import { bindStunPicker } from './stun-picker.js'
import { applyUiScale, uiScale } from './appearance.js'
import { bindServiceCheck } from './service-check.js'
import { parseEndpoint, readSettings, storeSettings, validateTurn } from './common.js'

const byId = id => document.getElementById(id)
const form = byId('settings-form')
const endpoint = byId('endpoint')
const profile = form.elements.namedItem('profile')
const scale = byId('ui-scale')
const turnDetails = byId('turn-details')
const stunPicker = bindStunPicker(byId('stun-picker'))
const turnUrl = byId('turn-url')
const turnUser = byId('turn-user')
const turnPassword = byId('turn-password')
const save = byId('save')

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
    const stun = stunPicker.value()
    const turn = validateTurn(turnUrl.value, turnUser.value, turnPassword.value)
    const size = uiScale(scale.value)
    await storeSettings({ endpoint: address, profile: profile.value, uiScale: size, stunUrl: stun, ...turn })
    endpoint.value = address
    stunPicker.load(stun)
    if (!turn.turnUrl) turnUser.value = turnPassword.value = ''
    applyUiScale(size)
    feedback('feedback', '已保存。连接和画质设置会在下一次入房或建房时生效。', 'success')
  } catch (error) {
    feedback('feedback', error.message, 'error')
  } finally {
    save.disabled = false
  }
})

form.addEventListener('input', () => feedback('feedback'))
bindServiceCheck({
  input: endpoint, button: byId('check'), result: byId('service-feedback'),
  dnsShortcut: byId('open-secure-dns'),
})

try {
  const settings = await readSettings()
  endpoint.value = settings.endpoint
  profile.value = settings.profile
  scale.value = uiScale(settings.uiScale)
  stunPicker.load(settings.stunUrl)
  turnUrl.value = settings.turnUrl
  turnUser.value = settings.turnUser
  turnPassword.value = settings.turnPassword
  turnDetails.open = Boolean(settings.stunUrl || settings.turnUrl)
} catch (error) {
  feedback('feedback', error.message, 'error')
}
save.disabled = false
