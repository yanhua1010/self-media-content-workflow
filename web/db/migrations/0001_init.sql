-- Wren 数据表。部署时由 Makers 按 edgeone.json integrations.postgres.migrations 自动执行，必须幂等。
-- 所有读写都在 Cloud Functions 里用私钥（MY_PG_SECRET_KEY）完成，不向浏览器开放：
-- 开启 RLS 且不授予 anon / authenticated 任何权限，公钥拿不到数据。

create table if not exists public.accounts (
  id text primary key,
  platform text not null,
  handle text not null,
  display_name text,
  followers integer,
  connector text not null default 'manual',
  is_sample boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.snapshots (
  id text primary key,
  account_id text not null,
  platform text not null,
  date date not null,
  followers integer,
  is_sample boolean not null default false
);
create index if not exists snapshots_date_idx on public.snapshots (date);

create table if not exists public.contents (
  id text primary key,
  job_id text,
  platform text not null,
  title text,
  body text,
  angle text,
  material text,
  idea_id text,
  status text not null default 'draft',
  url text,
  published_at timestamptz,
  views integer,
  likes integer,
  comments integer,
  shares integer,
  saves integer,
  source text not null default 'studio',
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists contents_published_idx on public.contents (published_at);

create table if not exists public.ideas (
  id text primary key,
  title text not null,
  url text,
  source text,
  summary text,
  note text,
  status text not null default 'new',
  trend_id text,
  is_sample boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.trends (
  id text primary key,
  source text not null,
  title text not null,
  url text,
  summary text,
  score numeric,
  score_label text,
  author text,
  published_at timestamptz,
  fetched_at timestamptz not null default now()
);

create table if not exists public.settings (
  key text primary key,
  value jsonb,
  updated_at timestamptz not null default now()
);

alter table public.accounts enable row level security;
alter table public.snapshots enable row level security;
alter table public.contents enable row level security;
alter table public.ideas enable row level security;
alter table public.trends enable row level security;
alter table public.settings enable row level security;
