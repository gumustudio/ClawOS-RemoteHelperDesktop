import test from 'node:test';
import assert from 'node:assert/strict';
import { clearDidaOAuthStatesForTest, consumeDidaOAuthState, createDidaOAuthState } from '../src/utils/didaOAuthState';

test('Dida OAuth state is random, required, one-time, and expires', () => {
  clearDidaOAuthStatesForTest();
  const createdAt = 1_000;
  const state = createDidaOAuthState(createdAt);

  assert.ok(state.length >= 40);
  assert.equal(consumeDidaOAuthState('', createdAt + 1), false);
  assert.equal(consumeDidaOAuthState(state, createdAt + 1), true);
  assert.equal(consumeDidaOAuthState(state, createdAt + 2), false);

  const expiredState = createDidaOAuthState(createdAt);
  assert.equal(consumeDidaOAuthState(expiredState, createdAt + 10 * 60 * 1000), false);
});
