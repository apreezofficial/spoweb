'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Markdown } from './markdown';

// autchat live chat for this site. It talks to the autchat widget REST API:
//   POST {api}/widget/conversations                 -> { id, visitor_token }
//   POST {api}/widget/conversations/{id}/messages   -> { id, assistant_reply: { text } | null }
//   GET  {api}/widget/conversations/{id}/messages?after=<seq> -> replies from the team (polled while the chat is open)
// Set NEXT_PUBLIC_AUTCHAT_API_URL and NEXT_PUBLIC_AUTCHAT_KEY (the pk_live_ key from the autchat dashboard).
const API = (process.env.NEXT_PUBLIC_AUTCHAT_API_URL ?? '').replace(/\/$/, '');
const KEY = process.env.NEXT_PUBLIC_AUTCHAT_KEY ?? '';
const STORE = 'autchat_widget_conv';

type Msg = { id: string; from: 'me' | 'bot' | 'team' | 'sys'; text: string };
type Remote = { id: string; seq: number; sender_type: string; text: string };
type Conv = { id: string; token: string };

async function call<T>(path: string, init: RequestInit & { token?: string }): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'x-public-key': KEY,
      ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
    },
  });
  const data = (await res.json().catch(() => null)) as
    | (T & { error?: { message?: string } })
    | null;
  if (!res.ok || !data) throw new Error(data?.error?.message ?? 'Could not reach support.');
  return data;
}

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const CHAT = 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12Z';
const CLOSE = 'M6 6l12 12M18 6 6 18';
const SEND = 'M12 19V5M5 12l7-7 7 7';

export default function AutchatChat() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([
    { id: 'hello', from: 'bot', text: 'Hi! Ask us anything about spoweb.' },
  ]);
  const conv = useRef<Conv | null>(null);
  const seen = useRef(new Set<string>());
  const lastSeq = useRef(0);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Conv | null;
      if (saved?.id && saved.token) conv.current = saved;
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs, open]);

  // While the chat is open, fetch new messages so replies from the team appear without a refresh.
  useEffect(() => {
    if (!open || !API || !KEY) return;
    let stopped = false;
    async function tick() {
      const c = conv.current;
      if (!c || stopped) return;
      try {
        const r = await call<{ data: Remote[] }>(
          `/widget/conversations/${c.id}/messages?after=${lastSeq.current}`,
          { method: 'GET', token: c.token }
        );
        const fresh: Msg[] = [];
        for (const m of r.data) {
          lastSeq.current = Math.max(lastSeq.current, m.seq);
          if (seen.current.has(m.id)) continue;
          seen.current.add(m.id);
          fresh.push({
            id: m.id,
            from:
              m.sender_type === 'visitor'
                ? 'me'
                : m.sender_type === 'human'
                  ? 'team'
                  : m.sender_type === 'ai'
                    ? 'bot'
                    : 'sys',
            text: m.text,
          });
        }
        if (fresh.length && !stopped) setMsgs((m) => [...m, ...fresh]);
      } catch {
        /* keep polling; a failed tick is retried */
      }
    }
    const t = setInterval(tick, 3000);
    void tick();
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [open]);

  if (!API || !KEY) return null;

  async function send(e: FormEvent) {
    e.preventDefault();
    const value = text.trim();
    if (!value || busy) return;
    setText('');
    setBusy(true);
    setMsgs((m) => [...m, { id: `m${Date.now()}`, from: 'me', text: value }]);
    try {
      if (!conv.current) {
        const c = await call<{ id: string; visitor_token: string }>('/widget/conversations', {
          method: 'POST',
          body: JSON.stringify({ name: 'spoweb visitor' }),
        });
        conv.current = { id: c.id, token: c.visitor_token };
        localStorage.setItem(STORE, JSON.stringify(conv.current));
      }
      const r = await call<{ id: string; assistant_reply?: { id: string; text: string } | null }>(
        `/widget/conversations/${conv.current.id}/messages`,
        {
          method: 'POST',
          token: conv.current.token,
          body: JSON.stringify({ text: value, client_msg_id: `c${Date.now()}` }),
        }
      );
      seen.current.add(r.id);
      if (r.assistant_reply?.id) seen.current.add(r.assistant_reply.id);
      lastSeq.current = 0; // re-sync from the start; ids already shown are skipped
      setMsgs((m) => [
        ...m,
        r.assistant_reply?.text
          ? { id: r.assistant_reply.id, from: 'bot', text: r.assistant_reply.text }
          : { id: `s${Date.now()}`, from: 'sys', text: 'Sent. A teammate will reply soon.' },
      ]);
    } catch (err) {
      conv.current = null;
      localStorage.removeItem(STORE);
      setMsgs((m) => [
        ...m,
        { id: `e${Date.now()}`, from: 'sys', text: err instanceof Error ? err.message : 'Something went wrong.' },
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <style>{CSS}</style>
      <div className="ac-root">
        {open && (
          <section className="ac-panel" aria-label="Chat with us">
            <header>
              <strong>Chat with us</strong>
              <button type="button" aria-label="Close chat" onClick={() => setOpen(false)}>
                <Icon d={CLOSE} />
              </button>
            </header>
            <div className="ac-list" aria-live="polite">
              {msgs.map((m) => (
                <div key={m.id} className={`ac-msg ${m.from}`}>
                  {m.from === 'me' ? m.text : <Markdown text={m.text} />}
                </div>
              ))}
              {busy && <p className="ac-msg bot ac-typing">…</p>}
              <div ref={end} />
            </div>
            <form onSubmit={send}>
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Type a message"
                aria-label="Message"
                maxLength={2000}
              />
              <button type="submit" disabled={busy || !text.trim()} aria-label="Send">
                <Icon d={SEND} />
              </button>
            </form>
            <small>Powered by autchat</small>
          </section>
        )}
        <button type="button" className="ac-fab" aria-label={open ? 'Close chat' : 'Open chat'} onClick={() => setOpen((v) => !v)}>
          <Icon d={open ? CLOSE : CHAT} />
        </button>
      </div>
    </>
  );
}

const CSS = `
.ac-root{position:fixed;right:20px;bottom:20px;z-index:9999;font-family:system-ui,-apple-system,Segoe UI,sans-serif;display:flex;flex-direction:column;align-items:flex-end;gap:12px}
.ac-fab{width:54px;height:54px;border-radius:50%;border:0;background:#1d71ea;color:#fff;display:grid;place-items:center;cursor:pointer;box-shadow:0 10px 30px rgba(0,0,0,.28)}
.ac-panel{width:min(360px,calc(100vw - 40px));height:min(520px,calc(100vh - 120px));background:#fff;color:#141415;border-radius:18px;box-shadow:0 24px 70px rgba(0,0,0,.3);display:flex;flex-direction:column;overflow:hidden}
.ac-panel header{display:flex;justify-content:space-between;align-items:center;padding:14px 16px;background:#141415;color:#fff}
.ac-panel header button{border:0;background:none;color:#fff;display:grid;place-items:center;cursor:pointer}
.ac-list{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:8px;background:#f6f5f4}
.ac-msg{margin:0;max-width:84%;padding:9px 13px;border-radius:14px;font-size:14px;line-height:1.45;word-break:break-word}.ac-msg.me{white-space:pre-wrap}.ac-msg .md-p{margin:0 0 6px}.ac-msg>:last-child{margin-bottom:0}.ac-msg ul,.ac-msg ol{margin:4px 0 6px;padding-left:20px}.ac-msg code{background:rgba(0,0,0,.07);padding:1px 5px;border-radius:5px;font-size:.92em}.ac-msg pre{margin:6px 0;padding:8px 10px;background:#141415;color:#f3f1ef;border-radius:8px;overflow-x:auto;font-size:12px}.ac-msg a{color:inherit;text-decoration:underline}
.ac-msg.me{align-self:flex-end;background:#1d71ea;color:#fff}
.ac-msg.bot{align-self:flex-start;background:#fff;border:1px solid #e5e2e0}\n.ac-msg.team{align-self:flex-start;background:#eaf2ff;border:1px solid #c9dcfb}
.ac-msg.sys{align-self:center;background:none;color:#6b6866;font-size:12.5px;text-align:center}
.ac-typing{opacity:.6}
.ac-panel form{display:flex;gap:8px;padding:10px;border-top:1px solid #e5e2e0}
.ac-panel input{flex:1;min-width:0;padding:10px 14px;border:1px solid #d9d6d3;border-radius:999px;font:inherit;font-size:16px}
.ac-panel form button{width:40px;height:40px;border-radius:50%;border:0;background:#141415;color:#fff;display:grid;place-items:center;cursor:pointer}
.ac-panel form button:disabled{opacity:.4;cursor:default}
.ac-panel small{text-align:center;color:#8a8685;font-size:11px;padding:0 0 8px}
`;
