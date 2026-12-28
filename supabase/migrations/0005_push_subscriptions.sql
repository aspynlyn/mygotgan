-- 결제 알림을 마이곳간 웹앱 푸시로 보내기 위한 구독 정보(기기마다 한 줄)
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
create policy push_subscriptions_all on public.push_subscriptions for all to authenticated
  using (private.is_household_member(household_id))
  with check (private.is_household_member(household_id));
