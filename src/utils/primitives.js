/**
 * Primitive normalization helpers for coercing user-provided values into
 * predictable booleans.
 */

/**
 * Coerces a user-provided value into a boolean. Booleans pass through
 * unchanged, numbers map to `true` when non-zero and finite, and strings
 * accept the common truthy/falsy spellings before falling back to numeric
 * coercion. Every other value resolves to the provided fallback.
 *
 * @param {unknown} candidate - Value to evaluate.
 * @param {boolean} [fallback=false] - Replacement used when the candidate
 *   cannot be interpreted.
 * @returns {boolean} Normalized boolean value.
 */
export function coerceBoolean(candidate, fallback = false) {
  const normalizedFallback = Boolean(fallback);

  if (typeof candidate === "boolean") {
    return candidate;
  }

  if (candidate == null) {
    return normalizedFallback;
  }

  if (typeof candidate === "number") {
    return Number.isFinite(candidate) ? candidate !== 0 : normalizedFallback;
  }

  if (typeof candidate === "string") {
    const normalized = candidate.trim().toLowerCase();

    if (normalized.length === 0) return normalizedFallback;
    if (normalized === "true" || normalized === "yes" || normalized === "on") {
      return true;
    }
    if (normalized === "false" || normalized === "no" || normalized === "off") {
      return false;
    }

    const numeric = Number(normalized);

    if (!Number.isNaN(numeric)) {
      return numeric !== 0;
    }

    return normalizedFallback;
  }

  return normalizedFallback;
}

/**
 * Returns the candidate string when it is non-empty, otherwise falls back to
 * the provided value. Helps normalize optional labels and colour values
 * without sprinkling repeated `typeof`/`length` guards throughout the codebase.
 *
 * @param {unknown} candidate - Value to evaluate.
 * @param {string|null} [fallback=null] - Replacement when the candidate is not
 *   a non-empty string.
 * @returns {string|null} A non-empty string or the fallback value.
 */
export function resolveNonEmptyString(candidate, fallback = null) {
  if (typeof candidate !== "string") {
    return fallback;
  }

  const trimmed = candidate.trim();

  return trimmed.length > 0 ? trimmed : fallback;
}
