-- Works with either the standalone community feed or ranked game schema.
begin;
create index if not exists night_archive_order on public.night_stories(day desc,created_at desc);
create or replace function public.night_archive(before_day date) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) from (
    select s.id,p.alias,s.title,s.body,s.day,coalesce(s.user_id=auth.uid(),false) as mine,
      (select count(*) from public.night_votes v where v.story_id=s.id) as votes,
      exists(select 1 from public.night_votes v where v.story_id=s.id and v.user_id=auth.uid()) as voted
    from public.night_stories s join public.night_players p on p.user_id=s.user_id
    where s.day < least(before_day,(now() at time zone 'America/New_York')::date)
    order by s.day desc,s.created_at desc,s.id
  ) x
$$;
revoke all on function public.night_archive(date) from public;
grant execute on function public.night_archive(date) to anon,authenticated;
-- Preserve existing votes as likes. The story determines the day.
alter table public.night_votes drop constraint if exists night_votes_pkey;
alter table public.night_votes add constraint night_votes_pkey primary key(user_id,story_id);

create or replace function public.night_set_like(target_story uuid, liked boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  viewer uuid := auth.uid();
  today date := (now() at time zone 'America/New_York')::date;
  post public.night_stories;
begin
  if viewer is null then return jsonb_build_object('error','Sign in to like a story.'); end if;
  select * into post from public.night_stories where id=target_story for key share;
  if not found or post.day>today or liked is null then
    return jsonb_build_object('error','Story unavailable.');
  end if;
  if post.user_id=viewer then return jsonb_build_object('error','You cannot like your own story.'); end if;
  -- Reuse the installed feed's spoiler rules for daily and generated stories.
  if post.day=today and not exists (
    select 1 from jsonb_array_elements(public.night_community(today)->'stories') item
    where item->>'id'=target_story::text
  ) then return jsonb_build_object('error','Unlock this story before liking it.'); end if;
  if liked then
    insert into public.night_votes(user_id,day,story_id) values(viewer,post.day,target_story)
      on conflict(user_id,story_id) do nothing;
  else
    delete from public.night_votes where user_id=viewer and story_id=target_story;
  end if;
  return jsonb_build_object('success',true,'liked',liked);
end $$;

-- Older clients can still like a story without displacing any other like.
create or replace function public.night_vote(story_id uuid) returns jsonb
language sql security invoker set search_path='' as $$
  select public.night_set_like($1,true)
$$;
revoke all on function public.night_set_like(uuid,boolean),public.night_vote(uuid) from public,anon;
grant execute on function public.night_set_like(uuid,boolean),public.night_vote(uuid) to authenticated;
commit;
