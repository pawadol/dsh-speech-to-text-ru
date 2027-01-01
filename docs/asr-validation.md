# GigaAM q8 and TinyASR INT4 native validation

For GigaAM, only the **q8** asset set is exposed. CTC uses `nemoCtc`; both RNN-T engines use the standard offline NeMo transducer layout with separate `encoder`, `decoder` and `joiner` graphs. TinyASR INT4 is a separate local CLI runtime and does not use these ONNX graphs.

## 1. Runtime and pinned assets

Runtime: `sherpa-onnx-node` 1.13.8, CPU, 16 kHz mono PCM16 input and `featureDim: 64`.

| Engine | Native layout | Pinned ONNX source |
|---|---|---|
| `gigaam-ctc` | `nemoCtc` + `tokens.txt` | `ai-babai/gigaam-v4-onnx`, revision `b383b237364db47ff2e0682cde51be5396c97b7b` |
| `gigaam-v4-rnnt` | `transducer` + `modelType: "nemo_transducer"` | `csukuangfj/sherpa-onnx-nemo-transducer-punct-giga-am-v4-ru-en-2026-11-28`, revision `963201ca6ea635f0c37efa8b1d1ab62f9b47cdb1` |
| `gigaam-multilingual-v2` | `transducer` + `modelType: "nemo_transducer"` | `mercxry/sherpa-onnx-gigaam-multilingual-v2-e2e-int8`, revision `9a5fe011966fc4a9292e800bd00522a9ebb75de0` |

Every file is pinned by commit, byte size and SHA-256 in `runtime/assets.json`; the same facts are indexed in `docs/model-assets.json`. The official `ai-sage` `rnnt` branches are PyTorch checkpoints, so these ONNX conversions are intentional and revision-pinned.

## 2. Native configurations

CTC:

```js
const recognizer = new sherpa.OfflineRecognizer({
  featConfig: { sampleRate: 16000, featureDim: 64 },
  modelConfig: {
    nemoCtc: { model: '<models>/gigaam-v4/model.int8.onnx' },
    tokens: '<models>/gigaam-v4/tokens.txt',
    numThreads: 2,
    provider: 'cpu',
    debug: 0
  }
});
```

RNN-T (both `gigaam-v4-rnnt` and `gigaam-multilingual-v2`):

```js
const recognizer = new sherpa.OfflineRecognizer({
  featConfig: { sampleRate: 16000, featureDim: 64 },
  modelConfig: {
    transducer: {
      encoder: '<models>/<engine-directory>/encoder.int8.onnx',
      decoder: '<models>/<engine-directory>/decoder.onnx',
      joiner: '<models>/<engine-directory>/joiner.onnx'
    },
    tokens: '<models>/<engine-directory>/tokens.txt',
    numThreads: 2,
    provider: 'cpu',
    modelType: 'nemo_transducer',
    debug: 0
  },
  decodingMethod: 'greedy_search'
});
```

No `modelingUnit` or `bpeVocab` is required for greedy search. The `advance.onnx` + SentencePiece layout used by some other ONNX packages is not directly compatible with this Node API and is not used by the manifest.

## 3. Functional inference

Test input: public Russian `example.wav` from the pinned `csukuangfj` v4 export, 11.29 seconds, 16 kHz mono PCM16.

| Engine | Result |
|---|---|
| `gigaam-ctc` | Native load and decode passed; direct decode about 0.70–0.77 s in this run |
| `gigaam-v4-rnnt` | Native load and decode passed through separate transducer graphs; direct decode about 0.77–0.83 s in this run |
| `gigaam-multilingual-v2` | Native load and decode passed through separate transducer graphs; direct decode about 2.3 s in this run |

CTC returned:

```text
Ничьих, не требуя похвал, Счастлив уж я надеждый сладкой, Что дева с трепетом любви Посмотрит, может быть, украдкой, На песни грешные мои. У лукоморья дуб зелёный
```

The v4 RNN-T export returned the same Russian content without the e2e punctuation marks:

```text
Ничьих не требуя похвал, Счастлив уж я надежды сладкой, Что дева с трепетом любви Посмотрит, может быть, украдкой На песни грешные мои У лукоморья дуб зелёный
```

The Multilingual-v2 export returned:

```text
Ничьих не требуя похвал, Счастлив уж я надеждой сладкой, Что дева с трепетом любви Посмотрит, может быть, украдкой На песни грешные мои У лукоморья дуб зелёный
```

These are functional smoke tests, not corpus WER or broad performance benchmarks.

## 4. Safety invariants

- Never decode fewer than 160 samples; the native runtime can abort on too-short input.
- Keep input canonical 16 kHz mono PCM16 WAV.
- Validate language hints per engine: v4 accepts `ru`, `en`, `auto`; Multilingual-v2 accepts its 21 language codes and `auto`.
- Do not forward a native language hint: the pinned exports have no native conditioning input, and Multilingual-v2 has `auto` baked into its encoder.
- Keep model files and tokens from the same pinned export; verify size and SHA-256 before using managed cache files.

## 5. Reproduce

```bash
npm install
node --test test/smoke.test.mjs
node scripts/transcribe.mjs \
  --wav /path/to/example.wav \
  --model-dir /path/to/models \
  --engine gigaam-ctc \
  --precision q8 \
  --threads 2 \
  --json
node scripts/transcribe.mjs \
  --wav /path/to/example.wav \
  --model-dir /path/to/models \
  --engine gigaam-v4-rnnt \
  --precision q8 \
  --threads 2 \
  --json
```

The expected cache layout is `models/gigaam-v4/`, `models/gigaam-v4-rnnt/`, `models/gigaam-multilingual-v2/` and `models/silero/`.

## 6. Remaining limits

- Only one Russian functional sample was run for the three q8 paths; English, long dictation and other platforms still need separate evaluation.
- Multilingual-v2 still needs language-specific evaluation; automatic mode is not a translation feature.
- Punctuation and capitalization are model output, not a guarantee of correctness.
- Performance numbers are specific to this Windows machine and should not be generalized to other platforms.

## 7. TinyASR INT4 local CLI

The TinyASR provider uses an external native executable, an INT4 TZF model and Silero VAD. These files are not packed into `dsh-speech-to-text-ru`; TinyASR and its models are GPL-3.0-or-later, while Silero VAD is MIT.

The adapter accepts canonical 16 kHz mono PCM16 WAV, decompresses `.gz` assets once into `cacheDir`, and invokes:

```text
tinyasr-cli --model <cache>/model-tinyasr.tzf --vad <cache>/vad-silero_vad.onnx \
  --wav <recording.wav> --lang ru --threads 4 --beam 4
```

Hashing and the gunzip pipeline use the fused cancellation/timeout signal. Cache names are prefixed with `model`, `vad` or `para`, so equal source basenames in different directories cannot alias. A sidecar `.meta.json` ties each plain file to the source `.gz` SHA-256 and stores the plain size and SHA-256; a missing, stale or corrupt cache entry is rebuilt instead of trusted by existence alone.

On the local Windows x64 machine the adapter smoke test used `tinyasr-cli.exe` with `tinyasr.tzf.gz` and `silero_vad.onnx.gz`. A one-second synthetic WAV returned exit 0 with `text: ""`, `audioSeconds: 1` and `inferenceSeconds: 0.331`. This verifies model/VAD loading, process execution and JSON parsing; it is not a real-speech accuracy benchmark.

The compressed local assets were verified as follows:

| Asset | Bytes | SHA-256 |
|---|---:|---|
| `tinyasr.tzf.gz` | 33,400,935 | `5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53` |
| `silero_vad.onnx.gz` | 1,936,861 | `4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13` |

TinyASR performs VAD internally; do not apply the GigaAM worker's outer VAD segmentation to this path. Supported hints are `ru`, `en`, `uk`, `auto` and `auto-uk`; `auto` defaults to `ru,en` and `auto-uk` adds `uk`.
