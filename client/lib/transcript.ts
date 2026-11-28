import type { Utterance } from '../../shared/discharge.ts';

export function transcriptText(lines: Utterance[], rehearsal: boolean): string {
  const heading = rehearsal ? 'Ally transcript — scripted demo' : 'Ally visit transcript';
  const conversation = lines
    .map((line) => `${line.role === 'assistant' ? 'Ally' : 'Conversation'}:\n${line.text}`)
    .join('\n\n');
  return `${heading}\n\n${conversation}\n`;
}
