-- 0단계, 1단계 스키마: 가계부, 구성원, 카테고리, 예산, 소비 기록
-- 이후 단계의 테이블(rules, settlements, accounts 등)은 그 단계의 마이그레이션에서 추가한다.

create schema if not exists private;

create table public.households (
  id uuid primary key default gen_random_uuid(),
  app_name text not null default '내 가계부',
  start_day int not null default 1 check (start_day between 1 and 28),
  created_at timestamptz not null default now()
);

create table public.members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null,
  kind text not null default 'person' check (kind in ('person', 'shared')),
  sort int not null default 0,
  user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
-- 지금은 계정 하나가 가계부 하나에만 속한다.
create unique index members_user_id_key on public.members (user_id) where user_id is not null;
create index members_household_idx on public.members (household_id);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  group_key text not null check (group_key in ('income', 'saving', 'invest', 'fixed', 'variable')),
  name text not null,
  sort int not null default 0,
  archived boolean not null default false
);
create index categories_household_idx on public.categories (household_id);

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  period text not null check (period ~ '^\d{4}-\d{2}$'),
  category_id uuid not null references public.categories (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete restrict,
  amount bigint not null check (amount >= 0),
  unique (household_id, period, category_id, member_id)
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  date date not null,
  category_id uuid references public.categories (id) on delete set null,
  amount bigint not null check (amount >= 0),
  member_id uuid not null references public.members (id) on delete restrict,
  pay_method text not null default 'card' check (pay_method in ('card', 'cash', 'transfer')),
  pay_member_id uuid references public.members (id) on delete set null,
  memo text not null default '',
  source text not null default 'manual',
  raw text,
  excluded boolean not null default false,
  created_at timestamptz not null default now()
);
create index transactions_household_date_idx on public.transactions (household_id, date);

-- 행 단위 보안: 로그인한 계정이 구성원으로 들어 있는 가계부의 행만 읽고 쓴다.
create function private.is_household_member(hid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.household_id = hid and m.user_id = (select auth.uid())
  );
$$;
revoke all on function private.is_household_member(uuid) from public;
grant usage on schema private to authenticated;
grant execute on function private.is_household_member(uuid) to authenticated;

alter table public.households enable row level security;
alter table public.members enable row level security;
alter table public.categories enable row level security;
alter table public.budgets enable row level security;
alter table public.transactions enable row level security;

create policy households_select on public.households for select to authenticated
  using (private.is_household_member(id));
create policy households_update on public.households for update to authenticated
  using (private.is_household_member(id)) with check (private.is_household_member(id));

create policy members_all on public.members for all to authenticated
  using (private.is_household_member(household_id)) with check (private.is_household_member(household_id));
create policy categories_all on public.categories for all to authenticated
  using (private.is_household_member(household_id)) with check (private.is_household_member(household_id));
create policy budgets_all on public.budgets for all to authenticated
  using (private.is_household_member(household_id)) with check (private.is_household_member(household_id));
create policy transactions_all on public.transactions for all to authenticated
  using (private.is_household_member(household_id)) with check (private.is_household_member(household_id));

-- 구성원 행의 계정 연결(user_id)은 앱에서 바꾸지 못하게 한다. 초대는 6단계에서 따로 만든다.
create function private.members_guard_user_id()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.user_id is not null and current_setting('app.creating_household', true) is distinct from '1' then
      raise exception 'user_id cannot be set directly';
    end if;
  elsif new.user_id is distinct from old.user_id then
    raise exception 'user_id cannot be changed';
  end if;
  return new;
end;
$$;
create trigger members_guard_user_id before insert or update on public.members
  for each row execute function private.members_guard_user_id();

-- 첫 로그인 때 가계부와 본인 구성원을 한 번에 만든다.
create function public.create_household(p_app_name text, p_start_day int, p_member_name text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_household public.households;
  v_member_id uuid;
begin
  if v_uid is null then
    raise exception 'not signed in';
  end if;
  if exists (select 1 from public.members where user_id = v_uid) then
    raise exception 'household already exists';
  end if;
  insert into public.households (app_name, start_day) values (p_app_name, p_start_day) returning * into v_household;
  perform set_config('app.creating_household', '1', true);
  insert into public.members (household_id, name, user_id) values (v_household.id, p_member_name, v_uid)
    returning id into v_member_id;
  perform set_config('app.creating_household', '', true);
  return json_build_object('household', row_to_json(v_household), 'member_id', v_member_id);
end;
$$;
revoke all on function public.create_household(text, int, text) from public, anon;
grant execute on function public.create_household(text, int, text) to authenticated;
