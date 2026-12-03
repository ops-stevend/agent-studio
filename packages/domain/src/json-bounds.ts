export interface JsonBoundsDiagnostic {
  severity: 'error';
  code: string;
  path: string;
  message: string;
}
const diagnostic = (code: string, path: string, message: string): JsonBoundsDiagnostic => ({
  severity: 'error',
  code,
  path,
  message,
});

/** Bound plain JSON before passing it to recursive schema parsers or compilers. */
export function checkJsonBounds(value: unknown, maxBytes = 1_048_576): JsonBoundsDiagnostic[] {
  const seen = new WeakSet<object>();
  let nodes = 0;
  let approximateBytes = 0;
  const visit = (item: unknown, depth: number): boolean => {
    if (++nodes > 20_000 || depth > 64) return false;
    if (
      item === null ||
      typeof item === 'boolean' ||
      (typeof item === 'number' && Number.isFinite(item))
    )
      return true;
    if (typeof item === 'string') {
      approximateBytes += item.length;
      return approximateBytes <= maxBytes;
    }
    if (typeof item !== 'object' || seen.has(item)) return false;
    if (Array.isArray(item) && item.length > 20_000) return false;
    if (Array.isArray(item) && Object.getPrototypeOf(item) !== Array.prototype) return false;
    if (
      !Array.isArray(item) &&
      Object.getPrototypeOf(item) !== Object.prototype &&
      Object.getPrototypeOf(item) !== null
    )
      return false;
    seen.add(item);
    const keys = Reflect.ownKeys(item);
    if (Array.isArray(item) && keys.length !== item.length + 1) return false;
    const valid = keys.every((key) => {
      if (typeof key !== 'string') return false;
      if (Array.isArray(item) && key === 'length') return true;
      if (Array.isArray(item) && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= item.length))
        return false;
      approximateBytes += key.length;
      const descriptor = Object.getOwnPropertyDescriptor(item, key);
      return (
        descriptor !== undefined &&
        descriptor.enumerable === true &&
        'value' in descriptor &&
        approximateBytes <= maxBytes &&
        visit(descriptor.value, depth + 1)
      );
    });
    seen.delete(item);
    return valid;
  };
  if (!visit(value, 0))
    return [
      diagnostic(
        'json.bounds',
        '',
        'Expected finite plain JSON within depth 64, 20,000 values, and configured size limits',
      ),
    ];
  let bytes = 0;
  for (const character of JSON.stringify(value)) {
    const code = character.codePointAt(0)!;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
    if (bytes > maxBytes) return [diagnostic('json.size', '', `JSON exceeds ${maxBytes} bytes`)];
  }
  return [];
}
