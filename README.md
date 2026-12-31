# dsh-speech-to-text-ru

**Локальное распознавание русской и английской речи для голосового ввода [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).**

Этот форк обновляет исходный `almaziphone/dsh-speech-to-text-ru` до **GigaAM-v4 e2e CTC INT8**. Плагин использует прежний путь `sherpa-onnx` NeMo CTC, но с 64 mel bins, пунктуацией, заглавными буквами и нормализацией чисел. Whisper Small остаётся многоязычным запасным движком. Аудио обрабатывается локально и никуда не отправляется.

## Что внутри

| | |
|---|---|
| Модель | GigaAM-v4 **e2e CTC INT8**, русский и английский |
| Рантайм | `sherpa-onnx-node` 1.13.8, CPU, NeMo CTC |
| Загрузка | 242,1 МБ модель + 843 Б токены + 1,8 МБ Silero VAD — около **244 МБ** |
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

Строка провайдера добавляется через `cordis.patch.yml` и должна быть применена после бандла голосового ввода.

## Распространение

| Источник | Команда |
|---|---|
| Локальный клон | `dsh plugin --profile desktop add /path/to/checkout` |
| Форк на GitHub | `dsh plugin --profile desktop add github:pawadol/dsh-speech-to-text-ru` |
| Архив релиза | `dsh plugin --profile desktop add ./dsh-speech-to-text-ru-0.2.0.tgz` |
| npm | `dsh plugin --profile desktop add dsh-speech-to-text-ru` после публикации |

Веса модели **не входят** в пакет: закреплённые GigaAM-v4 INT8, токены и Silero VAD — около **244 МБ** — скачиваются один раз при подготовке и проверяются по SHA-256.

Публикация:

```bash
npm publish --access public
gh release create v0.2.0 --generate-notes dsh-speech-to-text-ru-0.2.0.tgz
```

## Первый запуск

Кэш по умолчанию — `~/.dsh/speech-to-text/gigaam-ru/`:

```text
models/gigaam-v4/model.int8.onnx    242 080 937 Б
models/gigaam-v4/tokens.txt             843 Б
models/silero/silero_vad.onnx     1 807 522 Б
```

Нажмите **Download and prepare** в настройках голосового ввода либо начните запись. Существующий кэш проверяется без скачивания.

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
| `engine` | `gigaam-ctc` | `gigaam-ctc` или `whisper` |
| `precision` | `int8` | Сейчас закреплены только INT8-ассеты |
| `threads` | `2` | Потоки CPU |
| `dataRoot` | `~/.dsh/speech-to-text/gigaam-ru` | Корень кэша моделей |
| `segmentSeconds` | `30` | Максимальная длительность сегмента Silero VAD |
| `idleTimeoutMs` | `300000` | Остановить воркер после простоя; `0` держит его запущенным |
| `maxPending`, `inferenceTimeoutMs`, `prepareTimeoutMs` | `4`, `120000`, `3600000` | Очередь и таймауты |

Выбор по умолчанию для сервиса задаётся строкой `speech-to-text`: `defaultProvider: gigaam-ru`, `language: ru`.

## Движки и языки

- **`gigaam-ctc`** — GigaAM-v4 e2e CTC INT8 через `nemoCtc` и `featureDim: 64`. Поддерживаются русский и английский, пунктуация и заглавные буквы. Подсказки языка нужны для совместимости селектора, но не передаются модели: у этого экспорта нет языкового кондиционирования.
- **`whisper`** — многоязычный запасной Whisper Small INT8 с `featureDim: 80`. Поддерживаются `ru`, `en` и `auto`; `auto` преобразуется в пустую строку, потому что нативный sherpa-onnx отклоняет литерал `auto`.

## Проверка

На Windows x64 с Node 26.14.0 и `sherpa-onnx-node` 1.13.8 модель скачана, SHA-256 проверен. Русская запись длиной 11,29 с дала:

```text
Ничьих, не требуя похвал, Счастлив уж я надеждый сладкой, Что дева с трепетом любви
Посмотрит, может быть, украдкой, На песни грешные мои. У лукоморья дуб зелёный
```

Прямое декодирование заняло 0,768 с; полный pipeline worker + Silero VAD — 0,852 с. Это функциональный smoke-тест, а не corpus WER-бенчмарк. Подробности — в [docs/asr-validation.md](docs/asr-validation.md) и [docs/model-assets.json](docs/model-assets.json).

## Разработка

```bash
npm install
node --test test/smoke.test.mjs
npm pack
node scripts/transcribe.mjs --wav samples/16k.wav --model-dir ~/.dsh/speech-to-text/gigaam-ru/models --json
```

Smoke-тесты не скачивают модели и не загружают нативный addon. Для реального инференса нужны закреплённые ассеты.

## Благодарности и лицензии

- Исходный провайдер: [almaziphone/dsh-speech-to-text-ru](https://github.com/almaziphone/dsh-speech-to-text-ru), MIT.
- GigaAM-v4: SaluteDevices / Sber, MIT; исходные веса — [ai-sage/GigaAM-v4](https://huggingface.co/ai-sage/GigaAM-v4).
- INT8 ONNX-экспорт: [ai-babai/gigaam-v4-onnx](https://huggingface.co/ai-babai/gigaam-v4-onnx), ревизия `d39e2a200f596315acef7003d246b65a73e9a327`.
- `sherpa-onnx`: Apache-2.0; Silero VAD: MIT; ассеты Whisper — по их upstream-лицензиям.
- Этот форк: MIT, см. [LICENSE](LICENSE).

Английская документация: [README.en.md](README.en.md).
