export const topics = [
  {
    id: 'diagnosis',
    label: 'What’s wrong',
    subtitle: 'Diagnosis & findings',
    gap: 'what is actually wrong',
    ask: 'what the diagnosis is',
  },
  {
    id: 'meds',
    label: 'What to do',
    subtitle: 'Medicine & treatment',
    gap: 'what medicine or treatment to take',
    ask: 'what medicine or treatment we should follow',
  },
  {
    id: 'followup',
    label: 'Who to see next',
    subtitle: 'Follow-up care',
    gap: 'when to follow up',
    ask: 'when and with whom we should follow up',
  },
  {
    id: 'return',
    label: 'When to come back',
    subtitle: 'Warning signs',
    gap: 'which warning signs mean you should come back',
    ask: 'which warning signs mean we should come back to the emergency room',
  },
] as const;
export type TopicId = (typeof topics)[number]['id'];
export type Evidence = { quote: string; sourceId: string; atMs: number };
export type Coverage = Partial<Record<TopicId, Evidence>>;
export type ReviewPhase = 'listening' | 'gaps' | 'asking' | 'recap';
export type SpeechKind = 'gaps' | 'ask' | 'recap';
export type Fragment = {
  type: 'transcript';
  id: string;
  role: 'user' | 'assistant';
  text: string;
  startMs: number;
  endMs: number;
};
export type Utterance = Omit<Fragment, 'type'>;
export type Visit = { transcript: Utterance[]; coverage: Coverage; seen: string[]; cue: boolean };
export const emptyVisit = (): Visit => ({ transcript: [], coverage: {}, seen: [], cue: false });
export const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/x[- ]ray/g, 'xray')
    .replace(/\s+/g, ' ')
    .trim();

const diagnosis =
  /\b(sprain(?:ed|s)?|strain(?:ed)?|fracture[ds]?|broken|bruis(?:e|ed|ing)|dislocat(?:ed|ion)|concussion|infection|pneumonia|appendicitis|gastro(?:enteritis)?|food poisoning)\b/;
const treatment =
  /\b(?:take|use|start|continue|avoid|stop|prescrib\w*|recommend|apply)\b.*\b(?:ibuprofen|paracetamol|acetaminophen|panadol|naproxen|aspirin|antibiotics?|amoxicillin|medicine|medication|tablets?|pills?|inhaler|cream|ointment)\b|\b(?:rest(?! of\b)|ice|elevate|keep it up|bandage|wear (?:a )?(?:brace|splint)|use crutches)\b/;
const followWho =
  /\b(?:gp|general practitioner|family doctor|your doctor|polyclinic|clinic|specialist|orthop\w*|physiotherapist|outpatient)\b/;
const followWhen =
  /\b(?:in|after|within)\s+(?:(?:about|around|roughly|another)\s+)?(?:a|an|one|two|three|four|few|several|\d+)\s+(?:days?|weeks?|months?)\b|\b(?:tomorrow|next week|this week|monday|tuesday|wednesday|thursday|friday)\b/;
const followAction = /\b(?:see|visit|book|call|schedule|follow[- ]?up|review|recheck|appointment)\b/;
const returnAction =
  /\b(?:come|go|get|head)\s+(?:back|straight)\b|\breturn\s+(?:to|if|right|immediately|straight)\b|\bseek (?:urgent|immediate|emergency) (?:care|help|attention)\b|\bcall (?:an ambulance|995|999|911)\b/;
const symptom =
  /\b(?:worse|worsen\w*|numb\w*|tingling|blue|pale|cold|weight|chest pain|breath\w*|fever|temperature|severe|bleed\w*|swell\w*|spread\w*|confus\w*|faint\w*|vomit\w*)\b/;
const question =
  /\?|^(?:(?:and|so|but|doctor|ally)[, ]+)*(?:what|when|which|who|why|how|should (?:i|we)|can (?:i|we|you)|could (?:i|we|you)|do (?:i|we)|is (?:it|this)|are (?:there|we))\b/;
const nonInstruction =
  /\b(?:we|i) (?:can't|cannot|won't|don't|didn't|couldn't)\b|\b(?:not sure|haven't (?:said|discussed)|did not (?:say|discuss)|no (?:follow[- ]?up|instructions?))\b/;

export function matchesTopic(id: TopicId, text: string) {
  const value = normalize(text);
  if (question.test(value) || nonInstruction.test(value)) return false;
  switch (id) {
    case 'diagnosis':
      return diagnosis.test(value) || /\b(?:xray|scan|ct|mri) (?:is|looks?|shows?|was)\b/.test(value);
    case 'meds':
      return treatment.test(value);
    case 'followup':
      return (
        followAction.test(value) &&
        followWhen.test(value) &&
        (followWho.test(value) || /\b(?:follow[- ]?up|review|recheck|appointment)\b/.test(value))
      );
    case 'return':
      return returnAction.test(value) && /\b(?:if|when|for)\b/.test(value) && symptom.test(value);
  }
}

export function closingCue(text: string) {
  const value = normalize(text);
  if (/\b(?:not yet|not (?:quite )?(?:good|ready)|wait|hold on|before you go|aren't|are not)\b/.test(value))
    return false;
  return /\b(?:good to go|all set to go|(?:free|okay|ok|fine|ready) to go|you can (?:go|head) (?:home|off|now|out)|you(?:'re| are) (?:being )?discharged|discharg(?:e|ing) you|we(?:'re| are) (?:all )?done|any (?:other |more |further )?questions|do you have (?:any )?questions)\b/.test(
    value,
  );
}

export function addFragment(visit: Visit, fragment: Fragment): Visit {
  if (!fragment.text || visit.seen.includes(fragment.id)) return visit;
  const transcript = [...visit.transcript];
  const last = transcript.at(-1);
  if (
    last?.role === fragment.role &&
    fragment.startMs >= last.startMs &&
    fragment.startMs - last.endMs < 1500
  ) {
    transcript[transcript.length - 1] = {
      ...last,
      text: last.text + fragment.text,
      endMs: Math.max(last.endMs, fragment.endMs),
    };
  } else transcript.push({ ...fragment });
  const current = transcript.at(-1)!;
  const coverage = { ...visit.coverage };
  if (fragment.role === 'user') {
    // shortcut: lexical evidence cannot identify the clinician; upgrade with diarization and semantic validation for real use.
    const sentences = current.text.match(/[^.!?]+[.!?]?/g) || [];
    for (const topic of topics) {
      const existing = coverage[topic.id];
      const match = sentences.find((sentence) => matchesTopic(topic.id, sentence));
      if (match && (!existing || existing.sourceId === current.id)) {
        // Keep the whole sentence as fragments arrive. Never truncate a spoken instruction.
        coverage[topic.id] = { quote: match.trim(), sourceId: current.id, atMs: current.startMs };
      }
    }
  }
  const heard = Object.keys(coverage).length;
  return {
    // Visits are capped at ten minutes; retain every utterance for transcript downloads.
    transcript,
    coverage,
    seen: [...visit.seen.slice(-4095), fragment.id],
    cue: visit.cue || (fragment.role === 'user' && heard > 0 && closingCue(current.text.slice(-350))),
  };
}

const join = (parts: string[], conjunction: string) =>
  parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} ${conjunction} ${parts.at(-1)}`;
export function missingTopics(coverage: Coverage) {
  return topics.filter((topic) => !coverage[topic.id]);
}
export function speechText(kind: SpeechKind, coverage: Coverage): string {
  const missing = missingTopics(coverage);
  if (kind === 'gaps' && missing.length)
    return `Sorry to jump in before you leave. I didn't hear anything about ${join(
      missing.map((topic) => topic.gap),
      'or',
    )}. Would you like me to ask the doctor?`;
  if (kind === 'ask' && missing.length)
    return `Doctor, before we go, could you please tell us ${join(
      missing.map((topic) => topic.ask),
      'and',
    )}?`;
  const lines = topics.flatMap((topic) =>
    coverage[topic.id] ? [`${topic.subtitle}: ${coverage[topic.id]!.quote}`] : [],
  );
  return lines.length
    ? `Here is what I heard. ${lines.join(' ')} Is that right?`
    : "I haven't heard any discharge instructions yet. Please ask the doctor to go through them with you.";
}
