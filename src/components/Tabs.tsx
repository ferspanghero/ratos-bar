import type { KeyboardEvent, ReactNode } from 'react';

export type TabSpec<Id extends string> = { id: Id; label: string; count?: number };

type Props<Id extends string> = {
    /** Prefix for the element ids that tie each tab to its panel. */
    name: string;
    tabs: TabSpec<Id>[];
    value: Id;
    /** `byKeyboard` is true when an arrow, Home, or End key chose the tab. */
    onChange: (id: Id, byKeyboard?: boolean) => void;
};

/** The element id of a tab's panel, for `aria-labelledby` pairing with `Tabs`. */
export const panelId = (name: string, id: string) => `${name}-panel-${id}`;
const tabId = (name: string, id: string) => `${name}-tab-${id}`;

/** Tab strip with roving focus: arrow keys, Home and End move between tabs and select them. */
export function Tabs<Id extends string>({ name, tabs, value, onChange }: Props<Id>) {
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        // Leave browser shortcuts such as Alt+Left alone.
        if (e.altKey || e.ctrlKey || e.metaKey) {
            return;
        }

        const at = tabs.findIndex((t) => t.id === value);
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        const next =
            e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? tabs.length - 1
                  : step === undefined
                    ? -1
                    : (at + step + tabs.length) % tabs.length;
        const target = tabs[next];

        if (target) {
            e.preventDefault();
            onChange(target.id, true);
            document.getElementById(tabId(name, target.id))?.focus();
        }
    };

    return (
        <div className="tabs" role="tablist" onKeyDown={onKeyDown}>
            {tabs.map((t) => (
                <button
                    key={t.id}
                    id={tabId(name, t.id)}
                    type="button"
                    role="tab"
                    aria-selected={t.id === value}
                    aria-controls={panelId(name, t.id)}
                    tabIndex={t.id === value ? 0 : -1}
                    onClick={() => onChange(t.id, false)}
                >
                    <span>{t.label}</span>
                    {t.count !== undefined && <span className="count">{t.count}</span>}
                </button>
            ))}
        </div>
    );
}

/** The panel for one tab; `hidden` keeps a visited panel mounted without showing it. */
export function TabPanel({
    name,
    id,
    hidden,
    children,
}: {
    name: string;
    id: string;
    hidden?: boolean;
    children: ReactNode;
}) {
    return (
        <div
            className="tabpanel"
            role="tabpanel"
            id={panelId(name, id)}
            aria-labelledby={tabId(name, id)}
            hidden={hidden}
        >
            {children}
        </div>
    );
}
