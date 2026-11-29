-- Follow-up tracking for visitors: a short internal note and a pipeline status.
-- Additive only: two nullable columns, nothing existing is changed or rewritten.
alter table visitors add column if not exists note text;
alter table visitors add column if not exists status text;
