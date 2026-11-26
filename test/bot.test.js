'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { positiveInt, safeDisplayName, explainFailure, readBotToken } = require('../bot');

test('readBotToken prefers token.txt and accepts common environment variable names', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lph-token-test-'));
  const missing = path.join(dir, 'missing.txt');
  try {
    assert.equal(readBotToken({ DISCORD_TOKEN: 'a' }, missing), 'a');
    assert.equal(readBotToken({ DISCORD_BOT_TOKEN: 'b' }, missing), 'b');
    assert.equal(readBotToken({ BOT_TOKEN: 'c' }, missing), 'c');
    assert.equal(readBotToken({ TOKEN: 'd' }, missing), 'd');
    assert.equal(readBotToken({}, missing), undefined);

    const tokenFile = path.join(dir, 'token.txt');
    fs.writeFileSync(tokenFile, '  file-token\n', { mode: 0o600 });
    assert.equal(readBotToken({ TOKEN: 'env-token' }, tokenFile), 'file-token');
    fs.writeFileSync(tokenFile, '  \n');
    assert.equal(readBotToken({ TOKEN: 'env-token' }, tokenFile), 'env-token');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('positiveInt accepts only positive safe integers and otherwise uses fallback', () => {
  assert.equal(positiveInt('12', 4), 12);
  assert.equal(positiveInt('0', 4), 4);
  assert.equal(positiveInt('-5', 4), 4);
  assert.equal(positiveInt('3.5', 4), 4);
  assert.equal(positiveInt('5mb', 4), 4);
  assert.equal(positiveInt('', 4), 4);
});

test('safeDisplayName strips mentions and control-like formatting', () => {
  assert.equal(safeDisplayName('hello@everyone`\n.lua'), 'hello_everyone__.lua');
  assert.equal(safeDisplayName('x'.repeat(100)).length, 80);
});

test('failure messages expose actionable setup hints without dumping full logs', () => {
  assert.match(explainFailure('Python not found', 1), /Python 3.10/);
  assert.match(explainFailure('luau-ast not found', 1), /Luau runtime tools/);
  assert.match(explainFailure('AST parse failed: bad source', 1), /not valid Lua/);
  assert.equal(explainFailure('', 2), 'Deobfuscation failed (exit code 2).');
});
