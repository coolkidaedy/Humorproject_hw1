'use client';

import { WriteStory } from '../../write-story';
import { Outcome, ResultTools } from '../../result-tools';
import { deductionScore } from '@/lib/night/rules';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import type { Clue, StoryCaseState } from '@/lib/night/types';
import { playStoryCase } from '../../actions';

function Artifact({ clue, index }: { clue: Clue; index: number }) {
  return <article className={`afterstory-clue artifact-${clue.kind}`}><header><span>EXHIBIT {String(index + 1).padStart(2, '0')}</span><time>{clue.time}</time></header><div className="afterstory-clue-label">{clue.label}</div>{clue.kind === 'message' ? <div className="afterstory-chat">{clue.text.split('\n').filter(Boolean).map((line, i) => <p className={i % 2 ? 'reply' : ''} key={i}>{line}</p>)}</div> : <p className="afterstory-clue-text">{clue.text}</p>}<footer>RECOVERED FROM THE STORY <span>↗</span></footer></article>;
}

export function StoryCaseGame({ initial, day, playerId, caseToken = '' }: { day:string; playerId:string|null; initial: StoryCaseState; caseToken?: string }) {
  const [state, setState] = useState(initial);
  const [active, setActive] = useState(Math.max(0, initial.revealed - 1));
  const [guess, setGuess] = useState('');
  const [message, setMessage] = useState('');
  const [confirmGiveup, setConfirmGiveup] = useState(false);

  const [pending, startTransition] = useTransition();
  function move(action: 'reveal' | 'guess' | 'giveup') {
    setMessage('');
    startTransition(async () => {
      const result = await playStoryCase(state.storyId, action, guess, caseToken);
      if (result.error) { setMessage(result.error); return; }
      if (result.state) { setState(result.state); setActive(result.state.revealed - 1); if (action === 'guess') setGuess(''); }
      setMessage(result.message || ''); setConfirmGiveup(false);
    });
  }
  const potential = deductionScore(state.revealed,state.wrong,true,state.guesses);
  return <main className="afterstory-page">
    <section className="afterstory-hero"><div className="afterstory-origin"><Link href="/#stories">← Story board</Link><p>Story by {state.author}</p></div><h1>{state.title}</h1><p className="afterstory-brief">{state.brief}</p></section>
    <section className="afterstory-workspace"><div className="afterstory-evidence"><div className="afterstory-tabs" role="tablist" aria-label="Story evidence">{Array.from({ length: 4 }, (_, i) => <button key={i} role="tab" aria-selected={active === i} disabled={i >= state.clues.length} onClick={() => setActive(i)}>{i >= state.clues.length ? 'LOCKED' : `0${i + 1}`}</button>)}</div><Artifact clue={state.clues[active]} index={active}/></div>
      <aside className="afterstory-deduction">{state.finished ? <div className="afterstory-result"><Outcome {...state}/><p>THE NIGHT ENDED AT</p><h2>{state.answer}</h2><p>{state.explanation}</p><div className="afterstory-score"><strong>{state.score}</strong><small>COMMUNITY<br/>CASE POINTS</small></div><WriteStory playerId={playerId} night={{...state, day, mode:'practice',number:0}} source={{id:state.storyId,token:caseToken}}/><ResultTools {...state} label="Story case"/><Link className="text-button" href="/#stories">Back to stories</Link></div> : <><div className="afterstory-points"><span>POSSIBLE SCORE</span><strong>{potential}</strong><small>PTS</small></div><form onSubmit={event => { event.preventDefault(); move('guess'); }}><label htmlFor="story-case-guess">Where did this story happen?</label><div><span>⌖</span><input id="story-case-guess" value={guess} onChange={event => setGuess(event.target.value)} maxLength={120} autoComplete="off" required disabled={pending} placeholder="Name the NYC spot…"/></div><button className="primary-button" disabled={pending || !guess.trim()}>{pending ? 'Checking the story…' : 'Lock in my guess'} <span>→</span></button></form><div className="afterstory-attempts"><span>{3 - state.wrong} LEFT · −100 PER MISS</span><span>{state.revealed}/4 CLUES OPEN</span></div><button className="afterstory-reveal" disabled={pending || state.revealed >= 4} onClick={() => move('reveal')}>{state.revealed >= 4 ? 'All evidence is open' : 'Open the next exhibit · −200'}</button>{confirmGiveup ? <div className="afterstory-giveup"><p>Reveal the ending for 0 points?</p><button onClick={() => move('giveup')}>Reveal it</button><button onClick={() => setConfirmGiveup(false)}>Keep looking</button></div> : <button className="afterstory-giveup-link" onClick={() => setConfirmGiveup(true)}>I need the ending.</button>}</>}<p className="action-feedback" role="status">{message}</p></aside>
    </section>
    <Link className="primary-button" href="/">Play today’s case →</Link></main>;
}
