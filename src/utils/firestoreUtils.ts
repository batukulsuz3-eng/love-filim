/**
 * Recursively removes `undefined` properties from plain objects and arrays
 * before writing documents to Firestore (which rejects `undefined` values),
 * while preserving special class instances such as Firestore FieldValue sentinels.
 */
export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }

  if (value !== null && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    // Preserve Firestore FieldValue / Timestamp / Date / non-plain instances untouched
    if (proto !== Object.prototype && proto !== null) {
      return value;
    }

    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (val !== undefined) {
        result[key] = stripUndefinedDeep(val);
      }
    }
    return result as T;
  }

  return value;
}
