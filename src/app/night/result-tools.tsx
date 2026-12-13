'use client';
import Link from 'next/link';
import { tripFor } from '@/lib/night/trip';
import { useEffect, useRef, useState } from 'react';

export function Outcome({solved,wrong,guesses}:{solved:boolean;wrong:number;guesses:unknown[]}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !location.hash && el.getBoundingClientRect().top < 0) el.scrollIntoView({block:'start'});
  },[]);
  return <div ref={ref} role="status" className={'case-outcome ' + (solved ? 'won' : 'lost')}>
    <strong>{solved ? '✓ Case solved' : '✕ Case failed'}</strong>
    <span>{solved ? `You got it in ${guesses.length} ${guesses.length === 1 ? 'guess' : 'guesses'}.`
      : wrong >= 3 ? 'You used all three guesses.' : 'You revealed the answer.'}</span>
  </div>;
}

export function ResultTools({answer,score,guesses,label,award,custom}: {award?:string;custom?:boolean;answer?:string;score:number;guesses:{correct:boolean}[];label:string}) {
  const [status,setStatus] = useState('');
  const [tripStatus,setTripStatus] = useState('');
  if (!answer) return null;
  const trip = tripFor(answer);
  const place = answer + ', New York City';
  const search = (query:string) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query);
  const parks = search('parks near '+place);
  const restaurants = search('top rated restaurants near '+place);
  const tripText = [
    'Want to spend an afternoon at ' + answer + ' in NYC?',
    'Get there: ' + trip.transit,
    ...(trip.walk ? [trip.activity, 'Walk to ' + trip.sight, 'Grab a bite at ' + trip.meal, 'Walking route: ' + trip.walk]
      : ['Explore for 30 minutes.', 'Nearby parks: ' + parks, 'Dinner spots: ' + restaurants])
  ].join('\n');
  async function share(kind:'score'|'trip',copy=false) {
    const update = kind === 'trip' ? setTripStatus : setStatus;
    update('');
    const text = kind === 'trip' ? tripText : ['Where the Hell Are We? · ' + label, score + '/1,000 pts ' + guesses.map(g => g.correct ? '🟩' : '🟥').join(''), 'Can you beat me?', location.origin + location.pathname + location.search].join('\n');
    if (!copy && navigator.share) {
      try { await navigator.share({text}); return; }
      catch (error) { if ((error as Error).name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(text);
      update(kind === 'trip' ? 'Trip copied. Paste it into a message.' : 'Score copied.');
    } catch { update(text); }
  }
  return <div className="result-tools">
    <div className="case-credit">{award || (custom ? 'Practice · unranked' : <Link href="/#leaderboard">View leaderboard →</Link>)}</div>
    <button className="text-button" onClick={() => share("score")}>Share score ↗</button>
    <button className="text-button" onClick={() => share("score",true)}>Copy for friends</button>
    <div role="status">{status}</div>
    <section className="trip-plan">
      <h3>Your afternoon in NYC</h3>
      <a target="_blank" rel="noreferrer" href={trip.transit}>Get directions to the start ↗</a>
      {trip.walk ? <>
        <ol><li>{trip.activity}</li><li>Walk to {trip.sight}</li><li>Grab a bite at {trip.meal}</li></ol>
        <a target="_blank" rel="noreferrer" href={trip.walk}>Open walking route in Google Maps ↗</a>
      </> : <ol>
        <li>Spend 30 minutes exploring {answer}.</li>
        <li><a target="_blank" rel="noreferrer" href={parks}>Choose a nearby park for a walk ↗</a></li>
        <li><a target="_blank" rel="noreferrer" href={restaurants}>Pick a dinner spot nearby ↗</a></li>
      </ol>}
      <button className="send-trip" onClick={() => share('trip')}>Send trip to a friend ↗</button>
      <div role="status">{tripStatus}</div>
    </section>
  </div>;
}
