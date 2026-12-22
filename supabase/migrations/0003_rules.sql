-- 2단계: 자동 분류 규칙. 메모(가맹점·받는 사람)에 keyword 가 들어가면 category 로 분류한다.
create table public.rules (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  keyword text not null check (length(trim(keyword)) > 0),
  category_id uuid not null references public.categories (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (household_id, keyword)
);
create index rules_household_idx on public.rules (household_id);
alter table public.rules enable row level security;
create policy rules_all on public.rules for all to authenticated
  using (private.is_household_member(household_id)) with check (private.is_household_member(household_id));
