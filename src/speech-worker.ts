import * as ort from 'onnxruntime-web/wasm';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import decoderFile from '../assets/speech/decoder_model_merged_quantized.onnx?url';
import encoderFile from '../assets/speech/encoder_model_quantized.onnx?url';
import tokensFile from '../assets/speech/tokens.json?url';

// Moonshine Base, an English speech model that runs on this PC's processor.
ort.env.wasm.wasmPaths = { wasm };
ort.env.wasm.numThreads = 1;
const layers = 8;
const heads = 8;
const headSize = 52;
const startToken = 1;
const endToken = 2;

async function load() {
  const session = async (file: string) =>
    ort.InferenceSession.create(await (await fetch(file)).arrayBuffer());
  const [encoder, decoder, tokens] = await Promise.all([
    session(encoderFile),
    session(decoderFile),
    fetch(tokensFile).then((response) => response.json() as Promise<string[]>),
  ]);
  return { encoder, decoder, tokens };
}
const ready = load();

/** Join word pieces. Rare characters arrive as single bytes such as <0xE2>. */
function toText(pieces: string[]) {
  const bytes: number[] = [];
  const encoder = new TextEncoder();
  for (const piece of pieces) {
    const byte = /^<0x([0-9A-F]{2})>$/.exec(piece);
    if (byte) bytes.push(parseInt(byte[1], 16));
    else bytes.push(...encoder.encode(piece.replaceAll('▁', ' ')));
  }
  return new TextDecoder().decode(new Uint8Array(bytes)).trim();
}

async function transcribe(audio: Float32Array) {
  const { encoder, decoder, tokens } = await ready;
  const { last_hidden_state: states } = await encoder.run({
    input_values: new ort.Tensor('float32', audio, [1, audio.length]),
  });
  const cache: Record<string, ort.Tensor> = {};
  for (let layer = 0; layer < layers; layer++)
    for (const part of ['decoder', 'encoder'])
      for (const kind of ['key', 'value'])
        cache[`past_key_values.${layer}.${part}.${kind}`] = new ort.Tensor(
          'float32',
          new Float32Array(0),
          [1, heads, 0, headSize],
        );
  // People say about 3 words a second, so a longer result is a loop.
  const longest = Math.ceil((audio.length / 16000) * 7) + 4;
  const output: string[] = [];
  let token = startToken;
  for (let step = 0; step < longest; step++) {
    const result = await decoder.run({
      input_ids: new ort.Tensor('int64', [BigInt(token)], [1, 1]),
      encoder_hidden_states: states,
      use_cache_branch: new ort.Tensor('bool', [step > 0], [1]),
      ...cache,
    });
    const scores = result.logits.data as Float32Array;
    token = 0;
    for (let i = 1; i < scores.length; i++)
      if (scores[i] > scores[token]) token = i;
    if (token === endToken) break;
    output.push(tokens[token] ?? '');
    for (const name of Object.keys(cache))
      // The encoder's part is only computed on the first step.
      if (step === 0 || name.includes('.decoder.'))
        cache[name] = result[name.replace('past_key_values', 'present')];
  }
  return toText(output);
}

let queue = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<Float32Array>) => {
  queue = queue.then(async () => {
    try {
      self.postMessage({ text: await transcribe(data) });
    } catch (error) {
      self.postMessage({ error: String(error) });
    }
  });
};
