#!/usr/bin/env node
/**
 * Sanity-check the recognizer without DSH: decode one canonical 16 kHz mono PCM16 WAV
 * with the same native configuration the provider's worker uses.
 *
 *   npm install   # once, pulls the pinned sherpa-onnx-node runtime
 *   node scripts/transcribe.mjs --wav samples/16k.wav --model-dir ~/.dsh/speech-to-text/gigaam-ru/models
 *
 * Options:
 *   --wav <path>        required, canonical 16 kHz mono PCM16 WAV
 *   --model-dir <path>  required, directory containing gigaam-v4/{selected-model,tokens.txt}
 *                       and silero/silero_vad.onnx (the provider cache layout)
 *   --engine <name>     gigaam-ctc (default; the only supported engine)
 *   --precision <name>  int8 (default), int4, fp16 or fp32
 *   --threads <n>       native threads (default 2)
 *   --language <code>   ru (default), en or auto (accepted; GigaAM has no language conditioning)
 *   --json              print machine-readable JSON instead of the transcript
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadNativeModule } from '../lib/native.js'
import { validateWave } from '../lib/wave.js'
import { buildNativeConfig, canDecode } from '../lib/worker.js'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`)
  if (index === -1) return fallback
  return args[index + 1]
}
const flag = (name) => args.includes(`--${name}`)

const wav = option('wav')
const modelDir = option('model-dir')
if (!wav || !modelDir) {
  console.error('usage: node scripts/transcribe.mjs --wav <16k.wav> --model-dir <models-dir> [--engine gigaam-ctc] [--precision int8|int4|fp16|fp32] [--threads N] [--language ru|en|auto] [--json]')
  process.exit(2)
}
const engine = option('engine', 'gigaam-ctc')
const precision = option('precision', 'int8')
const threads = Number(option('threads', '2'))
const language = option('language', 'ru')
const modelNames = {
  int8: 'model.int8.onnx',
  int4: 'model.int4.onnx',
  fp16: 'model.fp16.onnx',
  fp32: 'model.onnx',
}
if (engine !== 'gigaam-ctc' || !modelNames[precision]) {
  console.error(`unsupported engine or precision: ${engine}/${precision}`)
  process.exit(2)
}
const model = join(modelDir, 'gigaam-v4', modelNames[precision])
const tokens = join(modelDir, 'gigaam-v4', 'tokens.txt')

const audio = readFileSync(wav)
const audioSeconds = validateWave(audio, 600)
const pcm = new DataView(audio.buffer, audio.byteOffset + 44, audio.byteLength - 44)
const samples = Float32Array.from({ length: pcm.byteLength / 2 }, (_, index) => pcm.getInt16(index * 2, true) / 32768)
if (!canDecode(samples.length)) {
  console.error(`recording is shorter than the native minimum (${samples.length} samples)`)
  process.exit(1)
}

const sherpa = loadNativeModule()
const started = performance.now()
const recognizer = new sherpa.OfflineRecognizer(buildNativeConfig({ engine, threads, model, tokens }))
const loadMs = performance.now() - started
const decodeStart = performance.now()
const stream = recognizer.createStream()
stream.acceptWaveform({ sampleRate: 16000, samples })
recognizer.decode(stream)
const result = recognizer.getResult(stream)
const inferenceSeconds = (performance.now() - decodeStart) / 1000
const payload = {
  engine,
  precision,
  language,
  text: result.text.trim(),
  audioSeconds,
  inferenceSeconds,
  loadMs,
  rtf: inferenceSeconds / audioSeconds,
}
if (flag('json')) process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`)
else process.stdout.write(`${payload.text}\n`)
