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

// Only stable result tokens are rendered; arbitrary provider messages stay private.
export function authorizationDiagnostic(value: string): string | null {
  const match = /^auth_status:(request|prompt):(-?\d{1,10})$/.exec(value);
  const stage = (match?.[1] ?? value.split(':')[1]) === 'request' ? 'before the prompt' : 'after the prompt';
  if (match) {
    const code = Number(match[2]);
    const hint = code === 10 ? ' Check the Android OAuth client package and signing SHA-1.'
      : code === 7 ? ' Check your connection and retry.'
      : code === 16 ? ' The request ended without a grant.' : '';
    return `Google authorization did not complete ${stage} (status ${code}).${hint}`;
  }
  if (value === 'auth_error:request' || value === 'auth_error:prompt') {
    return `Google authorization failed ${stage} without a status code.`;
  }
  return null;
}
