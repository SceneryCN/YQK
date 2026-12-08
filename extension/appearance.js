import { readSettings } from './common.js'

const UI_SCALES = [90, 100, 115, 130, 150]

export function uiScale(value) {
  const scale = Number(value)
  return UI_SCALES.includes(scale) ? scale : 100
}

export function applyUiScale(value) {
  document.documentElement.dataset.uiScale = uiScale(value)
}

async function refreshScale() {
  try {
    applyUiScale((await readSettings()).uiScale)
  } catch {
    applyUiScale(100)
  }
}

if (globalThis.chrome?.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.uiScale) applyUiScale(changes.uiScale.newValue)
  })
} else {
  window.addEventListener('storage', refreshScale)
}

refreshScale()
