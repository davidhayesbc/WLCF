import assert from 'node:assert/strict';
import test from 'node:test';
import { authorizationDiagnostic, demoSheetConfigId, sandboxFileId } from '../src/google-sandbox-input.ts';

test('accepts a Google Sheets link or an exact Drive ID', () => {
  const id = 'Synthetic_TEST_SheetID1';
  assert.equal(sandboxFileId(id), id);
  assert.equal(sandboxFileId(` https://docs.google.com/spreadsheets/d/${id}/edit?usp=drive_link#gid=0 `), id);
});

test('rejects folders, foreign hosts and ambiguous or multiple IDs', () => {
  for (const input of ['https://drive.google.com/drive/folders/Synthetic_TEST_SheetID1',
    'https://docs.google.com.example/spreadsheets/d/Synthetic_TEST_SheetID1/edit',
    'http://docs.google.com/spreadsheets/d/Synthetic_TEST_SheetID1/edit',
    'Synthetic_TEST_SheetID1,Synthetic_TEST_SheetID2', 'short',
    'https://docs.google.com/spreadsheets/d/Synthetic_TEST_SheetID1/extra']) {
    assert.equal(sandboxFileId(input), null);
  }
});

test('accepts only a bounded version 1 test JSON for the configured sandbox', () => {
  const id = 'Synthetic_Demo_Sheet_0123456789';
  const config = { schemaVersion: 1, environment: 'test', demoSheet: `https://docs.google.com/spreadsheets/d/${id}/edit?usp=drive_link` };
  assert.equal(demoSheetConfigId(JSON.stringify(config)), id);
  assert.equal(demoSheetConfigId(JSON.stringify({ ...config, environment: 'production' })), null);
  assert.equal(demoSheetConfigId(JSON.stringify({ ...config, schemaVersion: 2 })), null);
  assert.equal(demoSheetConfigId(JSON.stringify({ ...config, extra: id })), null);
  assert.equal(demoSheetConfigId(JSON.stringify({ ...config, demoSheet: 'https://example.org' })), null);
  assert.equal(demoSheetConfigId(JSON.stringify(config).padEnd(2049)), null);
  assert.equal(demoSheetConfigId('{broken'), null);
});

test('reports structured authorization stage and status, never provider text', () => {
  assert.match(authorizationDiagnostic('auth_status:prompt:10')!, /after the prompt \(status 10\).*SHA-1/);
  assert.match(authorizationDiagnostic('auth_status:request:7')!, /before the prompt \(status 7\).*connection/);
  assert.match(authorizationDiagnostic('auth_error:prompt')!, /without a status code/);
  assert.equal(authorizationDiagnostic('auth_status:prompt:10 unexpected text'), null);
  assert.equal(authorizationDiagnostic('auth_status:unexpected:10'), null);
});
