-- Custom watermark content per link: which visitor fields are printed, plus optional fixed text.
alter table links add column watermark_fields text[] not null default '{email,date}';
alter table links add column watermark_text text;

-- Custom link addresses are matched case-insensitively.
create unique index links_slug_lower_unique on links (lower(slug));

-- NDA acceptances are signed records: they must survive deleting the link they were signed through.
-- Snapshot the names (and whether the e-mail was verified by a code) at signing time.
alter table nda_acceptances add column doc_title text;
alter table nda_acceptances add column link_name text;
alter table nda_acceptances add column otp_verified boolean;

update nda_acceptances a
set doc_title = d.title, link_name = l.name, otp_verified = l.require_otp
from links l join documents d on d.id = l.document_id
where l.id = a.link_id;

alter table nda_acceptances alter column link_id drop not null;
alter table nda_acceptances drop constraint nda_acceptances_link_id_fkey;
alter table nda_acceptances
  add constraint nda_acceptances_link_id_fkey foreign key (link_id) references links(id) on delete set null;
