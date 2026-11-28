import { useEffect, useRef, useState, type FormEvent } from 'react';
import { systemKind, type SystemKind } from '@shared/display';
import type { ClientMessage } from '@shared/room/protocol';
import { CHAT_MAX_LENGTH } from '@shared/room/reducer';
import type { ChatMessage } from '@shared/room/types';
import { Icon, type IconName } from './Icon';

const SYSTEM_ICON: Record<SystemKind, IconName> = {
    join: 'log-in',
    leave: 'log-out',
    play: 'music',
    skip: 'skip',
    info: 'chat',
};

type Props = {
    messages: ChatMessage[];
    send: (m: ClientMessage) => void;
    /** False while the panel is hidden (phones); scrolling a hidden list does nothing. */
    active: boolean;
};

/** Room chat: message rows (consecutive lines from one rat share a header) and a compose bar. */
export function Chat({ messages, send, active }: Props) {
    const [text, setText] = useState('');
    const log = useRef<HTMLOListElement>(null);

    useEffect(() => {
        log.current?.scrollTo({ top: log.current.scrollHeight });
    }, [messages, active]);

    const submit = (e: FormEvent) => {
        e.preventDefault();

        if (text.trim()) {
            send({ type: 'chat', text });
            setText('');
        }
    };

    return (
        <section className="chatpanel" aria-label="Chat panel">
            <div className="chat-head">
                <Icon name="chat" size={18} />
                <span>Messages</span>
            </div>
            <ol className="messages" role="log" aria-label="Chat" ref={log}>
                {messages.map((m, i) => {
                    if (m.kind === 'system') {
                        return (
                            <li key={m.id} className="system">
                                <Icon name={SYSTEM_ICON[systemKind(m.text)]} size={16} />
                                <span>{m.text}</span>
                            </li>
                        );
                    }

                    const prev = messages[i - 1];
                    const same = prev?.kind === 'user' && prev.userId === m.userId;

                    return (
                        <li key={m.id} className={same ? 'user same' : 'user'}>
                            <strong className={same ? 'author sr-only' : 'author'}>{m.name}</strong>
                            <span className="sr-only">: </span>
                            <span className="text">{m.text}</span>
                        </li>
                    );
                })}
            </ol>
            <form onSubmit={submit} className="compose">
                <input
                    aria-label="Message"
                    placeholder="Squeak your mind"
                    maxLength={CHAT_MAX_LENGTH + 50}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                />
                <button type="submit">Send</button>
            </form>
        </section>
    );
}
