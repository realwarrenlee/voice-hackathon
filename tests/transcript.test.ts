import test from 'node:test';
import assert from 'node:assert/strict';
import { transcriptText } from '../client/lib/transcript.ts';
import { addFragment, emptyVisit } from '../shared/discharge.ts';

test('text download preserves full instructions, speaker order, and plain text', () => {
  const text = transcriptText(
    [
      {
        id: '1',
        role: 'user',
        text: 'Take ibuprofen, four hundred milligrams twice a day with food. Keep <this> exactly.',
        startMs: 0,
        endMs: 1000,
      },
      { id: '2', role: 'assistant', text: 'When should we follow up?', startMs: 2000, endMs: 3000 },
    ],
    false,
  );
  assert.equal(
    text,
    'Ally visit transcript\n\nConversation:\nTake ibuprofen, four hundred milligrams twice a day with food. Keep <this> exactly.\n\nAlly:\nWhen should we follow up?\n',
  );
});

test('scripted exports are labeled as demos', () => {
  assert.match(transcriptText([], true), /^Ally transcript — scripted demo\n/);
});

test('downloads retain the beginning of visits longer than one hundred utterances', () => {
  let visit = emptyVisit();
  for (let index = 0; index < 120; index++) {
    visit = addFragment(visit, {
      type: 'transcript',
      id: String(index),
      role: 'user',
      text: `Sentence ${index}.`,
      startMs: index * 3000,
      endMs: index * 3000 + 1000,
    });
  }
  const text = transcriptText(visit.transcript, false);
  assert.ok(text.includes('Sentence 0.'));
  assert.ok(text.includes('Sentence 119.'));
  assert.equal(visit.transcript.length, 120);
});
