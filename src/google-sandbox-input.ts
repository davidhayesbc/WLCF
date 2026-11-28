const ID = /^[A-Za-z0-9_-]{10,150}$/;

/** Accept only a native-looking Docs link or bare ID, never a URL to fetch. */
export function sandboxFileId(value: string): string | null {
  const input = value.trim();
  if (ID.test(input)) return input;
  const match = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{10,150})(?:\/edit)?\/?(?:[?#][^\s]*)?$/.exec(input);
  return match?.[1] ?? null;
}
