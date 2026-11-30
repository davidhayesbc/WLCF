import { MAX_STATION_PACK_BYTES } from './station-pack.ts';

export const MAX_STATION_PACK_URL = 2048;
export type UrlImportError = 'invalid-url' | 'unavailable' | 'not-json' | 'too-large' | 'timeout' | 'cancelled';
export type UrlImportResult = { ok:true; text:string } | { ok:false; code:UrlImportError };
type ReadResponse = Pick<Response, 'ok' | 'headers' | 'body' | 'redirected'>;
type ReadFetch = (url: string, init: RequestInit) => Promise<ReadResponse>;

// Normalise public GitHub file pages without requesting the HTML page or following redirects.
export function stationPackUrl(input: string): string | null {
  const value = input.trim();
  if (value.length > MAX_STATION_PACK_URL || !/^https:\/\//i.test(value)
      || /[\u0000-\u0020\u007f\\]/.test(value)) return null;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || !url.hostname) return null;
  if (url.hostname === 'github.com' && !url.port) {
    const match = /^\/([a-z\d_.-]+)\/([a-z\d_.-]+)\/blob\/(.+)$/i.exec(url.pathname);
    if (match && !match[3].includes('%2f')) {
      return 'https://raw.githubusercontent.com/' + match[1] + '/' + match[2] + '/' + match[3];
    }
  }
  url.hash = '';
  return url.toString();
}

export async function fetchStationPackText(input: string, fetcher: ReadFetch, cancelled?: AbortSignal,
  timeoutMs = 12000): Promise<UrlImportResult> {
  const url = stationPackUrl(input);
  if (!url) return {ok:false,code:'invalid-url'};
  if (cancelled?.aborted) return {ok:false,code:'cancelled'};
  const ctrl = new AbortController();
  let timedOut = false;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let response: ReadResponse | undefined;
  let complete = false;
  const stop = () => ctrl.abort();
  cancelled?.addEventListener('abort', stop, {once:true});
  const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
  const aborted = (): UrlImportResult => ({ok:false,code:timedOut ? 'timeout' : 'cancelled'});
  try {
    response = await fetcher(url, {
      method:'GET', credentials:'omit', redirect:'error', signal:ctrl.signal,
      headers:{Accept:'application/json, text/plain;q=0.9, application/octet-stream;q=0.8'},
    });
    if (ctrl.signal.aborted) return aborted();
    if (!response.ok || response.redirected) return {ok:false,code:'unavailable'};
    const type = response.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase();
    if (type && !['application/json','text/json','text/plain','application/octet-stream'].includes(type)
      && !/^application\/[a-z0-9!#$&^_.+\-]+\+json$/.test(type)) return {ok:false,code:'not-json'};
    const length = response.headers.get('content-length');
    if (length && /^\d+$/.test(length) && Number(length) > MAX_STATION_PACK_BYTES) return {ok:false,code:'too-large'};
    reader = response.body?.getReader();
    if (!reader) return {ok:false,code:'not-json'};
    const bytes = new Uint8Array(MAX_STATION_PACK_BYTES);
    let position = 0;
    for (;;) {
      const chunk = await reader.read();
      if (ctrl.signal.aborted) return aborted();
      if (chunk.done) { complete = true; break; }
      if (chunk.value.byteLength > MAX_STATION_PACK_BYTES - position) return {ok:false,code:'too-large'};
      bytes.set(chunk.value, position);
      position += chunk.value.byteLength;
    }
    if (position === 0) return {ok:false,code:'not-json'};
    try {
      return {ok:true,text:new TextDecoder('utf-8', {fatal:true}).decode(bytes.subarray(0,position))};
    } catch { return {ok:false,code:'not-json'}; }
  } catch {
    return ctrl.signal.aborted ? aborted() : {ok:false,code:'unavailable'};
  } finally {
    clearTimeout(timer);
    cancelled?.removeEventListener('abort', stop);
    // Cancel rejection bodies and oversize streams without waiting for remote cleanup.
    if (!complete) {
      const cancel = reader ? reader.cancel() : response?.body?.cancel();
      void cancel?.catch(() => {});
      stop();
    }
    reader?.releaseLock();
  }
}
