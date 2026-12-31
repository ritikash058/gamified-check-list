'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Image from 'next/image';
import { ArrowLeft, Check, Flag, History, Map as MapIcon, Pencil, PiggyBank, Trash2, Trophy } from 'lucide-react';
import meadow from '../../public/reading-meadow.png';

// All money is stored in cents so sums stay exact.
type Goal = { name: string; target: number; currency: string };
type Deposit = { id: number; amount: number; date: string };
type FinishedGoal = { id: number; goal: Goal; deposits: Deposit[] };
type Savings = { goal: Goal | null; deposits: Deposit[]; finished: FinishedGoal[] };
type View = 'trail' | 'history';

const STORAGE_KEY = 'savings-trail';
const CURRENCIES = ['$', '€', '£', '₹', 'Rs ', '¥'];
const MAX_CENTS = 100_000_000_000;
const EMPTY: Savings = { goal: null, deposits: [], finished: [] };

const isGoal = (goal: Goal | null | undefined) => typeof goal?.name === 'string' && goal.target > 0;

const loadSavings = (): Savings => {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '');
    const current = isGoal(data?.goal) && Array.isArray(data.deposits);
    return {
      goal: current ? data.goal : null,
      deposits: current ? data.deposits : [],
      // Missing in data saved before finished goals existed.
      finished: Array.isArray(data?.finished) ? data.finished.filter((f: FinishedGoal) => isGoal(f?.goal) && Array.isArray(f.deposits)) : [],
    };
  } catch {
    return EMPTY;
  }
};

const parseAmount = (text: string) => {
  const clean = text.replace(/[,\s]/g, '');
  if (!/^(\d+\.?\d{0,2}|\.\d{1,2})$/.test(clean)) return null;
  const cents = Math.round(Number(clean) * 100);
  return cents > 0 && cents <= MAX_CENTS ? cents : null;
};

const money = (cents: number, currency: string) =>
  currency + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 });
const shortMoney = (cents: number, currency: string) =>
  cents < 10_000_000 ? money(cents, currency) : currency + (cents / 100).toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 });

const total = (deposits: Deposit[]) => deposits.reduce((sum, d) => sum + d.amount, 0);
const formatDate = (date: string) => new Date(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

// The day the savings first covered the goal. Deposits are stored newest first.
const finishDate = ({ goal, deposits }: FinishedGoal) => {
  let sum = 0;
  const last = [...deposits].reverse().find(d => (sum += d.amount) >= goal.target);
  return last ? formatDate(last.date) : '';
};

// Quick amounts near 1%, 5% and 10% of the goal, rounded to 1, 2 or 5 times a power of ten.
const quickAmounts = (target: number) => {
  const nice = (cents: number) => {
    const power = 10 ** Math.floor(Math.log10(cents));
    const lead = cents / power;
    return (lead < 2 ? 1 : lead < 5 ? 2 : 5) * power;
  };
  return [...new Set([0.01, 0.05, 0.1].map(share => nice(Math.max(100, target * share))))];
};

// Trail geometry: x is a percentage of the map width, y is in pixels from the top.
// The first point is the start, the last is the goal, the rest are milestones.
const MAP_HEIGHT = 1200;
type Point = { x: number; y: number };
const TRAIL: Point[] = [
  { x: 30, y: 1110 }, { x: 66, y: 945 }, { x: 33, y: 780 }, { x: 67, y: 615 }, { x: 35, y: 450 }, { x: 60, y: 285 },
];
const SEGMENTS = TRAIL.length - 1;
const SIGHT = 1 / SEGMENTS; // how far ahead the trail is visible: one milestone
const FADE = 0.08; // stops just past that fade in as they come within sight

const mix = (a: Point, b: Point, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

// Follows one curve of the trail up to t (0 to 1): the path walked so far and where it ends.
const walk = (index: number, t: number) => {
  const a = TRAIL[index], d = TRAIL[index + 1];
  const midY = (a.y + d.y) / 2;
  const b = { x: a.x, y: midY }, c = { x: d.x, y: midY };
  const ab = mix(a, b, t), bc = mix(b, c, t), cd = mix(c, d, t);
  const abc = mix(ab, bc, t), bcd = mix(bc, cd, t);
  const end = mix(abc, bcd, t);
  return { end, path: `M ${a.x} ${a.y} C ${ab.x} ${ab.y} ${abc.x} ${abc.y} ${end.x} ${end.y}` };
};
const positionAt = (progress: number) => {
  const index = Math.min(Math.floor(progress * SEGMENTS), SEGMENTS - 1);
  return { index, t: progress * SEGMENTS - index };
};
const pointAt = (progress: number) => {
  const { index, t } = positionAt(progress);
  return walk(index, t).end;
};

// Eases towards a value so the marker travels along the trail instead of jumping.
const useEased = (value: number) => {
  const [shown, setShown] = useState(0);
  const latest = useRef(0);
  useEffect(() => {
    const from = latest.current;
    const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 900;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const t = duration ? Math.min(Math.max((now - start) / duration, 0), 1) : 1;
      latest.current = t === 1 ? value : from + (value - from) * (1 - (1 - t) ** 3);
      setShown(latest.current);
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return shown;
};

function FinishedGoals({ goals, onOpen }: { goals: FinishedGoal[]; onOpen: (id: number) => void }) {
  if (goals.length === 0) return null;
  return <section className="finished">
    <h2>Finished goals</h2>
    <ul>{goals.map(f => <li key={f.id}>
      <button type="button" onClick={() => onOpen(f.id)}>
        <span className="finished-icon"><Trophy size={18}/></span>
        <span className="finished-name"><strong>{f.goal.name}</strong><span>{finishDate(f)}</span></span>
        <span className="finished-amount">{shortMoney(total(f.deposits), f.goal.currency)}</span>
      </button>
    </li>)}</ul>
  </section>;
}

function GoalForm({ goal, onSave, onCancel, onReset }: {
  goal: Goal | null; onSave: (goal: Goal) => void; onCancel?: () => void; onReset?: () => void;
}) {
  const [name, setName] = useState(goal?.name ?? '');
  const [target, setTarget] = useState(goal ? String(goal.target / 100) : '');
  const [currency, setCurrency] = useState(goal?.currency ?? '$');
  const [error, setError] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const cents = parseAmount(target);
    if (!name.trim()) return setError('Give your goal a name.');
    if (!cents) return setError('Enter an amount above zero, like 1000.');
    onSave({ name: name.trim(), target: cents, currency });
  };

  return <form onSubmit={submit} className="goal-form" noValidate>
    <h1>{goal ? 'Edit your goal' : 'What are you saving for?'}</h1>
    {!goal && <p>Set a goal, then add a little at a time. Every bit moves you along the trail.</p>}
    <label htmlFor="goal-name">Goal</label>
    <input id="goal-name" type="text" value={name} maxLength={60} onChange={e => setName(e.target.value)} placeholder="New laptop"/>
    <label htmlFor="goal-target">Amount to save</label>
    <div className="goal-amount">
      <select aria-label="Currency" value={currency} onChange={e => setCurrency(e.target.value)}>
        {CURRENCIES.map(c => <option key={c} value={c}>{c.trim()}</option>)}
      </select>
      <input id="goal-target" type="text" inputMode="decimal" value={target} onChange={e => setTarget(e.target.value)} placeholder="1000"/>
    </div>
    {error && <p role="alert" className="form-error">{error}</p>}
    <button type="submit" className="primary-button">{goal ? 'Save changes' : 'Start saving'}</button>
    {onCancel && <button type="button" className="quiet-button" onClick={onCancel}>Cancel</button>}
    {onReset && <button type="button" className="quiet-button danger" onClick={onReset}>Delete this goal and its savings</button>}
  </form>;
}

function Trail({ goal, saved }: { goal: Goal; saved: number }) {
  const progress = Math.min(saved / goal.target, 1);
  const shown = useEased(progress);
  const mapRef = useRef<HTMLDivElement>(null);

  const [viewHeight, setViewHeight] = useState(480);

  // The map is a fixed window that follows the marker, so it needs to know its own height.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const observer = new ResizeObserver(() => {
      if (map.clientHeight) setViewHeight(map.clientHeight); // zero while hidden on small screens
    });
    observer.observe(map);
    return () => observer.disconnect();
  }, []);

  const { index, t } = positionAt(shown);
  const marker = walk(index, t).end;
  const horizon = pointAt(Math.min(shown + SIGHT, 1)).y;
  const goalInSight = shown + SIGHT >= 1;
  const camera = Math.min(Math.max(marker.y - viewHeight * 0.68, 0), MAP_HEIGHT - viewHeight);
  // Move the amount tag out of the way of the milestone the marker is on or getting close to.
  const onStop = (t < 0.07 && index > 0) || t > 0.93;
  const tagSide = onStop ? 'marker-raised' : t > 0.58 ? 'marker-below' : '';

  return <div className="map-view" ref={mapRef}>
    <div className="map-landscape" style={{ height: MAP_HEIGHT, transform: `translateY(${-camera}px)` }} aria-hidden="true">
      <Image src={meadow} alt="" fill priority sizes="(min-width: 900px) 800px, 100vw" className="object-cover object-top"/>
      <svg viewBox={`0 0 100 ${MAP_HEIGHT}`} preserveAspectRatio="none" className="map-trail">
        <defs>
          <linearGradient id="sight" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={horizon} y2={horizon - 70}><stop offset="0" stopColor="white"/><stop offset="1" stopColor="black"/></linearGradient>
          <mask id="in-sight" maskUnits="userSpaceOnUse" x="-20" y="0" width="140" height={MAP_HEIGHT}><rect x="-20" width="140" height={MAP_HEIGHT} fill="url(#sight)"/></mask>
        </defs>
        <g mask="url(#in-sight)">
        {([['var(--trail-edge)', 28], ['var(--trail-cream)', 22], ['var(--trail-peach)', 12]] as const).map(([stroke, width]) =>
          <path key={stroke} d={TRAIL.slice(1).map((_, i) => walk(i, 1).path).join(' ')} stroke={stroke} strokeWidth={width}/>)}
        {shown > 0 && TRAIL.slice(0, index + 1).map((_, i) =>
          <path key={i} d={walk(i, i === index ? t : 1).path} stroke="var(--map-green)" strokeWidth="12"/>)}
        </g>
      </svg>
      <div className="map-mist" style={{ height: horizon - 30, opacity: goalInSight ? 0 : 1 }}/>
      <span className="trail-start" style={{ left: `${TRAIL[0].x}%`, top: TRAIL[0].y }}>Start</span>
      {TRAIL.slice(1).map((p, i) => {
        const share = (i + 1) / SEGMENTS;
        const isGoal = share === 1;
        const reached = shown >= share;
        const visible = Math.min(Math.max(1 - (share - shown - SIGHT) / FADE, 0), 1);
        return <div key={share} className="map-stop-wrap" style={{ left: `${p.x}%`, top: p.y, opacity: visible }}>
          <span className={`map-stop ${isGoal ? 'stop-goal' : `stop-${i % 3}`} ${reached ? 'stop-complete' : ''}`}>
            {isGoal ? (reached ? <Trophy size={28}/> : <Flag size={28}/>) : reached ? <Check size={28} strokeWidth={3}/> : `${share * 100}%`}
          </span>
          <span className={`stop-label ${p.x > 50 ? 'label-right' : 'label-left'}`}>{shortMoney(goal.target * share, goal.currency)}</span>
        </div>;
      })}
      <div className={`marker ${tagSide}`} style={{ left: `${marker.x}%`, top: marker.y }}>
        <span className="marker-pin"><PiggyBank size={18}/>{shortMoney(saved, goal.currency)}</span>
      </div>
    </div>
  </div>;
}

export default function SavingsTrail() {
  const [savings, setSavings] = useState<Savings | null>(null); // null until the browser's copy is read
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [viewingId, setViewingId] = useState<number | null>(null); // a finished goal being looked back at
  const [view, setView] = useState<View>('trail'); // only matters on small screens

  useEffect(() => setSavings(loadSavings()), []);
  useEffect(() => {
    if (!savings) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savings));
    } catch {
      // Storage can be blocked or full; the page still works until it is closed.
    }
  }, [savings]);

  const viewing = savings?.finished.find(f => f.id === viewingId) ?? null;
  const openFinished = (id: number | null) => {
    setViewingId(id);
    setView('trail');
  };

  const header = <header className="app-header">
    <span className="brand"><span className="brand-icon"><PiggyBank size={21}/></span>Stash Away</span>
    {viewing
      ? <button type="button" className="edit-goal" onClick={() => openFinished(null)}><ArrowLeft size={17}/> Back</button>
      : savings?.goal && !editing && <button type="button" className="edit-goal" onClick={() => setEditing(true)}><Pencil size={16}/> Edit goal</button>}
  </header>;

  if (!savings) return <div className="trail-app">{header}</div>;

  const { finished: finishedGoals } = savings;
  const { goal, deposits } = viewing ?? savings;

  if (!goal || (editing && !viewing)) return <div className="trail-app">
    {header}
    <main className="app-main">
      <div className="goal-scene">
        <Image src={meadow} alt="" fill priority sizes="(min-width: 1200px) 1140px, 100vw" className="object-cover object-top"/>
        <div className="goal-card">
        <GoalForm
          goal={goal}
          onSave={next => { setSavings({ ...savings, goal: next }); setEditing(false); }}
          onCancel={goal ? () => setEditing(false) : undefined}
          onReset={goal ? () => {
            if (!window.confirm(`Delete "${goal.name}" and everything saved towards it?`)) return;
            setSavings({ ...savings, goal: null, deposits: [] });
            setEditing(false);
            setView('trail');
          } : undefined}
        />
        {!goal && <FinishedGoals goals={finishedGoals} onOpen={openFinished}/>}
        </div>
      </div>
    </main>
  </div>;

  const saved = total(deposits);
  const left = Math.max(goal.target - saved, 0);
  // The first milestone not reached yet, in cents; the last one is the goal itself.
  const nextStop = TRAIL.slice(1).map((_, i) => goal.target * (i + 1) / SEGMENTS).find(stop => saved < stop) ?? goal.target;
  const percent = Math.min(Math.floor(saved / goal.target * 100), 100);
  const finished = left === 0;
  const show = (cents: number) => money(cents, goal.currency);

  const save = (cents: number) => {
    setSavings({ ...savings, deposits: [{ id: Date.now(), amount: cents, date: new Date().toISOString() }, ...deposits] });
    setError('');
  };
  const startNewGoal = () => {
    setSavings({ goal: null, deposits: [], finished: [{ id: Date.now(), goal, deposits }, ...finishedGoals] });
    setAmount('');
    setError('');
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const cents = parseAmount(amount);
    if (!cents) return setError('Enter an amount above zero, like 25 or 12.50.');
    save(cents);
    setAmount('');
  };

  return <div className="trail-app">
    {header}
    <main className="app-main">
      <div className="view-switch" role="group" aria-label="Choose a view">
        <button type="button" aria-pressed={view === 'trail'} onClick={() => setView('trail')}><MapIcon size={18}/> Trail</button>
        <button type="button" aria-pressed={view === 'history'} onClick={() => setView('history')}><History size={18}/> History</button>
      </div>

      <div className="trail-grid" data-view={view}>
        <section className="map-card" aria-label="Stash Away">
          <div className="map-top">
            <div className="map-status">
              <div className="map-goal">
                <h1>{goal.name}</h1>
                <p><strong>{show(saved)}</strong> of {show(goal.target)}</p>
              </div>
              <strong className="map-percent">{percent}%</strong>
            </div>
            <div role="progressbar" aria-label="Saved so far" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-valuetext={`${show(saved)} of ${show(goal.target)}`} className="goal-progress"><div style={{ width: `${percent}%` }}/></div>
          </div>

          <Trail key={viewing?.id ?? 'current'} goal={goal} saved={saved}/>

          {viewing ? <p className="done-panel">Finished on {finishDate(viewing)}</p> : finished ? <div className="done-panel">
            <p role="status">You reached your goal!</p>
            <button type="button" className="primary-button" onClick={startNewGoal}>Start a new goal</button>
          </div> : <div className="save-panel">
            <form onSubmit={submit} className="save-form" noValidate>
              <input type="text" inputMode="decimal" aria-label={`Amount to add in ${goal.currency.trim()}`} value={amount} onChange={e => { setAmount(e.target.value); setError(''); }} placeholder="Amount saved"/>
              <button type="submit" className="primary-button">Add savings</button>
            </form>
            <div className="quick-amounts" role="group" aria-label="Quick add">
              {quickAmounts(goal.target).map(cents => <button key={cents} type="button" onClick={() => save(cents)}>+{shortMoney(cents, goal.currency)}</button>)}
            </div>
            <p role="status" className={error ? 'save-note form-error' : 'save-note'}>
              {error || (nextStop === goal.target ? `${show(left)} to reach your goal` : `${show(Math.ceil(nextStop - saved))} to your next stop`)}
            </p>
          </div>}
        </section>

        <aside className="history" aria-label="Savings history">
          <div className="history-top"><h2>History</h2><span>{deposits.length} {deposits.length === 1 ? 'deposit' : 'deposits'}</span></div>
          {deposits.length === 0
            ? <p className="history-empty">Nothing saved yet. Add your first amount to take a step.</p>
            : <ul>{deposits.map(d => <li key={d.id}>
              <span className="history-amount">+{show(d.amount)}</span>
              <span className="history-date">{formatDate(d.date)}</span>
              {!viewing && <button type="button" aria-label={`Remove ${show(d.amount)}`} onClick={() => setSavings({ ...savings, deposits: deposits.filter(x => x.id !== d.id) })}><Trash2 size={17}/></button>}
            </li>)}</ul>}
          {!viewing && <FinishedGoals goals={finishedGoals} onOpen={openFinished}/>}
        </aside>
      </div>
    </main>
  </div>;
}
