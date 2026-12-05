import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { MAX_STATION_PACK_BYTES } from '../src/station-pack.ts';

const require = createRequire(import.meta.url);
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const { wireLakeFileIntent } = require('../plugins/with-lake-file-intent.cjs') as {
  wireLakeFileIntent(source: string): string;
};

test('Android Open with advertises JSON only, through content URI read grants', () => {
  const { expo } = JSON.parse(read('../app.json'));
  const { android } = JSON.parse(read('../modules/wlcf-google-sandbox/expo-module.config.json'));
  assert.deepEqual(expo.android.intentFilters, [{
    action: 'VIEW', category: ['DEFAULT'],
    data: ['application/json', 'text/json'].map(mimeType => ({ scheme: 'content', mimeType })),
  }]);
  assert.ok(expo.plugins.includes('./plugins/with-lake-file-intent.cjs'));
  assert.ok(android.modules.includes('ca.whistlerlakes.wlcf.sandbox.LakeFileModule'));
  const kt = read('../modules/wlcf-google-sandbox/android/src/main/java/ca/whistlerlakes/wlcf/sandbox/LakeFileModule.kt');
  assert.match(kt, /MAX_BYTES = 192 \* 1024/);
  assert.equal(MAX_STATION_PACK_BYTES, 192 * 1024);
});

test('prebuild queues initial and subsequent files before the React lifecycle and is idempotent', () => {
  const template = 'class MainActivity : ReactActivity() {\n  override fun onCreate(savedInstanceState: Bundle?) {\n    super.onCreate(null)\n  }\n}';
  const wired = wireLakeFileIntent(template);
  assert.match(wired, /LakeFileInbox\.offer\(intent\)\n    super\.onCreate\(null\)/);
  assert.match(wired, /LakeFileInbox\.offer\(intent\)\n    super\.onNewIntent\(intent\)/);
  assert.equal(wireLakeFileIntent(wired), wired);
  assert.throws(() => wireLakeFileIntent(template.replace('super.onCreate(null)', 'super.onCreate(savedInstanceState)')));
});
