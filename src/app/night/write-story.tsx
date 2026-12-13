'use client';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { validStory } from '@/lib/night/rules';
import type { NightState } from '@/lib/night/types';
import { generateNightReconstruction, submitNightStory } from './actions';

export function WriteStory({night,playerId,playerName='',source,onPosted}:{
  night:NightState; playerId:string|null; playerName?:string;
  source?:{id:string;token:string}; onPosted?:()=>Promise<void>;
}) {
  const loggedIn = Boolean(playerId);
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const storyRef = useRef<HTMLDivElement>(null);
  const [pending,startTransition] = useTransition();
  const draftId = source?.id || (night.custom ? night.title : night.day);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [alias, setAlias] = useState('');
  const [writerName, setWriterName] = useState(playerName);
  const [draftReady, setDraftReady] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generated, setGenerated] = useState(false);
  const [storyMessage, setStoryMessage] = useState('');
  const storageKey = `wth-draft-v2-${playerId || 'guest'}-${night.mode}-${draftId}`;
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const guestKey = `wth-draft-v2-guest-${night.mode}-${draftId}`;
        const value = JSON.parse(localStorage.getItem(storageKey) || (loggedIn ? localStorage.getItem(guestKey) : '') || 'null');
        if (value) { setTitle(value.title || ''); setBody(value.body || ''); setAlias(value.alias || ''); setWriterName(value.writerName || playerName); setGenerated(Boolean(value.generated)); }
      } catch { /* Storage may be blocked. */ }
      setDraftReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [storageKey, loggedIn, night.mode, draftId, playerName]);
  useEffect(() => {
    if (!draftReady) return;
    try { localStorage.setItem(storageKey, JSON.stringify({ title, body, alias, writerName, generated })); } catch { /* Explicit save reports unavailable storage. */ }
  }, [title, body, alias, writerName, generated, draftReady, storageKey]);
  const generateDraft = useCallback(async () => {
    setGenerating(true); setStoryMessage('');
    try {
      const result = await generateNightReconstruction(night.day, night.mode, writerName, source);
      if (result.error) setStoryMessage(result.error);
      else if (result.draft) {
        setTitle(result.draft.title); setBody(result.draft.body); setGenerated(true);
        setStoryMessage('Story generated. Edit anything before you post it.');
      }
    } catch { setStoryMessage('The story writer lost the thread. Your current draft is unchanged.'); }
    finally { setGenerating(false); }
  }, [night.day, night.mode, writerName, source]);
  function requestStoryDraft() {
    if (!/^[\p{L}][\p{L}' -]{0,38}[\p{L}]$/u.test(writerName.trim())) { setStoryMessage('Add your name before generating the story.'); return; }
    storyRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
    void generateDraft();
  }
  function clearPracticeDraft() {
    try { localStorage.removeItem(storageKey); } catch { /* Still clear the current editor. */ }
    setTitle(''); setBody(''); setAlias(''); setGenerated(false); setStoryMessage('Draft cleared.');
  }
  function publish(e: React.FormEvent) {
    e.preventDefault(); setStoryMessage('');
    if (!validStory(title, body, alias)) { setStoryMessage('Add a title, 80–1,200 characters of story, and a valid handle. Blank space doesn’t count.'); return; }
    if (!loggedIn) {
      try { localStorage.setItem(storageKey, JSON.stringify({ title, body, alias, writerName, generated })); } catch { /* The visible editor still keeps the draft. */ }
      router.push('/login');
      return;
    }
    startTransition(async () => { const result = await submitNightStory(night.day, title, body, alias, night.mode, source); if (result.error) setStoryMessage(result.error); else { await onPosted?.(); setTitle(''); setBody(''); setGenerated(false); setStoryMessage('Posted to the story board.'); } });
  }

  return <>
    <button className="primary-button write-next" onClick={() => dialog.current?.showModal()}>Write a story →</button>
    <dialog className="story-composer" ref={dialog} aria-labelledby="composer-heading">
      <header><h2 id="composer-heading">Write a story</h2>
        <button type="button" onClick={() => dialog.current?.close()} aria-label="Close editor">✕</button>
      </header>
      <div className="story-editor" id="write-story" ref={storyRef}>
          <>
            <div className="reconstruction-intro">
              <div className="guess-trail" aria-label="Your guess trail">
                {(night.guesses || []).length ? night.guesses.map((attempt, i) => <span key={i} className={attempt.correct ? 'correct' : ''}>{attempt.place}<b aria-label={attempt.correct ? 'correct' : 'wrong'}>{attempt.correct ? '✓' : '×'}</b></span>) : <span>No guesses recorded</span>}
              </div>
              <div className="generation-tools">
                <label className="writer-name-input" htmlFor="writer-name"><span>Your first name</span><input id="writer-name" value={writerName} onChange={e => setWriterName(e.target.value)} placeholder="Your first name" minLength={2} maxLength={40} disabled={generating || pending}/></label>
                <button type="button" className="generate-story-button" disabled={generating || pending} onClick={requestStoryDraft}>
                  <span className={generating ? 'writing-star' : ''}>✳</span>{generating ? 'Gemini is writing…' : generated ? 'Write another version' : 'Generate my story'}
                </button>
              </div>
            </div>
            {generating && <div className="story-writing" role="status"><i/><i/><i/><span>Writing a new version…</span></div>}
            <form onSubmit={publish} aria-busy={generating}>
              <label htmlFor="story-title" className="sr-only">Story title</label>
              <input className="story-title-input" id="story-title" placeholder="Give your story a title" minLength={3} maxLength={80} required disabled={!draftReady || generating || pending} value={title} onChange={e => setTitle(e.target.value)}/>
              <label htmlFor="story-body" className="sr-only">Edit your reconstruction</label>
              <textarea id="story-body" placeholder="How did you end up here? Include the name of the place so friends can play your story." minLength={80} maxLength={1200} rows={7} required disabled={generating || pending} value={body} onChange={e => setBody(e.target.value)}/>
              <div className="editor-meta"><span>{body.length}/1,200</span></div>
              <div className="editor-bottom"><div className="handle-input"><label htmlFor="story-alias">@</label><input id="story-alias" aria-label="Public handle" placeholder="your_handle" pattern="[a-zA-Z0-9_]{3,20}" minLength={3} maxLength={20} required disabled={generating || pending} value={alias} onChange={e => setAlias(e.target.value)}/></div><button className="primary-button" disabled={pending || generating || !body.trim()}>{pending ? 'Posting…' : loggedIn ? 'Post my version' : 'Sign in to post'} →</button></div>
            </form>
          </>
          <p className="action-feedback" role="status">{storyMessage}</p>
          {night.mode === 'practice' && body && <button className="clear-draft" disabled={generating} onClick={clearPracticeDraft}>Clear draft</button>}
        </div>
    </dialog>
  </>;
}
