import { useEffect, useRef, useState, type FormEvent } from 'react';

type TsukiTab = 'chat' | 'voice' | 'memory' | 'settings';

interface ChatMsg {
  role: 'user' | 'assistant';
  content: string;
}

function MoonMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
    </svg>
  );
}

export function TsukiAIApp() {
  const [tab, setTab] = useState<TsukiTab>('chat');
  const [draft, setDraft] = useState('');
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      role: 'assistant',
      content:
        'Hello — TsukiAI web interface is ready. Connect an AI provider API when you want live replies and voice synthesis.',
    },
  ]);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSend = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    setMessages((prev) => [
      ...prev,
      { role: 'user', content: text },
      {
        role: 'assistant',
        content:
          'Message received in UI preview. AI API routing is left disconnected for now — ready to wire your provider endpoint next.',
      },
    ]);
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#0b1020] text-[#e6e9f2]">
      {/* Exact TsukiAI-Desktop web header */}
      <header className="shrink-0 border-b border-[#1a2240] bg-[#070b16]">
        <div className="mx-auto flex w-full max-w-4xl items-center gap-3 px-4 py-2.5">
          <MoonMark className="h-5 w-5 shrink-0 text-[#e8c07a]" />
          <h1 className="text-sm font-semibold tracking-wide">TsukiAI</h1>
          <nav aria-label="Primary" className="ml-auto">
            <ul className="flex items-center gap-1">
              {(
                [
                  ['chat', 'Chat'],
                  ['voice', 'Voice'],
                  ['memory', 'Memory'],
                  ['settings', 'Settings'],
                ] as const
              ).map(([id, label]) => (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => setTab(id)}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-xs transition-colors ${
                      tab === id
                        ? 'bg-[#1a2240] text-[#f0d9a8]'
                        : 'text-[#9aa3bd] hover:bg-[#11172b] hover:text-[#e6e9f2]'
                    }`}
                  >
                    {label}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col overflow-hidden px-4">
        {tab === 'chat' && (
          <div className="flex h-full flex-col">
            <div ref={listRef} className="flex-1 space-y-2.5 overflow-y-auto py-4">
              {messages.map((m, idx) => (
                <div
                  key={idx}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[82%] rounded-lg px-3.5 py-2 text-xs leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-[#e8c07a] font-medium text-[#070b16]'
                        : 'border border-[#1a2240] bg-[#11172b] text-[#e6e9f2]'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{m.content}</p>
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={handleSend} className="flex gap-2 pb-3.5">
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Say hi to Tsuki..."
                className="flex-1 rounded-lg border border-[#1a2240] bg-[#11172b] px-3 py-2 text-xs text-[#e6e9f2] placeholder:text-[#8b93ab] outline-none focus:border-[#e8c07a]"
              />
              <button
                type="submit"
                className="cursor-pointer rounded-lg bg-[#e8c07a] px-4 py-2 text-xs font-semibold text-[#070b16] hover:bg-[#f0d9a8]"
              >
                Send
              </button>
            </form>
          </div>
        )}

        {tab === 'voice' && (
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <MoonMark className="mb-3 h-10 w-10 text-[#e8c07a]" />
            <h2 className="text-sm font-semibold">Voice Pipeline (STT → LLM → TTS)</h2>
            <p className="mt-1 max-w-sm text-xs text-[#9aa3bd]">
              Ready for voice bridge &amp; API hookup. Supports Groq STT, multi-provider LLM routing, and local/remote TTS.
            </p>
          </div>
        )}

        {tab === 'memory' && (
          <div className="space-y-2.5 py-4">
            <h2 className="text-sm font-semibold text-[#f0d9a8]">Semantic Memory</h2>
            <div className="rounded-lg border border-[#1a2240] bg-[#11172b] p-3.5 text-xs text-[#9aa3bd]">
              Supermemory / Chroma vector memory store will populate here once the TsukiAI API backend is connected.
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div className="space-y-2.5 py-4">
            <h2 className="text-sm font-semibold text-[#f0d9a8]">Provider Routing</h2>
            <div className="space-y-2 rounded-lg border border-[#1a2240] bg-[#11172b] p-3.5 text-xs">
              <div className="flex justify-between">
                <span className="text-[#9aa3bd]">LLM Router</span>
                <span className="text-[#f0d9a8]">Pending API setup</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9aa3bd]">Speech-to-Text</span>
                <span className="text-[#9aa3bd]">Groq Whisper (Standby)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9aa3bd]">Discord Voice Bridge</span>
                <span className="text-[#9aa3bd]">Local Node Bridge</span>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
