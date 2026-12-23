import recorderFile from './speech-recorder.ts?worker&url';
import SpeechWorker from './speech-worker.ts?worker';

const sampleRate = 16000;
// Counted in frames of 100 ms.
const pause = 7;
const leadIn = 3;
const shortest = 3;
const longest = 200;

let worker: Worker | undefined;
let idle = 0;
const waiting: ((result: { text?: string; error?: string }) => void)[] = [];
function speechWorker() {
  clearTimeout(idle);
  if (worker) return worker;
  worker = new SpeechWorker();
  worker.onmessage = ({ data }) => waiting.shift()?.(data);
  worker.onerror = () => {
    worker?.terminate();
    worker = undefined;
    for (const done of waiting.splice(0))
      done({ error: 'The speech model could not start.' });
  };
  return worker;
}
/** Free the speech model's memory once it hasn't been used for a while. */
function releaseLater() {
  clearTimeout(idle);
  idle = window.setTimeout(() => {
    worker?.terminate();
    worker = undefined;
  }, 5 * 60_000);
}

function microphoneError(error: unknown) {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError')
    return 'Microphone access is blocked. Allow it for desktop apps in your system’s privacy settings.';
  if (name === 'NotFoundError') return 'No microphone was found.';
  if (name === 'NotReadableError')
    return 'The microphone is being used by another app.';
  return 'Dictation could not start.';
}

export type Dictation = {
  /** Stop listening, and wait for the last words. */
  stop: () => Promise<void>;
};
/** Turn speech into text on this PC, sentence by sentence as pauses occur. */
export async function startDictation(options: {
  text: (text: string) => void;
  level: (level: number) => void;
  failed: (message: string) => void;
}): Promise<Dictation> {
  let stream: MediaStream | undefined;
  let audio: AudioContext | undefined;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        noiseSuppression: true,
        echoCancellation: true,
        autoGainControl: true,
      },
    });
    audio = new AudioContext({ sampleRate });
    await audio.audioWorklet.addModule(recorderFile);
  } catch (error) {
    stream?.getTracks().forEach((track) => track.stop());
    void audio?.close();
    throw new Error(microphoneError(error), { cause: error });
  }
  // Load the model while the first sentence is being spoken.
  speechWorker();

  let frames: Float32Array[] = [];
  let spoken = 0;
  let quiet = 0;
  let noise = 0.004;
  const pending = new Set<Promise<void>>();
  function finishSentence() {
    const sound = frames;
    const enough = spoken >= shortest;
    frames = [];
    spoken = quiet = 0;
    if (!enough) return;
    const samples = new Float32Array(sound.length * sound[0].length);
    sound.forEach((frame, index) => samples.set(frame, index * frame.length));
    const job = new Promise<void>((resolve) => {
      waiting.push(({ text, error }) => {
        if (error) options.failed('Dictation failed: ' + error);
        else if (text) options.text(text);
        resolve();
      });
      speechWorker().postMessage(samples, [samples.buffer]);
    }).finally(() => pending.delete(job));
    pending.add(job);
  }
  const recorder = new AudioWorkletNode(audio, 'recorder');
  recorder.port.onmessage = ({ data: frame }: MessageEvent<Float32Array>) => {
    let sum = 0;
    for (const sample of frame) sum += sample * sample;
    const level = Math.sqrt(sum / frame.length);
    // Follow the room's background noise: quickly down, slowly up.
    noise = level < noise ? level * 0.5 + noise * 0.5 : noise * 1.01;
    const speaking = level > Math.max(0.006, Math.min(noise * 3, 0.03));
    options.level(Math.min(1, level * 8));
    frames.push(frame);
    if (speaking) {
      spoken++;
      quiet = 0;
    } else if (spoken) quiet++;
    // Keep a little sound from before speech, so first letters aren't lost.
    else if (frames.length > leadIn) frames.shift();
    if ((spoken && quiet >= pause) || frames.length >= longest)
      finishSentence();
  };
  audio.createMediaStreamSource(stream).connect(recorder);

  let stopped: Promise<void> | undefined;
  return {
    stop: () =>
      (stopped ??= (async () => {
        recorder.port.onmessage = null;
        stream.getTracks().forEach((track) => track.stop());
        void audio.close();
        finishSentence();
        await Promise.all(pending);
        releaseLater();
      })()),
  };
}
