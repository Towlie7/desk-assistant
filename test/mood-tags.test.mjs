import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOODS, parseReply, stripTags, createTagStripper } from '../renderer/mood/tags.js';

test('mood list', () => assert.deepEqual(MOODS,
  ['neutral', 'happy', 'smug', 'annoyed', 'flustered', 'surprised', 'thinking', 'sad', 'curious']));

test('splits at tags', () => assert.deepEqual(
  parseReply('[surprised] Wait, really? [smug] Well, obviously I knew that.'),
  { tagged: true, sections: [{ mood: 'surprised', text: 'Wait, really?' }, { mood: 'smug', text: 'Well, obviously I knew that.' }] }));

test('untagged text', () => assert.deepEqual(parseReply('Hello.'), { tagged: false, sections: [{ mood: null, text: 'Hello.' }] }));

test('text before the first tag has no mood', () => assert.deepEqual(parseReply('Oh. [happy] Nice.').sections,
  [{ mood: null, text: 'Oh.' }, { mood: 'happy', text: 'Nice.' }]));

test('case and spaces', () => assert.equal(parseReply('[ Smug ]Hi').sections[0].mood, 'smug'));

test('unknown brackets kept', () => assert.equal(stripTags('See [1] and [rocket] here, arr = [a, b]'), 'See [1] and [rocket] here, arr = [a, b]'));

test('stripTags removes tags and one following space', () =>
  assert.equal(stripTags('[smug] Obviously. [happy] Yes.'), 'Obviously. Yes.'));

test('empty sections dropped', () => assert.deepEqual(parseReply('[happy][smug] Hm.').sections, [{ mood: 'smug', text: 'Hm.' }]));

test('trailing tag ignored', () => assert.deepEqual(parseReply('Fine. [annoyed]').sections, [{ mood: null, text: 'Fine.' }]));

test('all tag, no text', () => assert.deepEqual(parseReply('[happy]'), { tagged: true, sections: [] }));

test('mangled markdown around a tag still reads cleanly', () =>
  assert.deepEqual(parseReply('**[smug]** Obviously.').sections.map((s) => s.mood), ['smug']));

test('stream: split tag never shows', () => {
  const s = createTagStripper();
  assert.deepEqual(s.push('[sm'), { text: '', moods: [] });
  assert.deepEqual(s.push('ug] Obvi'), { text: 'Obvi', moods: [{ mood: 'smug', at: 0 }] });
  assert.deepEqual(s.push('ously. [surp'), { text: 'ously. ', moods: [] });
  assert.deepEqual(s.push('rised]Wait'), { text: 'Wait', moods: [{ mood: 'surprised', at: 11 }] });
});

test('stream: non-tag bracket released', () => {
  const s = createTagStripper();
  assert.equal(s.push('see [1').text, 'see [1');   // can never become a tag: shown at once
  assert.equal(s.push('] ok').text, '] ok');
  assert.equal(createTagStripper().push('[happ').text, '');
  assert.equal(createTagStripper().push('[citation needed]').text, '[citation needed]');
});

test('stream: end flushes held text', () => {
  const s = createTagStripper();
  s.push('x [hap');
  assert.equal(s.end().text, '[hap');
});

test('common mood words a model reaches for map onto her moods', () => {
  assert.deepEqual(parseReply('[angry] Ugh, again? [excited] Oh!').sections,
    [{ mood: 'annoyed', text: 'Ugh, again?' }, { mood: 'happy', text: 'Oh!' }]);
  assert.equal(stripTags('[embarrassed] W-what?'), 'W-what?');
  assert.equal(parseReply('[Confused]: Hm.').sections[0].mood, 'thinking');
});

test('stream: a mood word tag is stripped too', () => {
  const s = createTagStripper();
  assert.deepEqual(s.push('[ang'), { text: '', moods: [] });
  assert.deepEqual(s.push('ry] Ugh'), { text: 'Ugh', moods: [{ mood: 'annoyed', at: 0 }] });
});
