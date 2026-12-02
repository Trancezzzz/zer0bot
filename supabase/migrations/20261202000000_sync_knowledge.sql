-- Knowledge sources (their extracted text, encrypted like everything else) sync too.
alter table public.sync_records drop constraint sync_records_kind_check;
alter table public.sync_records add constraint sync_records_kind_check
  check (kind in ('bot', 'conversation', 'project', 'prompt', 'memory', 'knowledge'));
