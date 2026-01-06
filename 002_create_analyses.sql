-- Create a table to store generated analyses for resumes
-- Run this in your Supabase SQL editor or via psql connected to your DB.

create table if not exists public.analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  filename text,
  raw_text text,
  report jsonb,
  created_at timestamptz default now()
);

create index if not exists idx_analyses_user_id on public.analyses (user_id);
