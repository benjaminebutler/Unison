// Runs on the audio thread and passes on 100 ms of sound at a time.
declare const registerProcessor: (name: string, processor: unknown) => void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

const size = 1600;
class Recorder extends AudioWorkletProcessor {
  private frame = new Float32Array(size);
  private filled = 0;
  process(inputs: Float32Array[][]) {
    for (const sample of inputs[0]?.[0] ?? []) {
      this.frame[this.filled++] = sample;
      if (this.filled < size) continue;
      this.port.postMessage(this.frame, [this.frame.buffer]);
      this.frame = new Float32Array(size);
      this.filled = 0;
    }
    return true;
  }
}
registerProcessor('recorder', Recorder);
