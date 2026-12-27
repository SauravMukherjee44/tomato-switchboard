class VoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.block = new Int16Array(1024)
    this.pos = 0
    this.tick = 0
  }
  process(inputs) {
    const samples = inputs[0]?.[0]
    if (samples)
      for (const sample of samples) {
        this.tick += 16000
        if (this.tick < sampleRate) continue
        this.tick -= sampleRate
        this.block[this.pos++] = Math.max(-1, Math.min(1, sample)) * 32767
        if (this.pos === this.block.length) {
          this.port.postMessage(this.block)
          this.pos = 0
        }
      }
    return true
  }
}
registerProcessor('tomato-capture', VoiceCapture)
