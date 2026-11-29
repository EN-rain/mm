import { useEffect, useRef, useState, type FormEvent, type SyntheticEvent } from 'react';
import { CONTACT_INFO } from '../config/contacts';

interface ContactsModalProps {
  open: boolean;
  onClose: () => void;
  onLetterSent?: () => void;
}

type SendState = 'idle' | 'sending' | 'sent';

export function ContactsModal({ open, onClose, onLetterSent }: ContactsModalProps) {
  const [fromField, setFromField] = useState('');
  const [message, setMessage] = useState('');
  const [sendState, setSendState] = useState<SendState>('idle');
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const fromInputRef = useRef<HTMLInputElement | null>(null);
  const closeTimerRef = useRef<number>(0);
  const activeRequestRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (open) {
      window.clearTimeout(closeTimerRef.current);
      activeRequestRef.current?.abort();
      activeRequestRef.current = null;
      setSendState('idle');
      setStatusNote(null);
      const timer = window.setTimeout(() => {
        fromInputRef.current?.focus();
      }, 60);
      return () => {
        window.clearTimeout(timer);
      };
    }
    return () => {
      window.clearTimeout(closeTimerRef.current);
      activeRequestRef.current?.abort();
      activeRequestRef.current = null;
    };
  }, [open]);

  const stopProp = (e: SyntheticEvent) => {
    e.stopPropagation();
  };

  const resetAndClose = () => {
    window.clearTimeout(closeTimerRef.current);
    activeRequestRef.current?.abort();
    activeRequestRef.current = null;
    setFromField('');
    setMessage('');
    setSendState('idle');
    setStatusNote(null);
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const sender = fromField.trim();
    const bodyText = message.trim();
    if (!sender || !bodyText || sendState !== 'idle') return;

    setSendState('sending');
    setStatusNote(null);

    const controller = new AbortController();
    activeRequestRef.current = controller;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 12000);

    try {
      const res = await fetch('/api/send-letter', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          from: sender,
          message: bodyText,
        }),
        signal: controller.signal,
      });

      const result = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;

      if (!res.ok || !result?.ok) {
        throw new Error(result?.error || `Could not send right now (HTTP ${res.status}).`);
      }

      setSendState('sent');
      setStatusNote('Letter sent.');
      try {
        onLetterSent?.();
      } catch {
        // Ignore toast errors
      }
      closeTimerRef.current = window.setTimeout(() => {
        resetAndClose();
      }, 900);
    } catch (err) {
      setSendState('idle');
      if (timedOut) {
        setStatusNote('Request timed out. Please try again.');
      } else if (err instanceof DOMException && err.name === 'AbortError') {
        setStatusNote(null);
      } else {
        const errMsg = err instanceof Error ? err.message : '';
        setStatusNote(errMsg || 'Could not send right now. Please try again.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (activeRequestRef.current === controller) {
        activeRequestRef.current = null;
      }
    }
  };

  const buttonLabel =
    sendState === 'sending' ? 'Sending...' : sendState === 'sent' ? 'Sent' : 'Send';

  return (
    <div
      id="hud-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="letter-modal-title"
      onPointerDown={stopProp}
      onPointerUp={stopProp}
      onWheel={stopProp}
      onClick={(e) => {
        if (e.target === e.currentTarget) resetAndClose();
      }}
      className={`fixed inset-0 z-50 flex items-center justify-center bg-[#1c101a]/45 p-4 backdrop-blur-[2px] transition-opacity duration-150 sm:p-6 ${
        open
          ? 'pointer-events-auto visible opacity-100'
          : 'pointer-events-none invisible opacity-0'
      }`}
    >
      <section
        className={`w-full max-w-[476px] select-text rounded-[16px] border border-[#241421]/14 bg-[#faf6f2] text-[#241421] shadow-[0_24px_64px_rgba(24,14,22,0.28)] transition-transform duration-150 ${
          open ? 'translate-y-0 scale-100' : 'translate-y-2 scale-[0.98]'
        }`}
      >
        {/* Minimal Editorial Mail Sheet Header */}
        <div className="flex items-center justify-between border-b border-[#241421]/12 px-6 py-4">
          <h3
            id="letter-modal-title"
            className="font-serif text-[22px] font-normal tracking-tight text-[#241421]"
          >
            New Letter
          </h3>
          <button
            type="button"
            aria-label="Close letter prompt"
            onClick={resetAndClose}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] text-[18px] leading-none text-[#7a6073] transition-colors hover:bg-[#241421]/8 hover:text-[#241421]"
          >
            &times;
          </button>
        </div>

        {/* Hairline Mail Fields: To, From, Message */}
        <form onSubmit={handleSubmit} className="flex flex-col px-6 pt-2 pb-5">
          {/* To Field */}
          <label className="flex items-center gap-4 border-b border-[#241421]/10 py-3">
            <span className="w-16 shrink-0 text-[13.5px] font-medium text-[#7a6073]">
              To
            </span>
            <input
              type="email"
              value={CONTACT_INFO.email}
              readOnly
              className="w-full bg-transparent text-[14px] font-medium text-[#241421] outline-none"
            />
          </label>

          {/* From Field */}
          <label className="flex items-center gap-4 border-b border-[#241421]/10 py-3">
            <span className="w-16 shrink-0 text-[13.5px] font-medium text-[#7a6073]">
              From
            </span>
            <input
              ref={fromInputRef}
              type="text"
              placeholder="Your email or name"
              value={fromField}
              onChange={(e) => setFromField(e.target.value)}
              required
              maxLength={120}
              className="w-full bg-transparent text-[14px] text-[#241421] placeholder-[#9c8496] outline-none"
            />
          </label>

          {/* Message Field */}
          <div className="flex flex-col border-b border-[#241421]/10 py-3.5">
            <label
              htmlFor="letter-message-body"
              className="mb-1.5 text-[13.5px] font-medium text-[#7a6073]"
            >
              Message
            </label>
            <textarea
              id="letter-message-body"
              placeholder="Write your message..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              required
              maxLength={2000}
              rows={5}
              className="min-h-[120px] w-full resize-y bg-transparent text-[14.5px] leading-relaxed text-[#241421] placeholder-[#9c8496] outline-none"
            />
          </div>

          {/* Send Action */}
          <div className="mt-4 flex items-center justify-end">
            <button
              type="submit"
              disabled={sendState !== 'idle'}
              className="cursor-pointer rounded-[10px] bg-[#261523] px-6 py-2.5 text-[13.5px] font-medium text-[#faf6f2] transition-colors hover:bg-[#3c2137] disabled:opacity-60"
            >
              {buttonLabel}
            </button>
          </div>

          {statusNote && (
            <p className="mt-2.5 text-[13px] font-medium text-[#6e2a3f]" role="status">
              {statusNote}
            </p>
          )}
        </form>
      </section>
    </div>
  );
}
