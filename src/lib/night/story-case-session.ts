import 'server-only';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import type { GeneratedStoryCase, StoryCaseSource } from './story-case-generator';
import { validateStoryCase } from './story-case-generator';
import type { GuessAttempt, StoryCaseState } from './types';

type CaseFile = GeneratedStoryCase & { storyId: string; storyTitle: string; author: string };
type CaseProgress = { guesses: GuessAttempt[]; revealed: number; wrong: number; finished: boolean; solved: boolean; score: number };
type GenerationBudget = { day: string; used: number };

const progressPrefix = 'wth-story-case-v1-';
const budgetCookie = 'wth-story-builds-v1';
const baseSecret = process.env.GAME_SESSION_SECRET || process.env.GEMINI_API_KEY || 'local-development-only';
const secret = createHash('sha256').update(`wth-story-case:${baseSecret}`).digest();

function encode(value: unknown) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secret, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${encrypted.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}`;
}

function decode(value: string) {
  const [ivValue, encryptedValue, tagValue] = value.split('.');
  if (!ivValue || !encryptedValue || !tagValue) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', secret, Buffer.from(ivValue, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagValue, 'base64url'));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(encryptedValue, 'base64url')), decipher.final()]);
    return JSON.parse(decrypted.toString('utf8')) as unknown;
  }
  catch { return null; }
}

function cookieOptions(maxAge: number) {
  return { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/', maxAge };
}

function progressCookie(storyId: string, token: string) {
  const caseVersion = createHash('sha256').update(token).digest('hex').slice(0, 12);
  return `${progressPrefix}${storyId}-${caseVersion}`;
}

export function createStoryCaseToken(source: StoryCaseSource, generated: GeneratedStoryCase) {
  return encode({ ...generated, storyId: source.id, storyTitle: source.title, author: source.alias });
}

export function readStoryCaseToken(token: string, storyId: string): CaseFile | null {
  if (!token || token.length > 12000) return null;
  const value = decode(token);
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (raw.storyId !== storyId || typeof raw.storyTitle !== 'string' || typeof raw.author !== 'string') return null;
  try {
    const generated = validateStoryCase(raw);
    return { ...generated, storyId, storyTitle: raw.storyTitle.slice(0, 80), author: raw.author.slice(0, 20) };
  } catch { return null; }
}

function emptyProgress(): CaseProgress {
  return { guesses: [], revealed: 1, wrong: 0, finished: false, solved: false, score: 0 };
}

export async function readStoryCaseProgress(storyId: string, token: string): Promise<CaseProgress> {
  const raw = (await cookies()).get(progressCookie(storyId, token))?.value || '';
  const value = decode(raw);
  if (!value || typeof value !== 'object') return emptyProgress();
  const progress = value as Partial<CaseProgress>;
  if (!Array.isArray(progress.guesses) || !Number.isInteger(progress.revealed) || !Number.isInteger(progress.wrong) || typeof progress.finished !== 'boolean' || typeof progress.solved !== 'boolean' || !Number.isInteger(progress.score)) return emptyProgress();
  return {
    guesses: progress.guesses.filter((guess): guess is GuessAttempt => Boolean(guess) && typeof guess.place === 'string' && Number.isInteger(guess.clueCount) && typeof guess.correct === 'boolean').slice(-3),
    revealed: Math.max(1, Math.min(4, Number(progress.revealed))), wrong: Math.max(0, Math.min(3, Number(progress.wrong))),
    finished: progress.finished, solved: progress.solved, score: Math.max(0, Math.min(1000, Number(progress.score))),
  };
}

export async function saveStoryCaseProgress(storyId: string, token: string, progress: CaseProgress) {
  (await cookies()).set(progressCookie(storyId, token), encode(progress), cookieOptions(60 * 60 * 24 * 7));
}

export function storyCaseState(file: CaseFile, progress: CaseProgress): StoryCaseState {
  const state: StoryCaseState = {
    storyId: file.storyId, storyTitle: file.storyTitle, author: file.author, title: file.title, brief: file.brief,
    clues: file.clues.slice(0, progress.finished ? 4 : progress.revealed), guesses: progress.guesses,
    revealed: progress.revealed, wrong: progress.wrong, finished: progress.finished, solved: progress.solved, score: progress.score,
  };
  if (progress.finished) return { ...state, answer: file.answer, explanation: file.explanation };
  return state;
}

export async function reserveLocalCaseGeneration(day: string) {
  const store = await cookies();
  const decoded = decode(store.get(budgetCookie)?.value || '');
  const current = decoded && typeof decoded === 'object' ? decoded as Partial<GenerationBudget> : {};
  const used = current.day === day && Number.isInteger(current.used) ? Number(current.used) : 0;
  if (used >= 3) return { error: 'You’ve generated three community cases today. Play one that is already open.' };
  store.set(budgetCookie, encode({ day, used: used + 1 }), cookieOptions(60 * 60 * 36));
  return { remaining: 2 - used };
}

