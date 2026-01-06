-- Create a simple profiles table to store user metadata.
-- Run this in your Supabase SQL editor or via psql connected to your DB.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  avatar_url text,
  created_at timestamptz default now()
);

-- Add an index on email for quick lookups
create index if not exists idx_profiles_email on public.profiles (lower(email));
