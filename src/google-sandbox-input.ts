const ID = /^[A-Za-z0-9_-]{10,150}$/;

/** Accept only a native-looking Docs link or bare ID, never a URL to fetch. */
export function sandboxFileId(value: string): string | null {
  const input = value.trim();
  if (ID.test(input)) return input;
  const match = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{10,150})(?:\/edit)?\/?(?:[?#][^\s]*)?$/.exec(input);
  return match?.[1] ?? null;
}

/** Device-local demo-only profile. Reject other environments and unknown keys. */
export function demoSheetConfigId(value: string): string | null {
  if (value.length > 2048) return null;
  try {
    const config: unknown = JSON.parse(value);
    if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
    if (!('schemaVersion' in config) || config.schemaVersion !== 1 ||
        !('environment' in config) || config.environment !== 'test' ||
        !('demoSheet' in config) || typeof config.demoSheet !== 'string' ||
        Object.keys(config).length !== 3) return null;
    return sandboxFileId(config.demoSheet);
  } catch {
    return null;
  }
}
