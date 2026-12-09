-- UNIQUE TAG (MAX BOT) — skema Postgres untuk klaim hashtag global +
-- gacha kartu. Jalankan di Supabase SQL Editor, proyek yang sama dengan
-- MAX BOT. Tidak ada token/secret di file ini.
create table if not exists public.tag_profiles (
  telegram_id bigint primary key,
  username text,
  display_name text not null,
  tickets integer not null default 0 check (tickets >= 0),
  fragments integer not null default 0 check (fragments >= 0),
  last_daily date,
  created_at timestamptz not null default now()
);
create table if not exists public.tag_identities (
  tag text primary key,
  owner_id bigint not null unique references public.tag_profiles(telegram_id) on delete cascade,
  claimed_at timestamptz not null default now()
);
create table if not exists public.tag_user_cards (
  user_id bigint not null references public.tag_profiles(telegram_id) on delete cascade,
  tag text not null,
  quantity integer not null default 1 check (quantity >= 1),
  first_obtained_at timestamptz not null default now(),
  primary key (user_id, tag)
);
create table if not exists public.tag_gacha_history (
  id bigserial primary key,
  user_id bigint not null references public.tag_profiles(telegram_id) on delete cascade,
  tag text not null,
  rarity text not null,
  duplicate integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_tag_gacha_user on public.tag_gacha_history(user_id);
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
