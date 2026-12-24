-- 구조 바꾸기: 계좌, 거래 종류, 카테고리 묶음, 정산.
-- 실행 시점 데이터는 가입 때 넣은 임시 카테고리·예산과 시험 기록 1건뿐이라 카테고리를 새 기본값으로 다시 만든다.

-- 1. 내 계좌
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  name text not null,
  role text not null check (role in ('salary', 'living', 'couple', 'emergency', 'saving', 'invest', 'other')),
  bank text not null default '',
  match_text text not null default '',
  balance bigint,
  balance_at timestamptz,
  sort int not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create index accounts_household_idx on public.accounts (household_id);
alter table public.accounts enable row level security;
create policy accounts_all on public.accounts for all to authenticated
  using (private.is_household_member(household_id)) with check (private.is_household_member(household_id));

-- 2. 거래 종류와 계좌
alter table public.transactions
  add column kind text not null default 'expense' check (kind in ('expense', 'income', 'transfer')),
  add column account_id uuid references public.accounts (id) on delete set null,
  add column to_account_id uuid references public.accounts (id) on delete set null,
  add column merchant text not null default '',
  add column canceled_at timestamptz,
  add column offset_of uuid references public.transactions (id) on delete set null,
  add column review boolean not null default false;
create index transactions_review_idx on public.transactions (household_id) where review;

-- 3. 카테고리 묶음: income / living / fixed / couple / irregular. 저축·투자는 계좌 이동으로 계산한다.
update public.transactions set category_id = null;          -- 시험 기록 1건의 임시 카테고리 연결을 끊는다
delete from public.rules;                                    -- 규칙 0건(확인함)
delete from public.budgets;                                  -- 가입 때 넣은 임시 예산
delete from public.categories;                               -- 가입 때 넣은 임시 카테고리
alter table public.categories drop constraint categories_group_key_check;
alter table public.categories add constraint categories_group_key_check
  check (group_key in ('income', 'living', 'fixed', 'couple', 'irregular'));

create function private.seed_categories(hid uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.categories (household_id, group_key, name, sort)
  select hid, g, n, s from (values
    ('living', '식비', 0), ('living', '카페·간식', 1), ('living', '쇼핑', 2), ('living', '교통', 3),
    ('living', '생활', 4), ('living', '여가', 5), ('living', '기타', 6),
    ('fixed', '주거', 0), ('fixed', '통신', 1), ('fixed', '보험', 2), ('fixed', '구독', 3), ('fixed', '기타', 4),
    ('couple', '커플통장', 0),
    ('irregular', '경조사', 0), ('irregular', '여행', 1), ('irregular', '세금', 2), ('irregular', '큰 지출', 3),
    ('income', '월급', 0), ('income', '부수입', 1), ('income', '기타', 2)
  ) as t(g, n, s);
$$;
select private.seed_categories(id) from public.households;

-- 4. 예산: 카테고리 예산 또는 계좌 예산(생활비 직접 정하기, 저축 계획)
alter table public.budgets alter column category_id drop not null;
alter table public.budgets add column account_id uuid references public.accounts (id) on delete cascade;
alter table public.budgets add constraint budgets_target_check check ((category_id is null) <> (account_id is null));
alter table public.budgets drop constraint budgets_household_id_period_category_id_member_id_key;
create unique index budgets_category_key on public.budgets (household_id, period, category_id, member_id) where category_id is not null;
create unique index budgets_account_key on public.budgets (household_id, period, account_id, member_id) where account_id is not null;

-- 5. 자동 분류 규칙: 카테고리로 / 내 계좌로 이동 / 무시
alter table public.rules alter column category_id drop not null;
alter table public.rules
  add column action text not null default 'category' check (action in ('category', 'transfer', 'ignore')),
  add column to_account_id uuid references public.accounts (id) on delete cascade;
alter table public.rules add constraint rules_target_check check (
  (action = 'category' and category_id is not null) or
  (action = 'transfer' and to_account_id is not null) or
  (action = 'ignore')
);

-- 6. 수집함 상태: 취소, 확인 필요, 합쳐짐(이동 반대편)
alter table public.inbox drop constraint inbox_status_check;
alter table public.inbox add constraint inbox_status_check
  check (status in ('recorded', 'deposit', 'ignored', 'unparsed', 'duplicate', 'canceled', 'review', 'merged'));

-- 7. 정산 확정: 달마다 사람별 한 줄
create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  period text not null check (period ~ '^\d{4}-\d{2}$'),
  member_id uuid not null references public.members (id) on delete cascade,
  confirmed_at timestamptz not null default now(),
  unique (household_id, period, member_id)
);
alter table public.settlements enable row level security;
create policy settlements_all on public.settlements for all to authenticated
  using (private.is_household_member(household_id)) with check (private.is_household_member(household_id));
