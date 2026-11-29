-- Language the visitor used when signing the NDA ('en' | 'zh'), so the confirmation email follows it.
alter table nda_acceptances add column if not exists lang text;
