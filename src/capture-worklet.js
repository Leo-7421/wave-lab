/* Raw mono PCM capture processor. It forwards samples only during an explicit test run. */
class WaveLabCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.active = false;
    this.chunkSize = 1024;
    this.buffer = new Float32Array(this.chunkSize);
    this.used = 0;
    this.port.onmessage = event => {
      const type = event.data && event.data.type;
      if (type === 'capture-start') {
        this.used = 0;
        this.active = true;
        this.port.postMessage({type:'capture-ready'});
      } else if (type === 'capture-stop') {
        this.active = false;
        this.flush();
        this.port.postMessage({type:'flush-complete'});
      }
    };
  }
  flush() {
    if (!this.used) return;
    const samples = this.buffer.slice(0, this.used);
    this.used = 0;
    this.port.postMessage({type:'pcm', samples:samples.buffer}, [samples.buffer]);
  }
  process(inputs, outputs) {
    for (const output of outputs) for (const channel of output) channel.fill(0);
    if (!this.active) return true;
    const channels = inputs[0] || [];
    const frameCount = channels[0]?.length || outputs[0]?.[0]?.length || 128;
    const channelCount = channels.length;
    for (let frame = 0; frame < frameCount; frame++) {
      let mono = 0;
      for (let channel = 0; channel < channelCount; channel++) mono += channels[channel][frame] || 0;
      this.buffer[this.used++] = channelCount ? mono / channelCount : 0;
      if (this.used === this.chunkSize) this.flush();
    }
    return true;
  }
}
registerProcessor('wave-lab-pcm-capture', WaveLabCaptureProcessor);
