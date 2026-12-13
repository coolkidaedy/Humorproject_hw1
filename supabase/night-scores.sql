-- Apply after the feed and any ranked tables. Re-run if adding ranked play later.
begin;
create table if not exists public.night_scores (
  user_id uuid not null references auth.users(id) on delete cascade,
  case_key text not null,
  points integer not null check (points between 0 and 1000),
  primary key (user_id,case_key)
);
alter table public.night_scores enable row level security;
revoke all on public.night_scores from public,anon,authenticated;
grant insert,select on public.night_scores to service_role;

create or replace function public.night_record_finish() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.finished then
    insert into public.night_scores(user_id,case_key,points)
    values(new.user_id,tg_argv[0] || (to_jsonb(new)->>tg_argv[1]),new.score)
    on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function public.night_record_finish() from public,anon,authenticated;

do $$
begin
  if to_regclass('public.night_runs') is not null then
    drop trigger if exists night_daily_finish on public.night_runs;
    create trigger night_daily_finish after insert or update of finished on public.night_runs
      for each row execute function public.night_record_finish('daily:','day');
    insert into public.night_scores select user_id,'daily:'||day::text,score from public.night_runs where finished on conflict do nothing;
  end if;
  if to_regclass('public.night_story_case_runs') is not null then
    drop trigger if exists night_story_finish on public.night_story_case_runs;
    create trigger night_story_finish after insert or update of finished on public.night_story_case_runs
      for each row execute function public.night_record_finish('story:','story_id');
    insert into public.night_scores select user_id,'story:'||story_id::text,score from public.night_story_case_runs where finished on conflict do nothing;
  end if;
end $$;

create or replace function public.night_standings() returns jsonb
language sql stable security definer set search_path='' as $$
  with totals as (
    select user_id,sum(points) points,count(*) nights from public.night_scores group by user_id
  ), votes as (
    select s.user_id,count(*) votes from public.night_votes v join public.night_stories s on s.id=v.story_id group by s.user_id
  ), standings as (
    select coalesce(p.alias,'Player-'||left(md5(u.user_id::text),8)) as alias,
      coalesce(t.points,0)+50*coalesce(v.votes,0) as points,coalesce(t.nights,0) as nights,
      coalesce(v.votes,0) as votes,coalesce(u.user_id=auth.uid(),false) as mine
    from (select user_id from totals union select user_id from votes) u
    left join public.night_players p using(user_id)
    left join totals t using(user_id) left join votes v using(user_id)
  ), ranked as (
    select *,row_number() over(order by points desc,nights desc,alias) as rank from standings
  )
  select coalesce(jsonb_agg(to_jsonb(r) order by rank),'[]'::jsonb) from ranked r where rank<=50 or mine
$$;
revoke all on function public.night_standings() from public;
grant execute on function public.night_standings() to anon,authenticated;
commit;
