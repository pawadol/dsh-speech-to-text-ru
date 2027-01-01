/**
 * Language and engine policy shared by the Host provider and its worker process.
 *
 * This module is intentionally dependency-free so it can be imported by the recognition
 * subprocess as well as unit-tested with plain Node.
 */

/** Engine identifiers accepted by the provider configuration. */
export const engines = ["gigaam-ctc", "gigaam-v4-rnnt", "gigaam-multilingual-v2"];

/** Every language hint the plugin understands, in selector order (`ru` first). */
export const languages = [
	"ru", "en", "auto", "kk", "ky", "uz", "be", "fr", "es", "ba", "ka", "hy",
	"ro", "tk", "az", "tg", "de", "it", "nl", "pl", "pt", "tt"
];

/** A request rejected before native inference; the loaded worker remains reusable. */
export class SpeechInputError extends Error {}

/**
 * Languages advertised for one engine.
 *
 * The registry validates the selected language against the provider's advertised list, so the
 * service default `auto` is always included. v4 models advertise Russian and English; the
 * multilingual RNN-T export advertises its 21 languages in automatic mode.
 *
 * @param engine - configured engine id.
 * @returns advertised language hints in selector order.
 */
export function languagesForEngine(engine) {
	if (engine === "gigaam-ctc" || engine === "gigaam-v4-rnnt") return ["ru", "en", "auto"];
	if (engine === "gigaam-multilingual-v2") return [...languages];
	throw new Error(`Unsupported local speech engine: ${engine}`);
}

/**
 * Map a provider language hint to the value the native engine expects.
 *
 * The sherpa-onnx GigaAM exports have no input language slot. The multilingual q8 export
 * has its language conditioning baked to `auto`; the hint is accepted but not forwarded (`""`).
 *
 * @param engine - configured engine id.
 * @param requested - provider-level language hint.
 * @returns native language hint; `""` means "engine default".
 * @throws {SpeechInputError} when the provider does not understand the requested language.
 */
export function mapLanguage(engine, requested) {
	if (!engines.includes(engine)) throw new Error(`Unsupported local speech engine: ${engine}`);
	if (!languagesForEngine(engine).includes(requested)) throw new SpeechInputError(`Unsupported speech language: ${requested}`);
	return "";
}
