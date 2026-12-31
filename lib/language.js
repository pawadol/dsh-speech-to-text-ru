/**
 * Language and engine policy shared by the Host provider and its worker process.
 *
 * This module is intentionally dependency-free so it can be imported by the recognition
 * subprocess as well as unit-tested with plain Node.
 */

/** Engine identifiers accepted by the provider configuration. */
export const engines = ["gigaam-ctc"];

/** Every language hint the plugin understands, in selector order (`ru` first). */
export const languages = ["ru", "en", "auto"];

/** A request rejected before native inference; the loaded worker remains reusable. */
export class SpeechInputError extends Error {}

/**
 * Languages advertised for one engine.
 *
 * The registry validates the selected language against the provider's advertised list, so the
 * service default `auto` is always included. GigaAM advertises Russian and English; its native
 * configuration has no language-conditioning option.
 *
 * @param engine - configured engine id.
 * @returns advertised language hints in selector order.
 */
export function languagesForEngine(engine) {
	if (engine === "gigaam-ctc") return ["ru", "en", "auto"];
	throw new Error(`Unsupported local speech engine: ${engine}`);
}

/**
 * Map a provider language hint to the value the native engine expects.
 *
 * GigaAM-v4 is a Russian/English NeMo CTC model whose sherpa-onnx config has no language
 * conditioning option; the hint is accepted but not forwarded (`""`).
 *
 * @param engine - configured engine id.
 * @param requested - provider-level language hint (`ru`, `en`, or `auto`).
 * @returns native language hint; `""` means "engine default".
 * @throws {SpeechInputError} when the provider does not understand the requested language.
 */
export function mapLanguage(engine, requested) {
	if (!languages.includes(requested)) throw new SpeechInputError(`Unsupported speech language: ${requested}`);
	if (engine === "gigaam-ctc") return "";
	throw new Error(`Unsupported local speech engine: ${engine}`);
}
