'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { positiveInt, safeDisplayName, explainFailure, readBotToken } = require('../bot');

test('readBotToken accepts common environment variable names', () => {
  assert.equal(readBotToken({ DISCORD_TOKEN: 'a' }), 'a');
  assert.equal(readBotToken({ DISCORD_BOT_TOKEN: 'b' }), 'b');
  assert.equal(readBotToken({ BOT_TOKEN: 'c' }), 'c');
  assert.equal(readBotToken({ TOKEN: 'd' }), 'd');
  assert.equal(readBotToken({}), undefined);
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
