import { describe, expect, it } from 'vitest';
import { dpSummary, gradeGoalFor, mypSummary, sameSubject, summarise, type GradeEntry } from '@/lib/ib-grades';

let n = 0;
function g(p: Partial<GradeEntry>): GradeEntry {
  n += 1;
  return {
    id: `g${String(n).padStart(3, '0')}`, subject_name: 'English', programme: 'DP', level: 'HL',
    assessment: null, criterion: null, mark: 6, assessed_on: '2026-10-01', ...p,
  };
}

describe('summative weighting', () => {
  it('counts a summative 3x a formative (DP)', () => {
    const s = dpSummary('English', [
      g({ mark: 7, assessment_type: 'summative', assessed_on: '2026-10-03' }),
      g({ mark: 3, assessment_type: 'formative', assessed_on: '2026-10-02' }),
    ]);
    // (7*3 + 3*1) / 4 = 6
    expect(s.predicted).toBe(6);
  });

  it('treats marks with no type as summative', () => {
    const s = dpSummary('English', [g({ mark: 6 }), g({ mark: 2, assessment_type: 'formative' })]);
    // (6*3 + 2) / 4 = 5
    expect(s.predicted).toBe(5);
  });

  it('weights MYP criterion averages', () => {
    const s = mypSummary('Science', [
      g({ programme: 'MYP', level: null, criterion: 'A', mark: 8, assessment_type: 'summative' }),
      g({ programme: 'MYP', level: null, criterion: 'A', mark: 4, assessment_type: 'formative' }),
    ]);
    expect(s.criteria.A).toBe(7);
  });
});

describe('subject matching', () => {
  it('matches long and short names', () => {
    expect(sameSubject('English Language and Literature', 'English')).toBe(true);
    expect(sameSubject('Maths', 'Mathematics AA')).toBe(true);
    expect(sameSubject('physics', 'Physics HL')).toBe(true);
  });
  it('does not mix up similar subjects', () => {
    expect(sameSubject('Physics', 'Physical and Health Education')).toBe(false);
    expect(sameSubject('Language Acquisition (Spanish)', 'Language and Literature (English)')).toBe(false);
    expect(sameSubject('Chemistry', 'English')).toBe(false);
  });
});

describe('grade goal', () => {
  it('aims one grade up in the task subject', () => {
    const goal = gradeGoalFor('English Language and Literature', summarise([g({ mark: 6 })]));
    expect(goal).toMatchObject({ subject: 'English', current: 6, target: 7 });
  });
  it('gives the weakest MYP criterion', () => {
    const goal = gradeGoalFor('Science', summarise([
      g({ subject_name: 'Science', programme: 'MYP', level: null, criterion: 'A', mark: 6 }),
      g({ subject_name: 'Science', programme: 'MYP', level: null, criterion: 'B', mark: 3 }),
    ]));
    expect(goal).toMatchObject({ programme: 'MYP', weakest: 'B', weakestAverage: 3 });
    expect(goal!.target).toBe(goal!.current + 1);
  });
  it('is null at a 7, with no marks, or no subject', () => {
    expect(gradeGoalFor('English', summarise([g({ mark: 7 })]))).toBeNull();
    expect(gradeGoalFor('Chemistry', summarise([g({ mark: 5 })]))).toBeNull();
    expect(gradeGoalFor(null, summarise([g({ mark: 5 })]))).toBeNull();
  });
});
