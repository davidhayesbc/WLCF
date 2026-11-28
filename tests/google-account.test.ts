import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectPreviewAccount } from '../src/google-account-model.ts';

test('keep only the account label in memory, never the token or profile', () => {
  assert.deepEqual(selectPreviewAccount({
    type: 'success', data: {
      idToken: 'test-token', serverAuthCode: 'test-code',
      user: { email: 'volunteer@example.test', id: 'unused', name: 'Unused', photo: 'unused' },
    },
  }), { state: 'signed-in', account: { email: 'volunteer@example.test' } });
});

test('reject empty responses, missing proof and cancelled sign-in', () => {
  assert.deepEqual(selectPreviewAccount(null), { state: 'failed' });
  assert.deepEqual(selectPreviewAccount({ type: 'success', data: { user: { email: 'x@y' } } }), { state: 'failed' });
  assert.deepEqual(selectPreviewAccount({ type: 'cancelled' }), { state: 'cancelled' });
});
