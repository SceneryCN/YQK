import { CLEANUP_TIMEOUT, TRANSPORT_ERROR, iceServers } from './common.js'

export function createPeer({ role, settings, pair, send, onState, onFailure, onTrack }) {
  const connection = new RTCPeerConnection({ iceServers: iceServers(settings) })
  const pendingIce = []
  let closed = false
  let deadline

  function resetDeadline() {
    clearTimeout(deadline)
    deadline = setTimeout(() => onFailure(TRANSPORT_ERROR), CLEANUP_TIMEOUT)
  }

  resetDeadline()

  function signal(kind, data) {
    send({ type: 'signal', pair, kind, data })
  }

  // Start sending local ICE only after SDP has been sent.
  let descriptionSent = false
  const localIce = []
  connection.onicecandidate = ({ candidate }) => {
    if (!candidate || closed) return
    const data = candidate.toJSON()
    if (descriptionSent) signal('ice', data)
    else localIce.push(data)
  }

  connection.onconnectionstatechange = () => {
    if (closed) return
    const state = connection.connectionState
    if (state === 'connected') clearTimeout(deadline)
    if (state === 'disconnected') resetDeadline()
    if (state === 'failed') {
      onFailure(TRANSPORT_ERROR)
      return
    }
    onState(state)
  }
  if (onTrack) connection.ontrack = onTrack

  async function sendDescription(description, profile) {
    const sdp = stereoSdp(description.sdp, profile.audio)
    await connection.setLocalDescription({ type: description.type, sdp })
    if (closed) return
    signal(description.type, { type: description.type, sdp })
    descriptionSent = true
    for (const candidate of localIce.splice(0)) signal('ice', candidate)
  }

  return {
    connection,
    async offer(stream, profile) {
      const senders = stream.getTracks().map(track => connection.addTrack(track, stream))
      const offer = await connection.createOffer()
      await sendDescription(offer, profile)
      // Apply caps after an answer has negotiated the senders.
      return async () => {
        for (const sender of senders) {
          const parameters = sender.getParameters()
          if (!parameters.encodings.length) continue
          const video = sender.track.kind === 'video'
          parameters.encodings[0].maxBitrate = video ? profile.bitrate : profile.audio
          if (video) {
            parameters.encodings[0].maxFramerate = profile.fps
            parameters.degradationPreference = 'balanced'
          }
          try {
            await sender.setParameters(parameters)
          } catch (error) {
            if (!closed) console.warn('无法应用发送码率上限', error)
          }
        }
      }
    },
    async receive({ kind, data }, profile) {
      if (closed) return
      if (kind === 'ice') {
        if (connection.remoteDescription) await connection.addIceCandidate(data)
        else pendingIce.push(data)
        return
      }
      if ((role === 'host' && kind !== 'answer') ||
          (role === 'viewer' && kind !== 'offer')) return
      if (connection.remoteDescription) return
      const description = role === 'host'
        ? { type: data.type, sdp: videoStartBitrate(data.sdp, profile.startKbps) }
        : data
      await connection.setRemoteDescription(description)
      for (const candidate of pendingIce.splice(0)) await connection.addIceCandidate(candidate)
      if (role === 'viewer') await sendDescription(await connection.createAnswer(), profile)
    },
    close() {
      closed = true
      clearTimeout(deadline)
      connection.close()
    },
  }
}

// Opus stereo support is signalled in both SDP directions. Preserve existing FEC settings.
export function stereoSdp(sdp, bitrate) {
  const opus = sdp.match(/^a=rtpmap:(\d+) opus\/48000\/2\r?$/mi)?.[1]
  if (!opus) return sdp
  return setFmtp(sdp, opus, ['stereo=1', 'sprop-stereo=1', 'usedtx=0', 'maxaveragebitrate=' + bitrate])
}

function videoStartBitrate(sdp, kbps) {
  // Chrome starts with a conservative bandwidth estimate. Give it an initial
  // probe target and let congestion control continue to adjust the stream.
  return sdp.split(/(?=^m=)/m).map(section => {
    if (!section.startsWith('m=video ')) return section
    const codecs = section.matchAll(/^a=rtpmap:(\d+) (?:VP8|VP9|H264|H265|AV1)\/90000\r?$/gmi)
    for (const [, payload] of codecs) {
      section = setFmtp(section, payload, ['x-google-start-bitrate=' + kbps])
    }
    return section
  }).join('')
}

function setFmtp(sdp, payload, options) {
  const fmtp = new RegExp('^a=fmtp:' + payload + ' ([^\\r\\n]+)', 'm')
  if (!fmtp.test(sdp)) {
    const rtpmap = new RegExp('^a=rtpmap:' + payload + ' [^\\r\\n]+', 'm')
    return sdp.replace(rtpmap, line => line + '\r\na=fmtp:' + payload + ' ' + options.join(';'))
  }
  const replaced = new Set(options.map(option => option.split('=')[0]))
  return sdp.replace(fmtp, (_, current) => {
    const kept = current.split(';').map(option => option.trim())
      .filter(option => option && !replaced.has(option.split('=')[0]))
    return 'a=fmtp:' + payload + ' ' + [...kept, ...options].join(';')
  })
}

function candidateIpFamily(candidate) {
  const address = candidate?.address
  if (!address) return ''
  if (/^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(address) ||
      /^(?:(?:0+:){5}|::)ffff:/i.test(address)) return 'IPv4'
  if (address.includes(':')) return 'IPv6'
  return ''
}

export function icePathLabel(reports, media) {
  const transport = reports.get(media?.transportId) ??
    [...reports.values()].find(report => report.type === 'transport' && report.selectedCandidatePairId)
  const pair = reports.get(transport?.selectedCandidatePairId)
  if (!pair) return ''
  const candidates = [reports.get(pair.localCandidateId), reports.get(pair.remoteCandidateId)]
  if (candidates.some(candidate => candidate?.candidateType === 'relay')) return 'TURN 中继'
  if (!candidates.every(candidate => ['host', 'srflx', 'prflx'].includes(candidate?.candidateType))) return ''
  const [local, remote] = candidates.map(candidateIpFamily)
  return local && local === remote ? '设备直连 · ' + local : '设备直连'
}
