-- Whether a mark came from a formative (practice) or summative (counts) assessment.
-- IB final grades are judged from summative work, so summative marks weigh more in
-- TaskTrack's predicted grades. Older marks have no type and are treated as summative.
alter table public.ib_grades
  add column if not exists assessment_type text
  check (assessment_type is null or assessment_type in ('formative', 'summative'));
