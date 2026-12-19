import { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import type { ChatMessage, ConversationItem } from '../types';
import { authFetch } from '../lib/firebase';

interface ChatViewProps {
  currentUserId: number;
  initialConversationId: number | null;
  incomingMessage: ChatMessage | null;
  onConversationsRead: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function ChatView({
  currentUserId,
  initialConversationId,
  incomingMessage,
  onConversationsRead,
  onToast,
}: ChatViewProps) {
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeId, setActiveId] = useState<number | null>(initialConversationId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  const loadConversations = async () => {
    try {
      const res = await authFetch('/api/conversations');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not load conversations.');
      }
      const list: ConversationItem[] = data.conversations ?? [];
      setConversations(list);
      setActiveId((prev) => prev ?? (list[0] ? list[0].id : null));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not load conversations.', true);
    }
  };

  useEffect(() => {
    loadConversations();
  }, []);

  useEffect(() => {
    if (initialConversationId) setActiveId(initialConversationId);
  }, [initialConversationId]);

  useEffect(() => {
    if (!activeId) return;
    authFetch(`/api/conversations/${activeId}/messages`)
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || 'Unable to load messages.');
        setMessages(data.messages ?? []);
        onConversationsRead();
      })
      .catch((err) => onToast(err instanceof Error ? err.message : 'Unable to load messages.', true));
  }, [activeId]);

  useEffect(() => {
    if (!incomingMessage) return;
    if (incomingMessage.conversationId === activeId) {
      setMessages((prev) =>
        prev.some((m) => m.id === incomingMessage.id) ? prev : [...prev, incomingMessage],
      );
    }
    loadConversations();
  }, [incomingMessage]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeId || !draft.trim()) return;
    setSending(true);
    try {
      const res = await authFetch(`/api/conversations/${activeId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: draft.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setMessages((prev) =>
        prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message],
      );
      setDraft('');
      loadConversations();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Message failed.', true);
    } finally {
      setSending(false);
    }
  };

  const activeConvo = conversations.find((c) => c.id === activeId);

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-8 py-10">
      <h1 className="font-display text-3xl text-[#171614]">Messages</h1>
      <p className="text-sm text-[#5C5852] mt-1">
        Real-time conversations with buyers, sellers, and exchange partners.
      </p>

      <div className="mt-6 grid grid-cols-1 md:grid-cols-12 border border-[#E6E3DC] bg-white min-h-[540px]">
        {/* Conversation list */}
        <aside className="md:col-span-4 border-b md:border-b-0 md:border-r border-[#E6E3DC] divide-y divide-[#F0EDE6] overflow-y-auto">
          {conversations.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#5C5852]">
              No conversations yet. Click &ldquo;Chat with Seller&rdquo; on any book listing to start messaging.
            </div>
          ) : (
            conversations.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setActiveId(c.id)}
                className={`w-full text-left p-4 transition-colors ${
                  c.id === activeId ? 'bg-[#EDF4F0]' : 'hover:bg-[#FAF9F6]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[#171614] truncate">
                    {c.otherUser?.fullName ?? 'Reader'}
                  </span>
                  {c.unreadCount > 0 && (
                    <span className="font-mono text-xs font-semibold text-[#1B4332]">
                      {c.unreadCount} new
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-[#5C5852] truncate">
                  {c.lastMessage?.body ?? 'No messages yet'}
                </p>
              </button>
            ))
          )}
        </aside>

        {/* Thread */}
        <section className="md:col-span-8 flex flex-col">
          {activeConvo ? (
            <>
              <div className="p-4 border-b border-[#E6E3DC]">
                <p className="text-sm font-semibold text-[#171614]">
                  {activeConvo.otherUser?.fullName ?? 'Reader'}
                </p>
                {activeConvo.otherUser?.locationLabel && (
                  <p className="text-xs text-[#5C5852]">{activeConvo.otherUser.locationLabel}</p>
                )}
              </div>

              <div className="flex-1 p-5 space-y-3 overflow-y-auto max-h-[400px] bg-[#FAF9F6]">
                {messages.map((m) => {
                  const mine = m.senderId === currentUserId;
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[78%] px-3.5 py-2.5 text-sm ${
                          mine
                            ? 'bg-[#1B4332] text-white'
                            : 'bg-white border border-[#E6E3DC] text-[#171614]'
                        }`}
                      >
                        {m.body}
                      </div>
                      <span className="mt-1 text-[11px] text-[#5C5852] font-mono tabular-nums">
                        {new Date(m.createdAt).toLocaleTimeString('en-IN', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  );
                })}
                <div ref={endRef} />
              </div>

              <form onSubmit={sendMessage} className="p-4 border-t border-[#E6E3DC] flex gap-2">
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Write a message..."
                  className="flex-1 border border-[#E6E3DC] px-3.5 py-2.5 text-sm bg-[#FAF9F6]"
                />
                <button
                  type="submit"
                  disabled={sending || !draft.trim()}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-medium bg-[#1B4332] text-white hover:bg-[#143225] disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  Send
                </button>
              </form>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-sm text-[#5C5852] p-8">
              Select a conversation to view messages.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
