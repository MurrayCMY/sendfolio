-- Test signings recorded before confirmation emails existed must not be emailed retroactively by the retry job.
update nda_acceptances
set email_sent_at = accepted_at
where email_sent_at is null and accepted_at < timestamptz '2026-11-24 10:45:00+00';
