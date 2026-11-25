import { useState, type FormEvent, type SyntheticEvent } from 'react';

interface ContactsModalProps {
  open: boolean;
  onClose: () => void;
}

export function ContactsModal({ open, onClose }: ContactsModalProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState('');

  const stopProp = (e: SyntheticEvent) => {
    e.stopPropagation();
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setStatus('Message preview captured (connect your form endpoint to send).');
    setName('');
    setEmail('');
    setMessage('');
  };

  return (
    <div
      id="hud-modal-backdrop"
      role="dialog"
      aria-modal="true"
      onPointerDown={stopProp}
      onPointerUp={stopProp}
      onWheel={stopProp}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={`fixed inset-0 z-40 flex items-center justify-center bg-[#2b1a2a]/35 p-6 transition-all duration-200 ${
        open
          ? 'pointer-events-auto visible opacity-100'
          : 'pointer-events-none invisible opacity-0'
      }`}
    >
      <section
        className={`w-full max-w-[480px] select-text rounded-[20px] border-[1.5px] border-[#5a3454]/30 bg-[#fff9f5]/95 px-7 py-6.5 text-[#462842] shadow-[0_20px_50px_rgba(43,26,42,0.22)] transition-transform duration-200 ${
          open ? 'translate-y-0 scale-100' : 'translate-y-2.5 scale-[0.98]'
        }`}
      >
        <div className="mb-4 flex items-center justify-between border-b border-[#5a3454]/15 pb-3">
          <h3 className="text-[18px] font-bold tracking-[0.02em] text-[#5a3454]">
            Contacts
          </h3>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-full border border-[#5a3454]/25 bg-white text-[18px] leading-none text-[#5a3454] transition-colors hover:border-[#f47b84] hover:bg-[#f47b84] hover:text-white"
          >
            &times;
          </button>
        </div>

        <div className="mb-4 flex flex-col gap-2">
          <div className="flex items-center justify-between rounded-[10px] border border-[#5a3454]/15 bg-white/75 px-3.5 py-2.5 text-[13px]">
            <span className="font-semibold text-[#5a3454]">Email</span>
            <span className="text-[12.5px] text-[#8c6684]">Add your email address</span>
          </div>
          <div className="flex items-center justify-between rounded-[10px] border border-[#5a3454]/15 bg-white/75 px-3.5 py-2.5 text-[13px]">
            <span className="font-semibold text-[#5a3454]">GitHub</span>
            <span className="text-[12.5px] text-[#8c6684]">Add your GitHub profile</span>
          </div>
          <div className="flex items-center justify-between rounded-[10px] border border-[#5a3454]/15 bg-white/75 px-3.5 py-2.5 text-[13px]">
            <span className="font-semibold text-[#5a3454]">Social / Portfolio</span>
            <span className="text-[12.5px] text-[#8c6684]">Add your link</span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
          <input
            type="text"
            placeholder="Your name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="w-full rounded-[10px] border border-[#5a3454]/25 bg-white/85 px-3 py-2.5 text-[13px] text-[#462842] outline-none focus:border-[#f47b84]"
          />
          <input
            type="email"
            placeholder="Your email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="w-full rounded-[10px] border border-[#5a3454]/25 bg-white/85 px-3 py-2.5 text-[13px] text-[#462842] outline-none focus:border-[#f47b84]"
          />
          <textarea
            placeholder="Write a message..."
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            required
            className="min-h-[76px] w-full resize-y rounded-[10px] border border-[#5a3454]/25 bg-white/85 px-3 py-2.5 text-[13px] text-[#462842] outline-none focus:border-[#f47b84]"
          />
          <div className="flex items-center justify-between gap-2.5">
            <span className="min-h-[16px] text-[12px] text-[#7d3550]">{status}</span>
            <button
              type="submit"
              className="shrink-0 cursor-pointer rounded-full border-none bg-[#5a3454] px-3.5 py-2 text-[12px] font-semibold text-[#fff7f2] transition-colors hover:bg-[#7b4673]"
            >
              Send Message
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
