import assert from 'node:assert/strict';
import test from 'node:test';
import { sandboxFileId } from '../src/google-sandbox-input.ts';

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
