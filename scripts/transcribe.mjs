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
 *   --model-dir <path>  required, directory containing the engine subdirectory and
 *                       silero/silero_vad.onnx (the provider cache layout)
 *   --engine <name>     gigaam-ctc (default), gigaam-v4-rnnt or gigaam-multilingual-v2
 *   --precision <name>  q8 (default); int8 is accepted as a backwards-compatible alias
 *   --threads <n>       native threads (default 2)
 *   --language <code>   ru (default), en, auto or a Multilingual-v2 language code
 *   --json              print machine-readable JSON instead of the transcript
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadNativeModule } from '../lib/native.js'
import { validateWave } from '../lib/wave.js'
import { buildNativeConfig, canDecode } from '../lib/worker.js'
import { mapLanguage } from '../lib/language.js'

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
  console.error('usage: node scripts/transcribe.mjs --wav <16k.wav> --model-dir <models-dir> [--engine gigaam-ctc|gigaam-v4-rnnt|gigaam-multilingual-v2] [--precision q8] [--threads N] [--language ru|en|auto|...] [--json]')
  process.exit(2)
}
const engine = option('engine', 'gigaam-ctc')
const precisionOption = option('precision', 'q8')
const precision = precisionOption === 'int8' ? 'q8' : precisionOption
const threads = Number(option('threads', '2'))
const language = option('language', 'ru')
const directories = {
  'gigaam-ctc': 'gigaam-v4',
  'gigaam-v4-rnnt': 'gigaam-v4-rnnt',
  'gigaam-multilingual-v2': 'gigaam-multilingual-v2',
}
if (!directories[engine] || precision !== 'q8') {
  console.error(`unsupported engine or precision: ${engine}/${precision}`)
  process.exit(2)
}
try {
  mapLanguage(engine, language)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(2)
}
const modelRoot = join(modelDir, directories[engine])
const tokens = join(modelRoot, 'tokens.txt')
const config = { engine, threads, tokens }
if (engine === 'gigaam-ctc') {
  config.model = join(modelRoot, 'model.int8.onnx')
} else {
  config.encoder = join(modelRoot, 'encoder.int8.onnx')
  config.decoder = join(modelRoot, 'decoder.onnx')
  config.joiner = join(modelRoot, 'joiner.onnx')
}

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
const recognizer = new sherpa.OfflineRecognizer(buildNativeConfig(config))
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
