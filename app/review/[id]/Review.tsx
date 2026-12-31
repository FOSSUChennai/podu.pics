'use client';

import { useState } from 'react';
import type { ImageState } from '@/lib/r2-client';
import CoveredImage from './CoveredImage';

interface ReviewProps {
  id: string;
  token: string;
  name: string;
  state: ImageState;
  restoreTo: ImageState;
  decided: boolean;
  isChild: boolean;
  reason: string;
  note: string;
  reported: string;
}

const quietButton = 'bg-white/10 hover:bg-white/20';

export default function Review(props: ReviewProps) {
  const [state, setState] = useState(props.state);
  const [restoreTo, setRestoreTo] = useState(props.restoreTo);
  const [decided, setDecided] = useState(props.decided);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const imageUrl = `/api/review/${props.id}?token=${props.token}`;

  const move = async (to: ImageState, isDecision: boolean) => {
    if (saving) return;
    setSaving(true);
    setError('');

    try {
      const response = await fetch(`/api/review/${props.id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-review-token': props.token,
        },
        body: JSON.stringify({ to, undo: !isDecision }),
      });

      if (response.status === 404) {
        window.location.reload();
        return;
      }
      if (!response.ok) throw new Error(`Status ${response.status}`);

      if (isDecision) setRestoreTo(state);
      setState(to);
      setDecided(isDecision);
    } catch (err) {
      console.error('Review failed:', err);
      setError("That didn't work. Check your internet and try again.");
    } finally {
      setSaving(false);
    }
  };

  const button = (label: string, className: string, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      aria-disabled={saving}
      className={`w-full h-12 rounded-xl font-medium transition-all duration-150 active:scale-[0.97] aria-disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-white ${className}`}
    >
      {label}
    </button>
  );

  const errorText = error && <p role="alert" className="text-sm text-red-300">{error}</p>;
  const titleClass =
    'font-[family-name:var(--font-instrument-serif)] text-[52px] md:text-[64px] leading-[1.05] md:leading-none';

  if (decided) {
    return (
      <main className="w-full max-w-[640px] flex flex-col gap-6">
        <h1 className={titleClass}>{state === 'removed' ? 'Taken down' : 'Kept'}</h1>
        <div className={state === 'removed' ? 'opacity-20' : ''}>
          <CoveredImage key="decided" src={imageUrl} canReveal={false} />
        </div>
        <p role="status" className="text-white/80">
          {state === 'removed'
            ? `${props.name} no longer opens. The file is deleted for good after a day.`
            : `${props.name} still works. New reports about it will email you again.`}
        </p>
        {button(saving ? 'Undoing...' : 'Undo', quietButton, () => move(restoreTo, false))}
        {errorText}
      </main>
    );
  }

  return (
    <main className="w-full max-w-[1096px] grid content-start md:content-stretch md:grid-cols-[minmax(0,640px)_minmax(0,400px)] md:grid-rows-[1fr_auto_auto_1fr] gap-x-14 gap-y-6 md:gap-y-8">
      <h1 className={`${titleClass} md:col-start-2 md:row-start-2`}>Should this stay?</h1>
      <div className="md:col-start-1 md:row-start-1 md:row-span-4 md:self-center">
        <CoveredImage src={imageUrl} />
      </div>
      <div className="flex flex-col gap-6 md:gap-8 md:col-start-2 md:row-start-3">
        <div className="flex flex-col gap-2 text-white/75 break-words">
          <h2 className="text-2xl font-semibold text-white">{props.reason}</h2>
          {state === 'held' && <p>The link is already off.</p>}
          {props.note && <p>&quot;{props.note}&quot;</p>}
          <p>{props.name}</p>
          <p>{props.reported}</p>
        </div>
        {props.isChild && (
          <p>
            Report it at{' '}
            <a href="https://cybercrime.gov.in" target="_blank" rel="noopener noreferrer" className="underline">
              cybercrime.gov.in
            </a>{' '}
            before you take it down.
          </p>
        )}
        <div className="flex flex-col gap-3">
          {button('Take down', 'bg-red-600 hover:bg-red-500', () => move('removed', true))}
          {button(state === 'held' ? 'Put it back' : 'Keep', quietButton, () => move('live', true))}
          {errorText}
        </div>
      </div>
    </main>
  );
}
