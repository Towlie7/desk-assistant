import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessMood } from '../renderer/mood/guess.js';

const cases = [
  ['Hmm, let me think about that.', 'thinking'],
  ['Wait, what?!', 'surprised'],
  ['Obviously. I did tell you.', 'smug'],
  ["I'm sorry, that's rough.", 'sad'],
  ['Haha, that is great!', 'happy'],
  ['Ugh. Fine.', 'annoyed'],
  ["I-it's not like I care!", 'flustered'],
  ['Interesting, how does that work?', 'curious'],
  ['The file is in your Documents folder.', 'neutral'],
  ['', 'neutral']
];
for (const [text, mood] of cases) test(`${JSON.stringify(text)} → ${mood}`, () => assert.equal(guessMood(text), mood));

test('a mood that is rare in her mode is never guessed', () => {
  assert.equal(guessMood('Obviously.'), 'smug');
  assert.equal(guessMood('Obviously.', ['smug']), 'neutral');
  assert.equal(guessMood('Obviously.', ['sad']), 'smug');
});
