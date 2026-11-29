-- Tracks whether a summary email was really sent (vs. skipped by the 1-hour-per-person rule).
alter table visits add column summary_emailed boolean not null default false;

-- Visits recorded before notifications existed must not trigger a flood of old open alerts / summaries.
update visits set open_notified_at = coalesce(open_notified_at, now()), summary_sent_at = coalesce(summary_sent_at, now());

create index on nda_acceptances (email_sent_at) where email_sent_at is null;
create index on visits (summary_sent_at) where summary_sent_at is null;
