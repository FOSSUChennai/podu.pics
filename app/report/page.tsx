'use client';

import { ArrowLeft, Check, Star } from '@phosphor-icons/react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { MAX_NOTE_LENGTH, REASONS, type Reason } from '@/lib/report-reasons';

const pillClass =
  'px-6 py-3 bg-white/10 hover:bg-white/20 backdrop-blur-xl border border-white/30 rounded-full text-white font-medium transition-all duration-200 hover:scale-105 flex items-center gap-2';
const fieldClass =
  'w-full px-4 py-3 bg-black/30 border rounded-xl text-white placeholder:text-white/60 outline-none focus-visible:border-green-400';
const cardClass = 'w-full bg-white/10 backdrop-blur-xl border border-white/20 rounded-[32px]';

export default function ReportPage() {
  const [starCount, setStarCount] = useState<number | null>(null);
  const [link, setLink] = useState('');
  const [reason, setReason] = useState<Reason | null>(null);
  const [note, setNote] = useState('');
  const [linkError, setLinkError] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [sendError, setSendError] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ hidden: boolean } | null>(null);
  const linkRef = useRef<HTMLInputElement>(null);
  const reasonsRef = useRef<HTMLFieldSetElement>(null);

  useEffect(() => {
    fetch('https://api.github.com/repos/FOSSUChennai/podu.pics')
      .then((res) => res.json())
      .then((data) => setStarCount(data.stargazers_count ?? null))
      .catch((err) => console.error('Failed to fetch star count:', err));
  }, []);

  const showLinkError = (message: string) => {
    setLinkError(message);
    linkRef.current?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;

    setSendError('');
    setReasonError(reason ? '' : 'Pick a reason so we know what to look for.');
    if (!link.trim()) {
      showLinkError('Paste the link of the image you want to report.');
      return;
    }
    if (!reason) {
      reasonsRef.current?.querySelector('input')?.focus();
      return;
    }

    setSending(true);
    try {
      const response = await fetch('/api/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ link, reason, note }),
      });

      if (response.status === 404) {
        showLinkError("We can't find an image at this link. Check it, or it may already be gone.");
      } else if (response.ok) {
        setSent(await response.json());
      } else {
        setSendError("That didn't send. Try again in a minute. Nothing you typed is lost.");
      }
    } catch {
      setSendError("That didn't send. Check your internet and try again. Nothing you typed is lost.");
    } finally {
      setSending(false);
    }
  };

  const reset = () => {
    setLink('');
    setReason(null);
    setNote('');
    setSent(null);
  };

  return (
    <div className="relative min-h-dvh bg-black text-white font-sans flex flex-col items-start md:items-center gap-6 md:gap-8 px-6 pt-6 pb-8 md:pt-24 md:pb-16">
      <Link href="/" className={`${pillClass} md:absolute md:top-6 md:left-6`}>
        <ArrowLeft size={20} weight="bold" />
        Back
      </Link>
      <a
        href="https://github.com/FOSSUChennai/podu.pics"
        target="_blank"
        rel="noopener noreferrer"
        className={`${pillClass} max-md:hidden absolute top-6 right-6`}
      >
        <Star size={20} weight="fill" />
        Contribute
        {starCount !== null && (
          <span className="ml-1 px-2 py-0.5 bg-white/20 rounded-full text-sm">{starCount}</span>
        )}
      </a>

      {sent ? (
        <main className="w-full max-w-[560px] flex-1 flex items-center">
          <div role="status" className={`${cardClass} px-6 py-10 flex flex-col items-center gap-5 text-center`}>
            <div className="p-4 bg-green-500/20 rounded-full">
              <Check size={32} weight="bold" className="text-green-400" />
            </div>
            <h1 className="text-2xl font-bold">{sent.hidden ? 'Link switched off' : 'Report sent'}</h1>
            {sent.hidden ? (
              <p className="text-white/80">
                Thanks for telling us. The link will stay off while we check the image.
              </p>
            ) : (
              <p className="text-white/80">
                Thanks for telling us. We&apos;ll take a look, and take it down if it shouldn&apos;t be here.
              </p>
            )}
            {reason === 'child' && (
              <p className="text-white/80">
                You can also tell the police at{' '}
                <a href="https://cybercrime.gov.in" target="_blank" rel="noopener noreferrer" className="underline hover:text-white">
                  cybercrime.gov.in
                </a>
                .
              </p>
            )}
            <button
              type="button"
              onClick={reset}
              className="w-full h-12 bg-white/10 hover:bg-white/20 rounded-xl font-medium transition-all duration-150 active:scale-[0.97]"
            >
              Report another
            </button>
          </div>
        </main>
      ) : (
        <>
          <h1 className="font-[family-name:var(--font-instrument-serif)] text-[52px] md:text-[88px] leading-[1.05]">
            Report an image
          </h1>
          <form
            onSubmit={handleSubmit}
            noValidate
            className={`${cardClass} max-w-[560px] p-5 md:p-8 flex flex-col gap-6`}
          >
            <div className="flex flex-col gap-2">
              <label htmlFor="link" className="font-medium">Image link</label>
              <input
                ref={linkRef}
                id="link"
                type="text"
                inputMode="url"
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                placeholder="podu.pics/..."
                value={link}
                onChange={(e) => {
                  setLink(e.target.value);
                  setLinkError('');
                }}
                aria-invalid={!!linkError}
                aria-describedby="link-error"
                className={`${fieldClass} ${linkError ? 'border-red-500' : 'border-white/20'}`}
              />
              {linkError && <p id="link-error" className="text-sm text-red-300">{linkError}</p>}
            </div>

            <fieldset ref={reasonsRef} aria-describedby="reason-error">
              <legend className="font-medium">What&apos;s wrong with it?</legend>
              {(Object.keys(REASONS) as Reason[]).map((key) => (
                <div key={key}>
                  <label className="flex items-center gap-3 min-h-[52px] border-b border-white/[0.12] cursor-pointer text-white/80 has-checked:text-white has-checked:font-medium">
                    <input
                      type="radio"
                      name="reason"
                      value={key}
                      checked={reason === key}
                      onChange={() => {
                        setReason(key);
                        setReasonError('');
                      }}
                      className="appearance-none shrink-0 size-5 rounded-full border-[1.5px] border-white/50 checked:border-[6px] checked:border-green-400 transition-all duration-150 outline-none focus-visible:ring-2 focus-visible:ring-green-400 focus-visible:ring-offset-2 focus-visible:ring-offset-black"
                    />
                    {REASONS[key]}
                  </label>
                  {key === 'child' && reason === 'child' && (
                    <p className="px-4 py-3 bg-green-400/[0.12] rounded-xl text-sm">
                      We&apos;ll switch the link off as soon as you send this.
                    </p>
                  )}
                </div>
              ))}
              {reasonError && <p id="reason-error" className="mt-4 text-sm text-red-300">{reasonError}</p>}
            </fieldset>

            <div className="flex flex-col gap-2">
              <label htmlFor="note" className="font-medium">Anything to add? (optional)</label>
              <textarea
                id="note"
                rows={2}
                maxLength={MAX_NOTE_LENGTH}
                placeholder="A short note helps us decide faster"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className={`${fieldClass} min-h-20 border-white/20`}
              />
            </div>

            <button
              type="submit"
              aria-disabled={sending}
              className="h-12 shrink-0 bg-green-400 text-black rounded-xl font-medium transition-all duration-150 active:scale-[0.97] aria-disabled:opacity-50 aria-disabled:cursor-not-allowed outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              {sending ? 'Sending...' : sendError ? 'Try again' : 'Send report'}
            </button>
            {sendError && <p role="alert" className="text-sm text-red-300">{sendError}</p>}
          </form>
        </>
      )}
    </div>
  );
}
