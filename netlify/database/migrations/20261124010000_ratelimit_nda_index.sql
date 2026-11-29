-- Generic rate-limit event log (OTP, password attempts, form submissions)
create table rate_events (
  id bigserial primary key,
  kind text not null,
  key text not null,
  created_at timestamptz not null default now()
);
create index on rate_events (kind, key, created_at desc);

-- At most one active NDA version
create unique index nda_versions_one_active on nda_versions (active) where active;
create index on nda_acceptances (visitor_id, nda_version_id);
