import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveRelPath, sanitizeSegment } from '../src/files.js';
import { makeHlc } from '../src/hlc.js';

test('sanitizeSegment replaces illegal characters and trims trailing dots', () => {
  assert.equal(sanitizeSegment('a/b:c*?'), 'a-b-c');
  assert.equal(sanitizeSegment('  spaced out  '), 'spaced out');
  assert.equal(sanitizeSegment('trailing...'), 'trailing');
});

test('deriveRelPath: root note and nested folder', () => {
  assert.equal(deriveRelPath('', 'My Note', 'id1', new Set()), 'My Note.md');
  assert.equal(deriveRelPath('projects/alpha', 'Plan', 'id2', new Set()), 'projects/alpha/Plan.md');
});

test('deriveRelPath: empty/illegal title falls back to id', () => {
  assert.equal(deriveRelPath('', '///', 'abc123', new Set()), 'abc123.md');
});

test('deriveRelPath: collision gets a short id suffix', () => {
  const taken = new Set(['Note.md']);
  assert.equal(deriveRelPath('', 'Note', 'abcdef123456', taken), 'Note (abcdef).md');
});

test('hlc is monotonic and jumps ahead of observed remote timestamps', () => {
  const hlc = makeHlc(0, () => 100); // frozen wall clock
  assert.equal(hlc.now(), 100);
  assert.equal(hlc.now(), 101); // never repeats
  hlc.observe(5000);
  assert.equal(hlc.now(), 5001); // jumps past the observed remote ts
  assert.equal(hlc.value, 5001);
});
