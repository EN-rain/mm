import { useEffect, useRef, useState, type FormEvent, type SyntheticEvent } from 'react';
import { CONTACT_INFO } from '../config/contacts';

interface ContactsModalProps {
  open: boolean;
  onClose: () => void;
  onLetterSent?: () => void;
}

const FORMSPREE_ENDPOINT = (import.meta.env.VITE_FORMSPREE_ENDPOINT as string | undefined)?.trim() || '';
const FORMSUBMIT_ENDPOINT = `https://formsubmit.co/ajax/${encodeURIComponent(CONTACT_INFO.email)}`;

export function ContactsModal({ open, onClose, onLetterSent }: ContactsModalProps) {
  const [fromField, setFromField] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const fromInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setSubmitting(false);
      setStatusNote(null);
      const timer = window.setTimeout(() => {
        fromInputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  const stopProp = (e: SyntheticEvent) => {
    e.stopPropagation();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const sender = fromField.trim();
    const bodyText = message.trim();
    if (!sender || !bodyText || submitting) return;

    setSubmitting(true);
    setStatusNote(null);

    try {
      const endpoint = FORMSPREE_ENDPOINT || FORMSUBMIT_ENDPOINT;
      const payload = FORMSPREE_ENDPOINT
        ? { from: sender, message: bodyText }
        : {
            from: sender,
            ...(sender.includes('@') ? { email: sender } : {}),
            _subject: `Portfolio Letter from ${sender}`,
            _template: 'table',
            message: bodyText,
          };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) throw new Error('Delivery failed');

      if (!FORMSPREE_ENDPOINT) {
        const result = (await res.json().catch(() => null)) as
          | { success?: boolean | string }
          | null;
        if (result && (result.success === false || result.success === 'false')) {
          throw new Error('Delivery failed');
        }
      }

      setStatusNote('Letter sent.');
      onLetterSent?.();
      window.setTimeout(() => {
        setFromField('');
        setMessage('');
        setSubmitting(false);
        setStatusNote(null);
        onClose();
      }, 1100);
    } catch {
      setSubmitting(false);
      setStatusNote('Could not send right now. Please try again.');
    }
  };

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
        if (e.target === e.currentTarget) onClose();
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
            onClick={onClose}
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
              rows={5}
              className="min-h-[120px] w-full resize-y bg-transparent text-[14.5px] leading-relaxed text-[#241421] placeholder-[#9c8496] outline-none"
            />
          </div>

          {/* Send Action */}
          <div className="mt-4 flex items-center justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="cursor-pointer rounded-[10px] bg-[#261523] px-6 py-2.5 text-[13.5px] font-medium text-[#faf6f2] transition-colors hover:bg-[#3c2137] disabled:opacity-60"
            >
              {submitting ? 'Sending...' : 'Send'}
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
