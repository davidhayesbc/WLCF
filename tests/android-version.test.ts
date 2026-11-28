import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const script = fileURLToPath(new URL('../scripts/prepare-unsigned-android.mjs', import.meta.url));
const { expo } = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8'));

test('Android preview uses SemVer and the same increasing integer build code', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'wlcf-version-'));
  try {
    const gradle = join(cwd, 'android/app/build.gradle');
    mkdirSync(join(cwd, 'android/app'), { recursive: true });
    writeFileSync(gradle, [
      '        versionCode 1',
      '        versionName "0.1.0"',
      '            signingConfig signingConfigs.debug',
      '            signingConfig signingConfigs.debug',
    ].join('\n'));
    const env = { ...process.env, GITHUB_RUN_NUMBER: '6' };
    const result = spawnSync(process.execPath, [script], { cwd, env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const config = readFileSync(gradle, 'utf8');
    assert.ok(config.includes('versionCode 6'));
    assert.ok(config.includes(`versionName "${expo.version}-preview.6"`));
    assert.equal(config.match(/signingConfig signingConfigs\.debug/g)?.length, 1);
    assert.equal(spawnSync(process.execPath, [script, '--version'], { cwd, env, encoding: 'utf8' }).stdout.trim(),
      `${expo.version}-preview.6`);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('Android preview rejects a missing or invalid run number', () => {
  for (const value of ['', '06', '6.2', '2100000000']) {
    const result = spawnSync(process.execPath, [script, '--version'], {
      env: { ...process.env, GITHUB_RUN_NUMBER: value },
      encoding: 'utf8',
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /valid GitHub run number/);
  }
});
