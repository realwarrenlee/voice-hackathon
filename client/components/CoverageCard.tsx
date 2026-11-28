import { Check } from 'lucide-react';
import type { Evidence } from '../../shared/discharge.ts';
import { topics } from '../../shared/discharge.ts';

const descriptions = {
  diagnosis: ['Diagnosis', 'What’s wrong and what was found.'],
  meds: ['Treatment', 'Medicine, doses, and care at home.'],
  followup: ['Follow-up', 'Who to see next, and when.'],
  return: ['When to return', 'Warning signs to come back for.'],
};

export function CoverageCard({ topic, evidence }: { topic: (typeof topics)[number]; evidence?: Evidence }) {
  const [label, hint] = descriptions[topic.id];
  return (
    <article className={`coverage-card ${evidence ? 'heard' : 'unheard'}`}>
      <span className="topic-check" aria-hidden="true">
        {evidence && <Check size={14} strokeWidth={2.5} />}
      </span>
      <div className="topic-content">
        <div className="topic-heading">
          <h3>{label}</h3>
          {evidence && <span className="coverage-status">Heard</span>}
        </div>
        {evidence ? (
          <blockquote className="evidence" tabIndex={0} aria-label={`${label} quote`}>
            “{evidence.quote}”
          </blockquote>
        ) : (
          <p className="topic-hint">{hint}</p>
        )}
      </div>
    </article>
  );
}
