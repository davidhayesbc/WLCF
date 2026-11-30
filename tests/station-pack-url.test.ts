import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fetchStationPackText, stationPackUrl } from '../src/station-pack-url.ts';
import { MAX_STATION_PACK_BYTES, parseStationPack } from '../src/station-pack.ts';

const raw = 'https://raw.githubusercontent.com/davidhayesbc/WLCF/main/design/fixtures/test-wlcf-organization-pack.json';
const fixture = readFileSync(new URL('../design/fixtures/test-wlcf-organization-pack.json', import.meta.url),'utf8');

test('accepts HTTPS raw URLs and makes GitHub blob links raw, without forwarding queries', () => {
  assert.equal(stationPackUrl(raw), raw);
  assert.equal(stationPackUrl(' https://github.com/davidhayesbc/WLCF/blob/main/design/fixtures/test-wlcf-organization-pack.json?raw=true#x '), raw);
  assert.equal(stationPackUrl('https://example.test/data?version=2#not-sent'), 'https://example.test/data?version=2');
  for (const s of ['http://example.test/data','file:///lake.json','javascript:1','https://name:password@example.test/','https://github.com\\@other.test/', 'https://']) {
    assert.equal(stationPackUrl(s),null,s);
  }
});

test('downloads text/plain without cookies or redirects and uses the same strict pack parser', async () => {
  const result = await fetchStationPackText(raw, async (url, init) => {
    assert.equal(url,raw);
    assert.equal(init.credentials,'omit');
    assert.equal(init.redirect,'error');
    assert.equal(init.method,'GET');
    assert.equal(new Headers(init.headers).has('authorization'),false);
    return new Response(fixture,{headers:{'Content-Type':'text/plain; charset=utf-8'}});
  });
  assert.equal(result.ok,true);
  assert.equal(result.ok && parseStationPack(result.text).ok,true);
});

test('blocks HTML, redirects, missing files and declared large response bodies', async () => {
  assert.deepEqual(await fetchStationPackText(raw,async()=>new Response('<p>sign in</p>',{headers:{'content-type':'text/html'}})),{ok:false,code:'not-json'});
  assert.deepEqual(await fetchStationPackText(raw,async()=>new Response(null,{status:302})),{ok:false,code:'unavailable'});
  assert.deepEqual(await fetchStationPackText(raw,async()=>new Response(null,{status:404})),{ok:false,code:'unavailable'});
  assert.deepEqual(await fetchStationPackText(raw,async()=>new Response('x',{headers:{'content-length':String(MAX_STATION_PACK_BYTES+1)}})),{ok:false,code:'too-large'});
});

test('caps streamed download size even with no advertised length and cancels the stream', async () => {
  let reads=0, cancelled=false;
  const body = new ReadableStream<Uint8Array>({
    pull(c) { reads++; c.enqueue(new Uint8Array(Math.ceil(MAX_STATION_PACK_BYTES/2))); },
    cancel() { cancelled=true; },
  },{highWaterMark:0});
  assert.deepEqual(await fetchStationPackText(raw,async()=>new Response(body)),{ok:false,code:'too-large'});
  assert.equal(reads,3);
  assert.equal(cancelled,true);
});

test('a started request supports a bounded timeout and an explicit cancel', async () => {
  const wait = async (_:string,init:RequestInit):Promise<Response> => new Promise((_,reject) => {
    init.signal?.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});
  });
  assert.deepEqual(await fetchStationPackText(raw,wait,undefined,10),{ok:false,code:'timeout'});
  const ctrl=new AbortController();
  const pending=fetchStationPackText(raw,wait,ctrl.signal);
  ctrl.abort();
  assert.deepEqual(await pending,{ok:false,code:'cancelled'});
});

test('decodes multipart UTF-8 chunks and rejects invalid UTF-8', async () => {
  const utf=new TextEncoder().encode('{"name":"Forêt"}');
  const stream=new ReadableStream<Uint8Array>({start(c) { for (const byte of utf) c.enqueue(Uint8Array.of(byte)); c.close(); }});
  assert.deepEqual(await fetchStationPackText(raw,async()=>new Response(stream)),{ok:true,text:'{"name":"Forêt"}'});
  assert.deepEqual(await fetchStationPackText(raw,async()=>new Response(Uint8Array.of(255))),{ok:false,code:'not-json'});
});
