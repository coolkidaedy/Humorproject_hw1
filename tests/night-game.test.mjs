import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { dateInNewYork, nextDay, validDay, destinationFor, validateGenerated, validateFreshGenerated, generateEpisode, generateFreshEpisode } from '../src/lib/night/generator.mjs';
const source = readFileSync(new URL('../src/lib/night/rules.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { newYorkDay, normalizeAnswer, deductionScore, validStory } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);

test('daily keys change at New York midnight across standard time, DST, and year boundaries', () => {
  for (const [date, expected] of [['2026-10-14T03:59:59Z','2026-10-13'],['2026-10-14T04:00:00Z','2026-10-14'],['2026-01-02T04:59:59Z','2026-01-01'],['2026-01-02T05:00:00Z','2026-01-02'],['2026-03-08T07:30:00Z','2026-03-08']]) {
    assert.equal(newYorkDay(new Date(date)), expected); assert.equal(dateInNewYork(new Date(date)), expected);
  }
  assert.equal(nextDay('2026-12-31'), '2027-01-01');
  assert.equal(validDay('2026-02-30'), false);
  assert.equal(validDay('2026-13-01'), false);
});
test('deduction scoring penalizes clues and wrong guesses without awarding failed runs', () => {
  assert.equal(deductionScore(1,0,true),1000);
  assert.equal(deductionScore(2,1,true),700);
  assert.equal(deductionScore(4,2,true),200);
  assert.equal(deductionScore(4,3,false),0);
  assert.equal(deductionScore(1,0,false),0);
  assert.equal(normalizeAnswer('Grand CENTRAL!!!'),normalizeAnswer('Grand Central'));
});
test('story validation trims text and rejects invalid public handles and lengths', () => {
  assert.equal(validStory('Title','short','okay'),null);
  assert.equal(validStory('Title','x'.repeat(80),'bad name'),null);
  assert.equal(validStory('Title','x'.repeat(1201),'okay'),null);
  assert.equal(validStory(null,'x'.repeat(80),'okay'),null);
  assert.equal(validStory('  Title  ',' '+ 'x'.repeat(80)+' ','player_1').title,'Title');
});
const fixture = () => ({ title: 'The unplanned detour', brief: 'Nobody remembers agreeing to this plan. Four clues survived the night.', clues: ['message','receipt','note','dispatch'].map((kind,i) => ({ kind, time:'11:42 PM', label:'RECOVERED EVIDENCE', text: `A fictional incident with enough detail to be a useful hint number ${i}.`, fact_ids:[destinationFor('2026-10-13').facts[0].id] })) });
test('AI output rejects leaked answers, missing clues, unsupported facts and malformed artifacts', () => {
  const destination = destinationFor('2026-10-13');
  const good=fixture(); assert.equal(validateGenerated(good,destination).clues.length,4);
  for (const change of [x=>x.clues.pop(),x=>x.clues[0].fact_ids=['invented'],x=>x.clues[1].kind='message',x=>x.clues[0].time='yesterday',x=>x.title=destination.answer,x=>x.clues[3].text=`We were definitely at ${destination.answer} all along.`]) { const invalid=fixture();change(invalid);assert.throws(()=>validateGenerated(invalid,destination)); }
});
test('generator uses one daily destination, keeps thought text out, and falls back on provider errors', async () => {
  const originalFetch=globalThis.fetch,originalKey=process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY='test-only';
  try {
    globalThis.fetch=async()=>new Response(JSON.stringify({status:'completed',steps:[{type:'model_output',content:[{type:'thought',text:'not valid json'},{type:'text',text:JSON.stringify(fixture())}]}]}));
    const generated=await generateEpisode('2026-10-13');
    assert.equal(generated.answer,destinationFor('2026-10-13').answer);
    assert.equal(generated.day,'2026-10-13');
    globalThis.fetch=async()=>new Response('{}',{status:429});
    assert.equal((await generateEpisode('2026-10-13')).clues.length,4);
    globalThis.fetch=async()=>new Response(JSON.stringify({status:'incomplete'}));
    assert.equal((await generateEpisode('2026-10-13')).clues.length,4);
  } finally { globalThis.fetch=originalFetch; if(originalKey===undefined) delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=originalKey; }
});
test('fresh generator accepts Gemini-chosen NYC places and rejects recent repeats', async () => {
  const fresh={...fixture(),answer:'Prospect Park Boathouse',aliases:['Prospect Park Boathouse','The Boathouse'],explanation:'The lake, historic boathouse, and surrounding park details point to the Prospect Park Boathouse.',facts:[
    {id:'lake',text:'A historic building sits beside a lake inside a large public park in Brooklyn.'},
    {id:'arches',text:'The waterside structure is recognized for its arched openings and formal terrace.'},
    {id:'park',text:'The surrounding landscaped park was designed in the nineteenth century.'},
    {id:'use',text:'The restored building is used as a public event and gathering space.'},
  ]};
  fresh.clues=fresh.clues.map((clue,index)=>({...clue,fact_ids:[fresh.facts[index].id]}));
  assert.equal(validateFreshGenerated(fresh,[]).answer,'Prospect Park Boathouse');
  const wrapped=[{...fresh,facts:fresh.facts.map(({id,text})=>({id,detail:text}))}];
  assert.equal(validateFreshGenerated(wrapped,[]).answer,'Prospect Park Boathouse');
  const looseGeminiShape={...fresh,explanation:fresh.explanation.padEnd(507,'!'),clues:fresh.clues.map((clue,index)=>({...clue,kind:index===1?'receipts':clue.kind,LABEL:clue.label,label:undefined}))};
  assert.equal(validateFreshGenerated(looseGeminiShape,[]).clues[1].kind,'receipt');
  assert.throws(()=>validateFreshGenerated(fresh,['Prospect Park Boathouse']),/repeated/);
  const originalFetch=globalThis.fetch,originalKey=process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY='test-only';
  try {
    globalThis.fetch=async url=>String(url).includes('?pageSize=')?new Response(JSON.stringify({models:[{name:'models/gemini-test-flash',supportedGenerationMethods:['generateContent']}]})):new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify(fresh)}]}}]}));
    assert.equal((await generateFreshEpisode('2026-10-19','unique-seed',['Grand Central Terminal'])).answer,'Prospect Park Boathouse');
  } finally { globalThis.fetch=originalFetch;if(originalKey===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=originalKey; }
});

test('misses include the automatic clue and cannot refund a manual clue at the cap', () => {
  const miss = clueCount => ({correct:false,clueCount});
  assert.equal(deductionScore(2,1,true,[miss(1)]),900);
  assert.equal(deductionScore(3,2,true,[miss(1),miss(2)]),800);
  assert.equal(deductionScore(3,1,true,[miss(2)]),700);
  assert.equal(deductionScore(4,1,true,[miss(4)]),300);
});

test('each built-in destination has a transit link and a walking route with a meal',async()=>{
  const source=readFileSync(new URL('../src/lib/night/trip.ts',import.meta.url),'utf8');
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
  const {tripFor}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
  for(const {answer} of JSON.parse(readFileSync(new URL('../src/lib/night/destinations.json',import.meta.url),'utf8'))){
    const trip=tripFor(answer);
    const route=new URL(trip.walk);
    assert.equal(route.hostname,'www.google.com');
    assert.equal(route.searchParams.get('travelmode'),'walking');
    assert.ok(route.searchParams.get('waypoints').includes(trip.sight));
    assert.ok(route.searchParams.get('destination').includes(trip.meal));
    assert.equal(new URL(trip.transit).searchParams.get('travelmode'),'transit');
  }
  assert.ok(new URL(tripFor('A & B').transit).searchParams.get('destination').includes('A & B'));
});
