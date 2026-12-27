// A single-use Gemini Live connection for the hosted console.
export class DirectLive {
  readyState = 0
  constructor() {
    this.open().catch(() => this.close())
  }
  async open() {
    const r = await fetch('/ui/voice-token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
    if (!r.ok) throw Error()
    const { model, token } = await r.json()
    if (this.readyState === 3) return
    const s = (this.socket = new WebSocket(
      'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=' +
        encodeURIComponent(token),
    ))
    s.binaryType = 'arraybuffer'
    s.onopen = () => {
      this.readyState = 1
      s.send(JSON.stringify({ setup: { model } }))
    }
    const deliver = (o) => this.onmessage?.({ data: JSON.stringify(o) })
    s.onmessage = ({ data }) => {
      const r = JSON.parse(
        typeof data === 'string' ? data : new TextDecoder().decode(data),
      )
      if (r.setupComplete) deliver({ ready: true })
      if (r.error) return this.close()
      const c = r.serverContent
      if (!c) return
      if (c.interrupted) deliver({ interrupt: true })
      if (c.inputTranscription?.text)
        deliver({ heard: c.inputTranscription.text })
      if (c.outputTranscription?.text)
        deliver({ caption: c.outputTranscription.text })
      for (const part of c.modelTurn?.parts || [])
        if (part.inlineData?.mimeType?.startsWith('audio/pcm')) {
          this.onmessage?.({
            data: Uint8Array.from(atob(part.inlineData.data), (x) =>
              x.charCodeAt(0),
            ).buffer,
          })
        }
      if (c.turnComplete) deliver({ done: true })
    }
    s.onclose = () => this.close()
    this.timeout = setTimeout(() => this.close(), 115000)
  }
  send(data) {
    if (this.readyState !== 1) return
    let realtimeInput
    if (typeof data === 'string') {
      const msg = JSON.parse(data)
      realtimeInput = msg.end ? { audioStreamEnd: true } : { text: msg.text }
    } else
      realtimeInput = {
        audio: {
          mimeType: 'audio/pcm;rate=16000',
          data: btoa(String.fromCharCode(...new Uint8Array(data))),
        },
      }
    this.socket.send(JSON.stringify({ realtimeInput }))
  }
  close() {
    if (this.readyState === 3) return
    clearTimeout(this.timeout)
    this.readyState = 3
    this.socket?.close()
    this.onclose?.()
  }
}
