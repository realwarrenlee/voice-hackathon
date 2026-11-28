import test from 'node:test';
import assert from 'node:assert/strict';
import { addFragment, closingCue, emptyVisit, matchesTopic, speechText } from '../shared/discharge.ts';
import type { Fragment, TopicId } from '../shared/discharge.ts';

const examples: [string, TopicId[]][] = [
  ["Your X-ray looks fine. It's a sprained ankle.", ['diagnosis']],
  ['Take ibuprofen four hundred milligrams twice a day with food.', ['meds']],
  ['Rest it, ice it, and keep it up.', ['meds']],
  ["See your GP in about a week if it's not better.", ['followup']],
  ["Come back right away if your foot goes numb or blue, or you can't put any weight on it.", ['return']],
  ['The rest of the afternoon is quiet.', []],
  ["We can't come back tomorrow.", []],
  ['When should I follow up?', []],
  ['What warning signs mean I should come back?', []],
  ['Could you tell me when to see my GP in a week?', []],
  ['You mentioned follow-up and warning signs.', []],
  ["I haven't discussed follow-up.", []],
  ['You should follow up with your doctor.', []],
];
for (const [text, expected] of examples)
  test(`coverage: ${text}`, () => {
    const ids: TopicId[] = ['diagnosis', 'meds', 'followup', 'return'];
    assert.deepEqual(
      ids.filter((id) => matchesTopic(id, text)),
      expected,
    );
  });
const fragment = (
  text: string,
  id: string,
  role: 'user' | 'assistant' = 'user',
  startMs = 1000,
): Fragment => ({ type: 'transcript', id, role, text, startMs, endMs: startMs + 300 });
test('evidence grows with transcript deltas, ignores assistant speech and deduplicates', () => {
  let visit = addFragment(emptyVisit(), fragment('Take ibuprofen', 'a'));
  visit = addFragment(visit, fragment(', four hundred milligrams twice a day with food.', 'b', 'user', 1300));
  assert.equal(visit.coverage.meds?.quote, 'Take ibuprofen, four hundred milligrams twice a day with food.');
  assert.equal(addFragment(visit, fragment('duplicate', 'b')), visit);
  visit = addFragment(visit, fragment('See your GP in a week.', 'c', 'assistant', 2000));
  assert.equal(visit.coverage.followup, undefined);
  visit = addFragment(visit, fragment("We can't come back tomorrow.", 'd', 'user', 6000));
  assert.equal(visit.coverage.return, undefined);
  assert.match(visit.coverage.meds!.quote, /with food/);
});
test('closing cues are guarded and come only from user speech', () => {
  assert.equal(closingCue("Alright, you're good to go."), true);
  assert.equal(closingCue('Do you have any questions?'), true);
  assert.equal(closingCue("You're not ready to go yet."), false);
  assert.equal(closingCue("Wait, you're not good to go."), false);
  let visit = addFragment(emptyVisit(), fragment("You're good to go.", 'a'));
  assert.equal(visit.cue, false);
  visit = addFragment(visit, fragment("It's a sprained ankle.", 'b', 'user', 4000));
  visit = addFragment(visit, fragment("You're good to go.", 'c', 'assistant', 6000));
  assert.equal(visit.cue, false);
  visit = addFragment(visit, fragment("You're good to go.", 'd', 'user', 9000));
  assert.equal(visit.cue, true);
});
test('gap speech names only gaps; recap preserves complete quotes and does not invent content', () => {
  const coverage = {
    diagnosis: { quote: "It's a sprained ankle.", sourceId: 'a', atMs: 0 },
    meds: { quote: 'Take ibuprofen, four hundred milligrams twice a day with food.', sourceId: 'b', atMs: 1 },
  };
  const gaps = speechText('gaps', coverage);
  assert.match(gaps, /when to follow up/);
  assert.match(gaps, /warning signs/);
  assert.doesNotMatch(gaps, /what is actually wrong/);
  const recap = speechText('recap', coverage);
  assert.ok(recap.includes(coverage.meds.quote));
  assert.doesNotMatch(recap, /Follow-up care:/);
});
