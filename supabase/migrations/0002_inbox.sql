-- 2단계: 단축어 알림 수집. 수집 키와 들어온 알림 원문.

-- 단축어 수집 키. 키 원문은 저장하지 않고 sha256 해시만 둔다.
create table public.collect_tokens (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
alter table public.collect_tokens enable row level security;
create policy collect_tokens_select on public.collect_tokens for select to authenticated
  using (private.is_household_member(household_id));

-- 들어온 알림 원문. 새 줄은 Edge Function(collect)만 넣는다.
create table public.inbox (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete restrict,
  received_at timestamptz not null default now(),
  text text not null,
  status text not null check (status in ('recorded', 'deposit', 'ignored', 'unparsed', 'duplicate')),
  transaction_id uuid references public.transactions (id) on delete set null
);
create index inbox_household_received_idx on public.inbox (household_id, received_at desc);
alter table public.inbox enable row level security;
create policy inbox_select on public.inbox for select to authenticated
  using (private.is_household_member(household_id));
create policy inbox_update on public.inbox for update to authenticated
  using (private.is_household_member(household_id)) with check (private.is_household_member(household_id));

-- 수집 키 만들기: 본인의 이전 키를 지우고 새 키를 한 번만 돌려준다.
create function public.create_collect_token()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member public.members;
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  select * into v_member from public.members where user_id = (select auth.uid());
  if v_member.id is null then
    raise exception 'no household';
  end if;
  delete from public.collect_tokens where member_id = v_member.id;
  insert into public.collect_tokens (household_id, member_id, token_hash)
    values (v_member.household_id, v_member.id, encode(extensions.digest(v_token, 'sha256'), 'hex'));
  return v_token;
end;
$$;
revoke all on function public.create_collect_token() from public, anon;
grant execute on function public.create_collect_token() to authenticated;
