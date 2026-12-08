import { openSignaling, PROFILES, roomCode, TRANSPORT_ERROR } from './common.js'
import { createPeer } from './rtc.js'

let session
let notice = ''

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.to !== 'offscreen' || sender.id !== chrome.runtime.id) return false
  if (message.action === 'status') {
    respond(snapshot())
    return false
  }
  if (message.action === 'stop') {
    stop()
    respond({})
    return false
  }
  if (message.action !== 'start') return false
  start(message.streamId, message.settings).then(() => respond(snapshot()), error => respond({ error: error.message }))
  return true
})

function snapshot() {
  if (!session) return { notice }
  return { room: session.code, status: session.status, audio: session.audio, profile: session.settings.profile }
}

function stop(message = '') {
  const current = session
  session = undefined
  notice = message
  if (!current) return
  current.peer?.close()
  current.signal?.close()
  current.stream?.getTracks().forEach(track => track.stop())
  current.output?.close().catch(() => {})
}

async function start(streamId, settings) {
  if (session) throw new Error('已有一个正在共享的房间。')
  const profile = PROFILES[settings.profile] ?? PROFILES.cinema
  const current = { code: roomCode(), status: 'starting', settings }
  session = current
  notice = ''

  try {
    try {
      const source = { chromeMediaSource: 'tab', chromeMediaSourceId: streamId }
      current.stream = await navigator.mediaDevices.getUserMedia({
        audio: { mandatory: source },
        video: { mandatory: {
          ...source,
          maxWidth: profile.width,
          maxHeight: profile.height,
          maxFrameRate: profile.fps,
        } },
      })
    } catch {
      throw new Error('浏览器无法采集这个标签页的画面和声音。')
    }

    const video = current.stream.getVideoTracks()[0]
    if (!video) throw new Error('浏览器没有返回视频轨。')
    video.contentHint = 'motion'
    video.addEventListener('ended', () => {
      if (session === current) stop('共享标签页已关闭或停止采集。')
    })

    current.audio = current.stream.getAudioTracks().length > 0
    if (current.audio) {
      current.stream.getAudioTracks()[0].contentHint = 'music'
      // tabCapture suppresses local playback. Restore it using the original stereo stream.
      current.output = new AudioContext({ latencyHint: 'interactive' })
      current.output.createMediaStreamSource(current.stream).connect(current.output.destination)
      current.output.resume().catch(error => console.warn('无法恢复本地播放', error))
    }

    let queue = Promise.resolve()
    current.signal = openSignaling({
      endpoint: settings.endpoint, code: current.code, role: 'host',
      onMessage(message) {
        queue = queue.then(() => handleSignal(current, profile, message)).catch(() => {
          if (session === current) resetPeer(current, TRANSPORT_ERROR, true)
        })
      },
      onClose() {
        if (session === current) stop('房间服务连接已断开，请重新创建房间。')
      },
    })
    await current.signal.ready
    if (session === current && current.status === 'starting') current.status = 'waiting'
  } catch (error) {
    if (session === current) stop(error.message)
    throw error
  }
}

function resetPeer(current, status, dismiss = false) {
  if (dismiss && current.pair) current.signal.send({ type: 'dismiss', pair: current.pair })
  current.peer?.close()
  current.peer = undefined
  current.pair = undefined
  current.configureSender = undefined
  current.status = status
}

async function handleSignal(current, profile, message) {
  if (session !== current) return
  if (message.type === 'paired') {
    resetPeer(current, 'connecting')
    current.pair = message.pair
    const peer = createPeer({
      role: 'host', settings: current.settings, pair: message.pair, send: current.signal.send,
      onState(state) {
        if (session !== current || current.peer !== peer) return
        if (state === 'connected') current.status = 'live'
        if (state === 'disconnected') current.status = 'reconnecting'
      },
      onFailure(error) {
        if (session === current && current.peer === peer) resetPeer(current, error, true)
      },
    })
    current.peer = peer
    current.configureSender = await peer.offer(current.stream, profile)
    return
  }
  if (!current.peer || message.pair !== current.pair) return
  if (message.type === 'viewer-left') resetPeer(current, 'waiting')
  if (message.type === 'signal') {
    await current.peer.receive(message, profile)
    if (message.kind === 'answer') await current.configureSender?.()
  }
}
