import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { chatSegments, completeMention, mentionMatches, mentionQuery, toneOf } from '@shared/display';
import type { ClientMessage } from '@shared/room/protocol';
import { CHAT_MAX_LENGTH } from '@shared/room/reducer';
import type { ChatMessage, ChatQuote, SystemKind } from '@shared/room/types';
import { Avatar } from './Avatar';
import { Icon, type IconName } from './Icon';

const SYSTEM_ICON: Record<SystemKind, IconName> = {
    join: 'log-in',
    leave: 'log-out',
    play: 'music',
    skip: 'skip',
    info: 'chat',
};

/** How far from the bottom, in pixels, still counts as reading the latest line. */
const FOLLOW_SLACK_PX = 48;

/** Longest text the compose box accepts; the server still enforces the real limit. */
const MAX_INPUT = CHAT_MAX_LENGTH + 50;

type Props = {
    messages: ChatMessage[];
    send: (m: ClientMessage) => void;
    /** Profile photos by user id; authors without one get an initial. */
    avatars: Map<number, string>;
    /** Names of the rats in the room, offered when typing `@`. */
    names: string[];
    /** The signed-in rat's name; lines that mention it are highlighted. */
    myName: string;
    /** False while the panel is hidden (phones); scrolling a hidden list does nothing. */
    active: boolean;
};

/** Room chat: message rows (consecutive lines from one rat share a header) and a compose bar. */
export function Chat({ messages, send, avatars, names, myName, active }: Props) {
    const [text, setText] = useState('');
    const [replyTo, setReplyTo] = useState<ChatMessage>();
    const query = mentionQuery(text);
    // Right after a name is completed ("@Ana "), stop offering it again.
    const completed =
        query !== undefined &&
        query.endsWith(' ') &&
        names.some((n) => n.toLowerCase() === query.trimEnd().toLowerCase());
    const suggestions = query === undefined || completed ? [] : mentionMatches(query, names);
    const parts = useMemo(() => messages.map((m) => chatSegments(m.text, names)), [messages, names]);
    const complete = (name: string) => {
        const next = completeMention(text, name);

        if (next.length <= MAX_INPUT) {
            setText(next);
        }
    };
    const log = useRef<HTMLOListElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    // Follow new lines only while the reader is already at the bottom; reading older lines stays put.
    const following = useRef(true);

    useEffect(() => {
        // Coming back to the panel (phones hide it) starts at the latest line.
        if (active) {
            following.current = true;
        }
    }, [active]);

    useEffect(() => {
        if (following.current) {
            log.current?.scrollTo({ top: log.current.scrollHeight });
        }
    }, [messages, active]);

    const onScroll = () => {
        const el = log.current;

        if (el) {
            following.current = el.scrollHeight - el.scrollTop - el.clientHeight <= FOLLOW_SLACK_PX;
        }
    };

    const submit = (e: FormEvent) => {
        e.preventDefault();

        if (text.trim()) {
            send({ type: 'chat', text, ...(replyTo && { quoteId: replyTo.id }) });
            setText('');
            setReplyTo(undefined);
            following.current = true;
        }
    };

    return (
        <section className="chatpanel" aria-label="Chat panel">
            <div className="chat-head">
                <Icon name="chat" size={18} />
                <span>Messages</span>
            </div>
            <ol className="messages" role="log" aria-label="Chat" ref={log} onScroll={onScroll}>
                {messages.map((m, i) => {
                    if (m.kind === 'system') {
                        return (
                            <li key={m.id} className="system">
                                <Icon name={SYSTEM_ICON[m.sysKind ?? 'info']} size={16} />
                                <span>{m.text}</span>
                            </li>
                        );
                    }

                    const prev = messages[i - 1];
                    const same = prev?.kind === 'user' && prev.userId === m.userId;
                    const mentioned =
                        m.name !== myName &&
                        (parts[i] ?? []).some(
                            (p) => p.type === 'mention' && p.name.toLowerCase() === myName.toLowerCase(),
                        );

                    return (
                        <li key={m.id} className={`${same ? 'user same' : 'user'}${mentioned ? ' mentioned' : ''}`}>
                            {!same && (
                                <Avatar
                                    name={m.name ?? ''}
                                    url={avatars.get(m.userId ?? 0)}
                                    userId={m.userId ?? 0}
                                    size={28}
                                />
                            )}
                            <strong
                                className={same ? 'author sr-only' : 'author'}
                                style={same ? undefined : { color: toneOf(m.userId ?? 0) }}
                            >
                                {m.name}
                            </strong>
                            <span className="sr-only">: </span>
                            {m.quote && <Quote quote={m.quote} />}
                            <span className="text">
                                {(parts[i] ?? []).map((part, k) => {
                                    if (part.type === 'link') {
                                        return (
                                            <a key={k} href={part.href} target="_blank" rel="noopener noreferrer">
                                                {part.text}
                                            </a>
                                        );
                                    }

                                    return part.type === 'mention' ? (
                                        <mark key={k} className="mention">
                                            {part.text}
                                        </mark>
                                    ) : (
                                        part.text
                                    );
                                })}
                            </span>
                            <button
                                type="button"
                                className="reply"
                                aria-label={`Reply to ${m.name}`}
                                title="Reply"
                                onClick={() => {
                                    setReplyTo(m);
                                    inputRef.current?.focus();
                                }}
                            >
                                <Icon name="reply" size={14} />
                            </button>
                        </li>
                    );
                })}
            </ol>
            {replyTo && (
                <div className="quotebar">
                    <span>
                        Replying to <strong>{replyTo.name}</strong>
                    </span>
                    <button type="button" aria-label="Cancel reply" onClick={() => setReplyTo(undefined)}>
                        <Icon name="x" size={14} />
                    </button>
                </div>
            )}
            {suggestions.length > 0 && (
                <ul className="mention-list" aria-label="Mention a rat">
                    {suggestions.map((name) => (
                        <li key={name}>
                            <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                    complete(name);
                                    inputRef.current?.focus();
                                }}
                            >
                                @{name}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            <form onSubmit={submit} className="compose">
                <input
                    ref={inputRef}
                    aria-label="Message"
                    placeholder="Squeak your mind"
                    maxLength={MAX_INPUT}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                        const first = suggestions[0];

                        if (e.key === 'Tab' && first && query && !e.shiftKey) {
                            e.preventDefault();
                            complete(first);
                        }
                    }}
                />
                <button type="submit">
                    <span>Send</span>
                </button>
            </form>
        </section>
    );
}

/** The line a reply answers, shown above the reply's own text. */
function Quote({ quote }: { quote: ChatQuote }) {
    return (
        <blockquote className="quote">
            <strong>{quote.name}</strong> {quote.text}
        </blockquote>
    );
}
