-- Reviews, Week 2 core-loop item (find -> message -> connect -> review).
-- See docs/specs/2026-07-12-reviews.md.

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  reviewer_id uuid not null references public.profiles(id) on delete cascade,
  reviewee_id uuid not null references public.profiles(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text not null check (length(trim(comment)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reviews_no_self_review check (reviewer_id <> reviewee_id),
  constraint reviews_unique_pair unique (reviewer_id, reviewee_id)
);

-- Read pattern is always "reviews for one reviewee, newest first"
-- (get_reviews_for_contractor, added in Task 3) -- index for that.
create index reviews_reviewee_created_at_idx on public.reviews (reviewee_id, created_at desc);

alter table public.reviews enable row level security;

-- This project's Supabase instance auto-exposes new public-schema tables to
-- anon/authenticated regardless of a migration's own GRANT statements
-- (documented precedent: 20260709100000_conversations_table.sql). Revoke
-- everything first, then grant back exactly what's needed.
revoke all on public.reviews from anon, authenticated;

-- No SELECT/INSERT/UPDATE grant to anon/authenticated at all. Every
-- legitimate read or write goes through submit_review() (Task 2),
-- get_reviews_for_contractor() (Task 3), or get_my_review_status() (Task 4)
-- -- all SECURITY DEFINER, so they don't need or use this grant themselves.
-- DELETE is the one exception: it has no business logic beyond
-- ownership/role, so a plain RLS policy is simpler and sufficient than
-- adding a fourth RPC just for that.
grant delete on public.reviews to authenticated;

create policy "Author or admin can delete a review"
on public.reviews for delete
using (auth.uid() = reviewer_id or public.has_role(auth.uid(), 'admin'));
