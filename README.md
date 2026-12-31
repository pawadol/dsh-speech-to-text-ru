# dsh-speech-to-text-ru

**Локальное распознавание русской и английской речи для голосового ввода [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).**

Этот форк обновляет исходный `almaziphone/dsh-speech-to-text-ru` до **GigaAM-v4 e2e CTC**. Плагин использует путь `sherpa-onnx` NeMo CTC с 64 mel bins, пунктуацией, заглавными буквами и нормализацией чисел. Доступны четыре варианта весов: **INT8, INT4, FP16 storage и FP32**. Аудио обрабатывается локально и никуда не отправляется.

## Что внутри

| | |
|---|---|
| Модель | GigaAM-v4 **e2e CTC**, русский и английский |
| Варианты | `int8` (по умолчанию), `int4`, `fp16`, `fp32` |
| Рантайм | `sherpa-onnx-node` 1.13.8, CPU, NeMo CTC |
| Загрузка по умолчанию | 242,1 МБ модель + 843 Б токены + 1,8 МБ Silero VAD — около **244 МБ** |
| Целостность | Закреплены ревизия Hugging Face, размер и SHA-256 |
| Языки | `ru`, `en`, `auto`; отдельного языкового кондиционирования у CTC-экспорта нет |
| Приватность | Офлайн-инференс, без API-ключей и телеметрии |
| Платформы | Там, где DSH и нативный `sherpa-onnx` поддерживают платформу |

## Требования

- **DeepSeek Harness 0.4.0-rc.1**; в манифесте объявлено `engines.dsh: ^0.4.0-rc.1`.
- Node.js 20 или новее для независимой разработки.
- Закреплённая зависимость `sherpa-onnx-node` или рантайм, встроенный в DSH.
- Сеть для первого скачивания модели; дальше распознавание работает офлайн.

## Установка

1. Сначала включите штатный **Voice input**, чтобы появился сервис `speechToText`.
2. В **Plugins → Add plugin** выберите этот клон либо установите через CLI:

   ```bash
   dsh plugin --profile <profile> add /absolute/path/to/dsh-speech-to-text-ru
   ```

   Для установки с GitHub используется `github:pawadol/dsh-speech-to-text-ru`.
3. Откройте **Settings → Voice input** и выберите **GigaAM-v4 · RU (int8)**, если он ещё не выбран.

Строка провайдера добавляется через `cordis.patch.yml` и должна быть применена после бандла голосового ввода. Порядок автоматического fallback сохранён: `autoOrder: [deepseek-asr, sensevoice-local]`.

## Распространение

| Источник | Команда |
|---|---|
| Локальный клон | `dsh plugin --profile desktop add /path/to/checkout` |
| Форк на GitHub | `dsh plugin --profile desktop add github:pawadol/dsh-speech-to-text-ru` |
| Архив релиза | `dsh plugin --profile desktop add ./dsh-speech-to-text-ru-1.1.0.tgz` |
| npm | `dsh plugin --profile desktop add dsh-speech-to-text-ru` после публикации |

Веса модели **не входят** в пакет: закреплённые GigaAM-v4 CTC, токены и Silero VAD скачиваются один раз при подготовке и проверяются по SHA-256. По умолчанию скачивается около **244 МБ**; FP32 требует около **954 МБ**.

Публикация:

```bash
npm publish --access public
gh release create v1.1.0 --generate-notes dsh-speech-to-text-ru-1.1.0.tgz
```

## Модельные варианты

Все файлы взяты из одной закреплённой ревизии `b383b237364db47ff2e0682cde51be5396c97b7b` репозитория [ai-babai/gigaam-v4-onnx](https://huggingface.co/ai-babai/gigaam-v4-onnx). Токены общие для всех вариантов.

| `precision` | Файл | Размер | SHA-256 |
|---|---|---:|---|
| `int8` | `model.int8.onnx` | 242 080 937 Б | `0f61ec8ca69517cb68e24531c5000053b80ab84cf7071cc294571edfae493462` |
| `int4` | `model.int4.onnx` | 151 972 923 Б | `35670961667f8cd01a02a07245384225d993e86591688b37d2c2a722c92db220` |
| `fp16` | `model.fp16.onnx` | 487 691 905 Б | `4471c8b3b0c4001e3b566d3383a5e8c15bd4695ae1d7477296815a7aaeebb420` |
| `fp32` | `model.onnx` | 951 667 986 Б | `54813114c35d0ad889629b972b2dfd1837b41ddaf845fb69b5e75eba9f0d90e8` |

FP16 — это storage-вариант: upstream преобразует выбранные тензоры в FP32 для CPU-инференса. Выбор `precision` не меняет формат аудио, языки или native frontend.

## Первый запуск

Кэш по умолчанию — `~/.dsh/speech-to-text/gigaam-ru/`:

```text
models/gigaam-v4/model.int8.onnx    242 080 937 Б   # для int8
models/gigaam-v4/tokens.txt             843 Б
models/silero/silero_vad.onnx     1 807 522 Б
```

Для другого `precision` вместо `model.int8.onnx` используется соответствующий файл из таблицы. Нажмите **Download and prepare** в настройках голосового ввода либо начните запись. Существующий кэш проверяется без скачивания.

Для офлайн-установки скопируйте проверенный кэш или укажите абсолютные `modelDirectory` и `vadModelPath`. Параметр `modelOrigin` позволяет запретить другие источники и использовать только указанное зеркало.

## Настройка

Переопределите строку `speech-to-text-gigaam` в патче профиля:

```yaml
- id: speech-to-text-gigaam
  config:
    threads: 2
    precision: int8
    engine: gigaam-ctc
    idleTimeoutMs: 300000
    # modelDirectory: /absolute/path/to/models/gigaam-v4
    # vadModelPath: /absolute/path/to/silero_vad.onnx
    # modelOrigin: https://hf-mirror.com
```

| Ключ | По умолчанию | Значение |
|---|---|---|
| `providerId` | `gigaam-ru` | Идентификатор провайдера |
| `engine` | `gigaam-ctc` | Единственный поддерживаемый движок |
| `precision` | `int8` | `int8`, `int4`, `fp16` или `fp32` |
| `threads` | `2` | Потоки CPU |
| `dataRoot` | `~/.dsh/speech-to-text/gigaam-ru` | Корень кэша моделей |
| `segmentSeconds` | `30` | Максимальная длительность сегмента Silero VAD |
| `idleTimeoutMs` | `300000` | Остановить воркер после простоя; `0` держит его запущенным |
| `maxPending`, `inferenceTimeoutMs`, `prepareTimeoutMs` | `4`, `120000`, `3600000` | Очередь и таймауты |

Выбор по умолчанию для сервиса задаётся строкой `speech-to-text`: `defaultProvider: gigaam-ru`, `language: ru`.

## Движок и языки

- **`gigaam-ctc`** — GigaAM-v4 e2e CTC через `nemoCtc` и `featureDim: 64`. Поддерживаются русский и английский, пунктуация и заглавные буквы. Подсказки языка нужны для совместимости селектора, но не передаются модели: у этого экспорта нет языкового кондиционирования.
- Параметр `precision` выбирает веса, а не отдельный движок. Все варианты используют один и тот же offline CTC pipeline и общий `tokens.txt`.

## Проверка

На Windows x64 с Node 26.14.0 и `sherpa-onnx-node` 1.13.8 модель INT8 скачана, SHA-256 проверен. Русская запись длиной 11,29 с дала:

```text
Ничьих, не требуя похвал, Счастлив уж я надеждый сладкой, Что дева с трепетом любви
Посмотрит, может быть, украдкой, На песни грешные мои. У лукоморья дуб зелёный
```

Прямое декодирование заняло 0,768 с; полный pipeline worker + Silero VAD — 0,852 с. Это функциональный smoke-тест INT8, а не corpus WER-бенчмарк. Для остальных вариантов манифест содержит закреплённые размеры и SHA-256; их native-инференс нужно проверять отдельно на целевой платформе. Подробности — в [docs/asr-validation.md](docs/asr-validation.md) и [docs/model-assets.json](docs/model-assets.json).

## Разработка

```bash
npm install
node --test test/smoke.test.mjs
npm pack
node scripts/transcribe.mjs --wav samples/16k.wav --model-dir ~/.dsh/speech-to-text/gigaam-ru/models --precision int8 --json
```

Smoke-тесты не скачивают модели и не загружают нативный addon. Для реального инференса нужны закреплённые ассеты.

## Благодарности и лицензии

- Исходный провайдер: [almaziphone/dsh-speech-to-text-ru](https://github.com/almaziphone/dsh-speech-to-text-ru), MIT.
- GigaAM-v4: SaluteDevices / Sber, MIT; исходные веса — [ai-sage/GigaAM-v4](https://huggingface.co/ai-sage/GigaAM-v4).
- ONNX-экспорт: [ai-babai/gigaam-v4-onnx](https://huggingface.co/ai-babai/gigaam-v4-onnx), ревизия `b383b237364db47ff2e0682cde51be5396c97b7b`.
- `sherpa-onnx`: Apache-2.0; Silero VAD: MIT.
- Этот форк: MIT, см. [LICENSE](LICENSE).

Английская документация: [README.en.md](README.en.md).
