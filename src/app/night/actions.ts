'use server';
import { awardLocal } from '@/lib/night/award';
import { revalidatePath } from 'next/cache';
import { serverSupabase } from '@/lib/supabase/server';
import { loadCommunity, practiceState, readPractice, savePractice } from '@/lib/night/server';
import { practiceForDay } from '@/lib/night/practice';
import { editorialCase } from "@/lib/night/collection";
import { deductionScore, newYorkDay, normalizeAnswer, validStory } from '@/lib/night/rules';
import { generateStoryDraft } from '@/lib/night/story-generator';
import { fallbackStoryCase, generateStoryCase } from '@/lib/night/story-case-generator';
import { createStoryCaseToken, readStoryCaseProgress, readStoryCaseToken, reserveLocalCaseGeneration, saveStoryCaseProgress, storyCaseState } from '@/lib/night/story-case-session';
import { generateFreshEpisode } from '@/lib/night/generator.mjs';
import type { GameResult, GuessAttempt, NightState, StoryCaseResult } from '@/lib/night/types';

export async function playNight(action: 'state' | 'reveal' | 'guess' | 'giveup' | 'restart', guess: string, mode: 'live' | 'practice', day: string): Promise<GameResult> {
  if (!['state', 'reveal', 'guess', 'giveup', 'restart'].includes(action) || !['live', 'practice'].includes(mode)) return { error: 'That move is unavailable.' };
  if (day !== newYorkDay()) return { error: 'A new night has started. Refresh to play today’s case.' };
  if (typeof guess !== 'string' || guess.length > 120 || (action === 'guess' && !guess.trim())) return { error: 'Enter a place name (up to 120 characters).' };
  try {
    if (mode === 'live') {
      if (action === 'restart') return { error: 'Ranked nights cannot be restarted.' };
      const supabase = await serverSupabase();
      const { data, error } = await supabase.rpc('night_play', { action_name: action, guess_text: guess });
      if (error) return { error: 'Couldn’t save that move. Please try again.' };
      if (data?.error) return { error: data.error };
      return { state: data, message: action === 'guess' && !data.finished ? 'Not quite. Follow the evidence. −100 points.' : undefined };
    }
    const savedProgress = await readPractice();
    const progress = action === 'restart' ? { guesses: [] as GuessAttempt[], day: newYorkDay(), revealed: 1, wrong: 0, finished: false, solved: false, storyGenerations: savedProgress.storyGenerations, storyGenerationVersion: savedProgress.storyGenerationVersion, recentAnswers: savedProgress.recentAnswers, episode: savedProgress.episode } : savedProgress;
    const wasFinished = progress.finished;
    if (!progress.finished) {
      if (action === 'reveal') progress.revealed = Math.min(4, progress.revealed + 1);
      if (action === 'giveup') progress.finished = true;
      if (action === 'guess') {
        const aliases = progress.episode?.aliases || practiceForDay(day).aliases;
        progress.solved = aliases.some(alias => normalizeAnswer(alias) === normalizeAnswer(guess));
        progress.guesses.push({ place: guess.trim(), clueCount: progress.revealed, correct: progress.solved });
        if (progress.solved) progress.finished = true;
        else { progress.wrong += 1; progress.revealed = Math.min(4, progress.revealed + 1); if (progress.wrong >= 3) progress.finished = true; }
      }
    }
    await savePractice(progress);
    const state = practiceState(progress);
    if (!wasFinished && progress.finished && !progress.episode) state.award = await awardLocal('daily:' + day,state.score);
    return { state, message: action === 'guess' && !progress.finished ? 'Not quite. Follow the evidence. −100 points.' : undefined };
  } catch { return { error: 'Connection interrupted. Your last saved move is safe; please retry.' }; }
}
export async function generateNewPracticeCase(): Promise<GameResult> {
  try {
    const current = await readPractice();
    const currentAnswer = current.episode?.answer || practiceForDay(newYorkDay()).answer;
    const recentAnswers = Array.from(new Set([...(current.recentAnswers || []), currentAnswer])).slice(-8);
    const generated = await generateFreshEpisode(newYorkDay(), globalThis.crypto.randomUUID(), recentAnswers);
    const episode = { title: generated.title, brief: generated.brief, answer: generated.answer, aliases: generated.aliases, explanation: generated.explanation, source: generated.source, clues: generated.clues };
    const progress = { guesses: [] as GuessAttempt[], day: newYorkDay(), revealed: 1, wrong: 0, finished: false, solved: false, storyGenerations: 0, storyGenerationVersion: current.storyGenerationVersion, recentAnswers: [...recentAnswers, generated.answer].slice(-8), episode };
    await savePractice(progress);
    const state = practiceState(progress);
    return { state, message: 'New NYC case generated. Start with the first clue.' };
  } catch { return { error: 'Gemini could not create a new NYC case. Please try again.' }; }
}
type StorySource = {id:string; token:string};

async function completedSource(source:StorySource,day:string):Promise<NightState|null> {
  const {state} = await playStoryCase(source.id,'state','',source.token);
  return state?.finished ? {...state,day,mode:'practice',number:0} : null;
}

export async function submitNightStory(day: string, title: string, body: string, alias: string, mode: 'live' | 'practice', source?:StorySource) {
  const input = validStory(title, body, alias);
  if (!input) return { error: 'Use a 3–80 character title, an 80–1,200 character story, and a 3–20 character handle (letters, numbers, underscores).' };
  if (!['live', 'practice'].includes(mode)) return { error: 'That story cannot be posted.' };
  if (day !== newYorkDay()) return { error: 'This night has closed. Refresh for the new case.' };
  try {
    if (mode === 'practice') {
      const generatedRun = source ? await completedSource(source,day) : await readPractice();
      if (!generatedRun?.finished) return { error: 'Finish the case before posting its story.' };
    }
    const supabase = await serverSupabase();
    const rpc = mode === 'practice' ? 'night_submit_generated_story' : 'night_submit_story';
    const { data, error } = await supabase.rpc(rpc, { story_title: input.title, story_body: input.body, player_alias: input.alias });
    if (error) return { error: 'Your story couldn’t be published. Please retry.' };
    if (data?.error) return { error: data.error };
    revalidatePath('/');
    return { success: true };
  } catch { return { error: 'Your story couldn’t be published. Your draft is still here.' }; }
}
export async function setStoryLike(id:string, liked:boolean) {
  if (!validUuid(id) || typeof liked !== 'boolean') return {error:'This story is unavailable.'};
  try {
    const supabase = await serverSupabase();
    const {data,error} = await supabase.rpc('night_set_like', {target_story:id,liked});
    if (data?.error) return {error:String(data.error)};
    if (error || !data?.success) return {error:'Couldn’t save this like. Please try again.'};
    revalidatePath('/');
    return {success:true};
  } catch { return {error:'Connection interrupted. Please retry.'}; }
}
export async function refreshCommunity(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { stories: [], leaders: [], available: false };
  return loadCommunity(day);
}

export async function generateNightReconstruction(day: string, mode: 'live' | 'practice', writerName: string, source?:StorySource) {
  if (day !== newYorkDay() || !['live', 'practice'].includes(mode)) return { error: 'This night has closed. Refresh for today’s case.' };
  try {
    let night: NightState;
    if (source) {
      const completed = await completedSource(source,day);
      if (!completed) return {error:'Finish the story case first.'};
      night = completed;
    } else if (mode === 'practice') { night = practiceState(await readPractice()); }
    else {
      const supabase = await serverSupabase();
      const { data, error } = await supabase.rpc('night_play', { action_name: 'state', guess_text: '' });
      if (error || !data || data.error) return { error: 'Couldn’t retrieve your guess trail. Please retry.' };
      night = data;
    }
    if (!night.finished || !night.answer) return { error: 'Finish the mystery to unlock your AI reconstruction.' };
    if (!process.env.GEMINI_API_KEY?.trim()) return { error: 'AI story generation is not configured on this deployment yet. Your draft is safe.' };
    const draft = await generateStoryDraft(night, writerName);
    return { draft };
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    return { error: /^(Gemini |The configured Gemini |The AI |The story writer )/.test(message) ? message : 'Story generation was interrupted. Your current draft is unchanged; please retry.' };
  }
}

const validUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

export async function prepareStoryCase(storyId: string, day = newYorkDay()) {
  if (!validUuid(storyId) || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day > newYorkDay()) return { error: 'This story is unavailable.' };
  try {
    const supabase = await serverSupabase();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return { error: 'Sign in to turn community stories into playable cases.' };
    const href = '/night/story/' + storyId;
    const { data: record, error: lookupError } = await supabase.rpc('night_story_case_source', {source_story_id:storyId});
    if (record?.ready) return { href };
    if (record?.error) return { error: record.error };
    const source = record || (await supabase.rpc('night_community', { requested_day: day })).data?.stories?.find((story: { id?: string }) => story.id === storyId);
    if (!source) return { error: 'This story is unavailable.' };

    const budget = lookupError ? await reserveLocalCaseGeneration(newYorkDay()) : (await supabase.rpc('night_reserve_case_generation')).data;
    if (!budget) return { error: 'Unable to start a case. Try again shortly.' };
    if ('error' in budget) return { error: budget.error };
    let generated;
    try { generated = await generateStoryCase({ id: storyId, alias: source.alias, title: source.title, body: source.body }); }
    catch { generated = fallbackStoryCase({ id: storyId, alias: source.alias, title: source.title, body: source.body }); }
    if (!lookupError) {
      const saved = await supabase.rpc('night_save_story_case', {source_story_id:storyId, case_payload:generated});
      if (saved.data?.success) return { href, remaining: budget.remaining };
    }
    const token = createStoryCaseToken({ id: storyId, alias: source.alias, title: source.title, body: source.body }, generated);
    await saveStoryCaseProgress(storyId, token, { guesses: [], revealed: 1, wrong: 0, finished: false, solved: false, score: 0 });
    return { href: `/night/story/${storyId}?case=${encodeURIComponent(token)}`, remaining: budget.remaining };
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    return { error: /^(The AI |The case writer |This story )/.test(message) ? message : 'Case generation was interrupted. Please try again.' };
  }
}

export async function playStoryCase(storyId: string, action: 'state' | 'reveal' | 'guess' | 'giveup', guess = '', caseToken = ''): Promise<StoryCaseResult> {
  if (!validUuid(storyId) || !['state', 'reveal', 'guess', 'giveup'].includes(action)) return { error: 'That community case is unavailable.' };
  if (typeof guess !== 'string' || guess.length > 120 || (action === 'guess' && !guess.trim())) return { error: 'Enter a place name (up to 120 characters).' };
  try {
    const editorial = storyId.startsWith('ec110000-') && editorialCase(storyId);
    if (editorial) caseToken = '';
    if (caseToken || editorial) {
      const supabase = await serverSupabase();
      const { data: { user } } = await supabase.auth.getUser();
      if (!editorial && !user) return { error: 'Sign in to play community cases.' };
      const file = editorial || readStoryCaseToken(caseToken, storyId);
      if (!file) return { error: 'That case link is invalid or incomplete.' };
      const progress = await readStoryCaseProgress(storyId, caseToken);
      const wasFinished = progress.finished;
      if (!progress.finished) {
        if (action === 'reveal') progress.revealed = Math.min(4, progress.revealed + 1);
        if (action === 'giveup') progress.finished = true;
        if (action === 'guess') {
          const matched = file.aliases.some(alias => normalizeAnswer(alias) === normalizeAnswer(guess));
          progress.guesses.push({ place: guess.trim(), clueCount: progress.revealed, correct: matched });
          if (matched) { progress.solved = true; progress.finished = true; }
          else { progress.wrong += 1; progress.revealed = Math.min(4, progress.revealed + 1); if (progress.wrong >= 3) progress.finished = true; }
        }
        progress.score = deductionScore(progress.revealed, progress.wrong, progress.solved, progress.guesses);
        await saveStoryCaseProgress(storyId, caseToken, progress);
      }
      const state = storyCaseState(file, progress);
      if (!wasFinished && progress.finished) state.award = await awardLocal('story:' + storyId, state.score);
      return { state, message: action === 'guess' && !progress.finished ? 'Not this stop. The story has another turn. −100 points.' : undefined };
    }
    const supabase = await serverSupabase();
    const { data, error } = await supabase.rpc('night_story_case_play', { source_story_id: storyId, action_name: action, guess_text: guess });
    if (error) return { error: 'Couldn’t save that move. Please try again.' };
    if (data?.error) return { error: data.error as string };
    return { state: data, message: action === 'guess' && !data.finished ? 'Not this stop. The story has another turn. −100 points.' : undefined };
  } catch { return { error: 'Connection interrupted. Your last saved move is safe; please retry.' }; }
}
