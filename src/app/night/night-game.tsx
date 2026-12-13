'use client';

import { WriteStory } from './write-story';
import { Outcome, ResultTools } from './result-tools';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import type { Clue, Community, NightState, Story } from '@/lib/night/types';
import { deductionScore } from '@/lib/night/rules';
import { generateNewPracticeCase, playNight, prepareStoryCase, refreshCommunity, setStoryLike } from './actions';

type SymbolName = 'arrow' | 'pin' | 'lock' | 'star';
function Symbol({ name, size = 20 }: { name: SymbolName; size?: number }) {
  const paths = { arrow: 'M4 12h16m-6-6 6 6-6 6', pin: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0', lock: 'M6 10h12v11H6zM8 10V6a4 4 0 0 1 8 0v4', star: 'm12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z', check: 'm4 12 5 5L20 6', clock: 'M12 7v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0' };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
function Evidence({ clue, index }: { clue: Clue; index: number }) {
  return <article className={`clue-artifact artifact-${clue.kind}`} key={index}><div className="artifact-heading"><span>0{index + 1} / {clue.label}</span><time>{clue.time}</time></div>{clue.kind === 'message' ? <div className="clue-chat">{clue.text.split('\n').filter(Boolean).map((line, i) => <p key={i} className={i % 2 ? 'reply' : ''}>{line}</p>)}</div> : <p className="artifact-text">{clue.text}</p>}<div className="artifact-foot">{clue.kind === 'receipt' ? 'FOUND: LEFT COAT POCKET' : clue.kind === 'note' ? 'RECOVERED DRAFT · NEVER SENT' : clue.kind === 'dispatch' ? 'LOCATION SIGNAL RECOVERED' : 'SCREENSHOT ADDED TO EVIDENCE'}<span>↗</span></div></article>;
}
export function NightGame({ initial, initialCommunity, loggedIn, playerId, playerName }: { initial: NightState; initialCommunity: Community; loggedIn: boolean; playerId: string | null; playerName: string }) {
  const router = useRouter();
  const [night, setNight] = useState(initial);
  const [community, setCommunity] = useState(initialCommunity);
  const [limit, setLimit] = useState(9);
  const [activeClue, setActiveClue] = useState(initial.revealed - 1);
  const [guess, setGuess] = useState('');
  const [feedback, setFeedback] = useState('');
  const [pending, startTransition] = useTransition();
  const [likeNotice, setLikeNotice] = useState<{id:string;text:string} | null>(null);
  const [caseMessage, setCaseMessage] = useState('');
  const [caseGenerating, setCaseGenerating] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'mine'>('all');
  const [confirmReveal, setConfirmReveal] = useState(false);
  const [newCaseGenerating, setNewCaseGenerating] = useState(false);
  const gameRef = useRef<HTMLElement>(null);
  const howRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') startTransition(async () => { setCommunity(await refreshCommunity(night.day)); }); };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [night.day]);
  function begin() { setTimeout(() => gameRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' }), 40); }
  function move(action: 'reveal' | 'guess' | 'giveup') {
    setFeedback('');
    startTransition(async () => {
      const result = await playNight(action, guess, night.mode, night.day);
      if (result.error) { setFeedback(result.error); return; }
      if (result.state) { setNight(result.state); setActiveClue(result.state.revealed - 1); if (action === 'guess') setGuess(''); if (result.state.finished) setCommunity(await refreshCommunity(result.state.day)); }
      setFeedback(result.message || ''); setConfirmReveal(false);
    });
  }
  function replayPractice() {
    startTransition(async () => {
      const result = await playNight('restart', '', 'practice', night.day);
      if (result.error) { setFeedback(result.error); return; }
      if (result.state) { setNight(result.state); setActiveClue(0); setFeedback(''); setGuess(''); setConfirmReveal(false); }
    });
  }
  async function generateNewCase() {
    setNewCaseGenerating(true); setFeedback('');
    try {
      const result = await generateNewPracticeCase();
      if (result.error) { setFeedback(result.error); return; }
      if (result.state) {
        console.info('[night-ai:new-case] Client result', result.state);
        setNight(result.state); setActiveClue(0); setGuess(''); setConfirmReveal(false);
        setFeedback(result.message || 'New NYC case generated.');
      }
    } finally { setNewCaseGenerating(false); }
  }
  function likeStory(story:Story) {
    if (!loggedIn) { router.push('/login'); return; }
    const {id,alias,voted} = story;
    setLikeNotice(null);
    startTransition(async () => {
      try {
        const result = await setStoryLike(id,!voted);
        if (result.error) { setLikeNotice({id,text:result.error}); return; }
        const refreshed = await refreshCommunity(night.day);
        if (!refreshed.available) throw new Error();
        setCommunity(refreshed);
        setLikeNotice({id,text:voted ? 'Like removed.' : '@'+alias+' earned 50 points.'});
      } catch { setLikeNotice({id,text:'Refresh to check whether your like was saved.'}); }
    });
  }
  async function openStoryCase(story: Story) {
    if (story.editorial || (loggedIn && story.playable)) { router.push('/night/story/' + story.id); return; }
    if (!loggedIn) { router.push('/login'); return; }
    setCaseMessage(''); setCaseGenerating(story.id);
    try {
      const result = await prepareStoryCase(story.id, story.day);
      if (result.error) setCaseMessage(result.error);
      else if (result.href) router.push(result.href);
    } catch { setCaseMessage('The case file got lost in transit. Please try again.'); }
    finally { setCaseGenerating(null); }
  }
  const stories = community.stories.filter(story => filter === 'all' || story.mine);
  const potential = deductionScore(night.revealed, night.wrong, true, night.guesses);
  return <main className="night-site simple-night-site">
    <section className="case-section" ref={gameRef} id="the-case" aria-labelledby="case-title"><div className="section-kicker"><span>{night.mode === 'live' ? 'DAILY CASE' : !night.custom ? 'DAILY CASE' : 'PRACTICE CASE'} · {night.day}</span></div><div className="case-heading"><div><h2 id="case-title">{night.title}</h2><p>{night.brief}</p></div><button className="text-button" onClick={() => howRef.current?.showModal()}>How to play</button></div>
      <div className="game-layout"><div className="evidence-workspace"><div className="clue-tabs" role="tablist" aria-label="Evidence"><span className="small-label">CLUES</span>{Array.from({ length: 4 }, (_, i) => <button role="tab" aria-selected={activeClue === i} aria-controls="clue-panel" id={`clue-tab-${i}`} key={i} aria-label={`Clue ${i + 1}${i >= night.clues.length ? ", locked" : ""}`} disabled={i >= night.clues.length} tabIndex={activeClue === i ? 0 : -1} onKeyDown={e => {
  let next = i;
  if (e.key === 'ArrowRight') next = (i + 1) % night.clues.length;
  else if (e.key === 'ArrowLeft') next = (i - 1 + night.clues.length) % night.clues.length;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = night.clues.length - 1;
  else return;
  e.preventDefault(); setActiveClue(next); document.getElementById(`clue-tab-${next}`)?.focus();
}} onClick={() => setActiveClue(i)} className={activeClue === i ? 'selected' : ''}>{i >= night.clues.length ? <Symbol name="lock" size={13}/> : String(i + 1).padStart(2, '0')}</button>)}</div><div role="tabpanel" id="clue-panel" aria-labelledby={`clue-tab-${activeClue}`}><Evidence clue={night.clues[activeClue]} index={activeClue}/></div></div><div className="deduction-panel">{night.finished ? <div className="solved-panel"><Outcome {...night}/><p className="small-label">YOU ENDED UP AT</p><h3>{night.answer}</h3><p>{night.explanation}</p>{night.source && <a className="source-link" href={night.source} target="_blank" rel="noreferrer">The real-world evidence ↗</a>}<div className="score-result"><strong>{night.score}</strong><span>POINTS</span></div><WriteStory night={night} playerId={playerId} playerName={playerName} onPosted={async () => setCommunity(await refreshCommunity(night.day))}/><ResultTools {...night} label={night.custom ? "Practice" : night.day}/></div> : <><div className="score-meter"><span className="small-label">POSSIBLE SCORE</span><strong key={potential}>{potential.toLocaleString()}<span>PTS</span></strong><div className="score-bars">{Array.from({ length: 10 }, (_, i) => <i className={i < potential / 100 ? 'filled' : ''} key={i}/>)}</div></div><form onSubmit={e => { e.preventDefault(); move('guess'); }}><label htmlFor="location-guess">Where did we end up?</label><div className="guess-input"><Symbol name="pin" size={19}/><input id="location-guess" value={guess} onChange={e => setGuess(e.target.value)} placeholder="Name the NYC spot…" required maxLength={120} disabled={pending} autoComplete="off"/></div><button disabled={pending || !guess.trim()} className="primary-button guess-button">{pending ? 'Checking…' : 'Lock in my guess'}<Symbol name="arrow"/></button></form><div className="guess-count"><span>{3 - night.wrong} guesses left · −100 per miss · next clue included</span></div><div className="next-clue"><button className="text-button" disabled={pending || night.revealed >= 4} onClick={() => move('reveal')}>{night.revealed >= 4 ? 'All clues revealed' : 'Reveal another clue'}{night.revealed < 4 && <span className="cost-chip">−200</span>}</button></div>{confirmReveal ? <div className="give-up-confirm"><p>Reveal the answer for 0 points?</p><button disabled={pending} onClick={() => move('giveup')}>Reveal it</button><button onClick={() => setConfirmReveal(false)}>Keep guessing</button></div> : <button className="give-up" onClick={() => setConfirmReveal(true)}>Reveal the answer</button>}</>}<p className="action-feedback" role="status">{feedback}</p></div></div>
      {night.mode === 'practice' && <div className="practice-notice"><button className="practice-replay" disabled={pending || newCaseGenerating} onClick={() => void generateNewCase()}>{newCaseGenerating ? 'Generating…' : 'New AI case ✳'}</button>{night.finished && <button className="practice-replay" disabled={pending || newCaseGenerating} onClick={replayPractice}>Replay ↻</button>}</div>}
    </section>
    <section className={`story-section ${night.finished ? 'unlocked' : ''}`} id="stories" aria-labelledby="stories-title"><div className="stories-heading"><h2 id="stories-title">Story board</h2></div>
      <div className="community-stories"><div className="feed-top"><div className="feed-tabs"><button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>All stories <span>{community.stories.length}</span></button><button className={filter === 'mine' ? 'active' : ''} onClick={() => setFilter('mine')}>Mine</button></div><button className="refresh-button" disabled={pending} onClick={() => startTransition(async () => setCommunity(await refreshCommunity(night.day)))}>Refresh ↻</button></div><p role="status" className="action-feedback">{caseMessage}</p>{stories.length ? <div className="story-grid">{stories.slice(0,limit).map(story => <article className="player-story" key={story.id}><div className="player-story-top"><span>{story.editorial ? 'Editor’s pick' : '@'+story.alias}</span><span>{story.day}</span></div>
        <h3>{story.title}</h3>
        <details><summary>Read story · spoilers</summary><p>{story.body}</p></details>
        <button className="story-to-case" disabled={Boolean(caseGenerating)} onClick={() => void openStoryCase(story)}><b>{caseGenerating === story.id ? 'Building clues…' : 'Play this story →'}</b></button>
        {!story.editorial && <>
          <div className="player-story-bottom">
            <span>{story.votes} {story.votes === 1 ? 'like' : 'likes'} · {story.votes * 50} pts</span>
            {!story.mine && <button disabled={pending} aria-pressed={story.voted}
              aria-label={loggedIn ? 'Like '+story.title : 'Sign in to like '+story.title}
              onClick={() => likeStory(story)} className={story.voted ? 'voted' : ''}>
              <span aria-hidden="true">{story.voted ? '♥' : '♡'}</span>
              {!loggedIn ? 'Sign in to like' : story.voted ? 'Liked' : 'Like'}
            </button>}
          </div>
          <p className="action-feedback" role="status">{likeNotice?.id === story.id && likeNotice.text}</p>
        </>}</article>)}
        {stories.length > limit && <button className="text-button" onClick={() => setLimit(limit+9)}>More stories ↓</button>}</div> : <div className="empty-feed"><span>“ ”</span><h3>{filter === 'mine' ? 'Your version is still unwritten.' : 'Every legendary night needs a first storyteller.'}</h3><p>{community.available ? 'Post your version. Come back to read the other stories and like your favorites.' : community.error}</p></div>}</div>
    </section>
    <section id="leaderboard" className="leaderboard-section">
      <div className="leaderboard-intro"><h2>Leaderboard</h2>
        <p>First finish per daily or story case counts. Each like on your stories adds 50 points.</p>
        {!loggedIn && <a href="/login">Sign in to compete →</a>}
      </div>
      <div className="leaderboard-table">
        <div className="rank-head"><span>PLAYER</span><span>CASES</span><span>POINTS</span></div>
        {community.leaders.map((player,i) => <div className="rank-row" key={player.rank ?? i}>
          <span>{player.rank ?? i+1}. {player.alias}{player.mine && ' (you)'}{player.votes > 0 && <small className="rank-likes">♥ {player.votes} · +{player.votes * 50} pts</small>}</span><span>{player.nights}</span><strong>{player.points.toLocaleString()}</strong>
        </div>)}
        {!community.leaders.length && <p>{community.available ? 'No scores yet.' : 'Scores temporarily unavailable.'}</p>}
      </div>
    </section>
    <dialog ref={howRef} aria-label="How to play Where the hell are we" className="rules-dialog" onClick={e => { if (e.target === e.currentTarget) howRef.current?.close(); }}><div className="dialog-top"><span className="small-label">HOW TO PLAY</span><button onClick={() => howRef.current?.close()} aria-label="Close rules">✕</button></div><h2>Find the NYC spot</h2><ol>
      <li>Start with 1,000 points and three guesses.</li>
      <li>A miss costs 100 points and opens the next clue. Requesting a clue yourself costs 200.</li>
      <li>Three misses or giving up earns zero. Share your score or write a story after the reveal.</li></ol><button className="primary-button" onClick={() => { howRef.current?.close(); begin(); }}>Got it <Symbol name="arrow"/></button></dialog>
  </main>;
}
