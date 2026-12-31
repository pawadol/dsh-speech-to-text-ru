# GigaAM-v4 CTC E2E validation

**Verdict: use `GigaAM-v4 e2e CTC` as the direct replacement for the previous GigaAM-v3 CTC engine.** It keeps the same `nemoCtc` loader, requires `featureDim: 64` and uses the matching v4 tokens file. The release supports INT8 (default), INT4, FP16 storage and FP32 through `precision`.

The original functional validation was performed on 2026-12-30 on Windows x64 with Node 26.14.0 and `sherpa-onnx-node` 1.13.8. The release asset manifest uses upstream revision `b383b237364db47ff2e0682cde51be5396c97b7b`; its INT8 file has the same verified hash as the earlier `d39e2a200f596315acef7003d246b65a73e9a327` snapshot.

## 1. Runtime and assets

| File | Bytes | SHA-256 |
|---|---:|---|
| `model.int8.onnx` | 242 080 937 | `0f61ec8ca69517cb68e24531c5000053b80ab84cf7071cc294571edfae493462` |
| `model.int4.onnx` | 151 972 923 | `35670961667f8cd01a02a07245384225d993e86591688b37d2c2a722c92db220` |
| `model.fp16.onnx` | 487 691 905 | `4471c8b3b0c4001e3b566d3383a5e8c15bd4695ae1d7477296815a7aaeebb420` |
| `model.onnx` | 951 667 986 | `54813114c35d0ad889629b972b2dfd1837b41ddaf845fb69b5e75eba9f0d90e8` |
| `tokens.txt` | 843 | `c6a37fab667d53c37e66835c90083808daa116c3993c5e93ce518b5a3896de6e` |
| `silero_vad.onnx` | 1 807 522 | `a35ebf52fd3ce5f1469b2a36158dba761bc47b973ea3382b3186ca15b1f5af28` |

Model and tokens come from `ai-babai/gigaam-v4-onnx`, directory `ctc-e2e`. The release pins all four files to revision `b383b237364db47ff2e0682cde51be5396c97b7b`; sizes and hashes are recorded in `runtime/assets.json` and `docs/model-assets.json`.

## 2. Native configuration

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

For `int4`, `fp16` or `fp32`, replace only the model filename with `model.int4.onnx`, `model.fp16.onnx` or `model.onnx`. The e2e head provides punctuation, capitalization and number formatting. The model supports Russian and English but has no language-conditioning field in the NeMo CTC configuration. FP16 is a storage format; upstream casts it to FP32 for CPU inference.

## 3. Functional inference

Test input: the public Russian `example.wav` from `csukuangfj/sherpa-onnx-nemo-transducer-punct-giga-am-v4-ru-en-2026-11-28`, 11.29 seconds, 16 kHz mono PCM16.

| Path | Result |
|---|---|
| Direct `OfflineRecognizer` decode | 0.768 s, RTF 0.068 |
| Full worker + Silero VAD | 0.852 s |
| Model load in the direct test | 3.447 s |

Both paths returned:

```text
Ничьих, не требуя похвал, Счастлив уж я надеждый сладкой, Что дева с трепетом любви Посмотрит, может быть, украдкой, На песни грешные мои. У лукоморья дуб зелёный
```

This demonstrates model loading, native decoding, WAV handling and VAD integration for INT8. It is not a corpus accuracy benchmark; no WER claim is made. INT4, FP16 and FP32 still need native functional checks on each target platform.

## 4. Safety invariants

- Never decode fewer than 160 samples; the native runtime can abort on too-short input.
- Keep the input canonical 16 kHz mono PCM16 WAV.
- Keep the provider language hints within `ru`, `en`, `auto`; GigaAM CTC does not forward them to the native model.
- Keep model and tokens from the same pinned revision.
- Verify size and SHA-256 before using managed cache files.

## 5. Reproduce

```bash
npm install
node scripts/transcribe.mjs \
  --wav /path/to/example.wav \
  --model-dir /path/to/models \
  --engine gigaam-ctc \
  --precision int8 \
  --threads 2 \
  --json
node --test test/smoke.test.mjs
```

The expected cache layout is `models/gigaam-v4/<selected-model>`, `models/gigaam-v4/tokens.txt` and `models/silero/silero_vad.onnx`.

## 6. Remaining limits

- Only one Russian functional sample was run for INT8; English, long dictation and the other precision variants still need separate evaluation.
- Punctuation and capitalization are model output, not a guarantee of correctness.
- Performance numbers are specific to this Windows machine and should not be generalized to other platforms or weight variants.
