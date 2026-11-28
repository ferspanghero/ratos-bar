import Database from 'better-sqlite3';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const migrationsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../migrations');

/** An in-memory D1 stand-in backed by SQLite, with every migration applied in order. */
export function createTestDb(): D1Database {
    const sqlite = new Database(':memory:');
    sqlite.pragma('foreign_keys = ON');
    for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
        sqlite.exec(readFileSync(path.join(migrationsDir, file), 'utf8'));
    }

    return { prepare: (sql: string) => new ShimStatement(sqlite, sql, []) } as unknown as D1Database;
}

class ShimStatement {
    constructor(
        private readonly db: Database.Database,
        private readonly sql: string,
        private readonly params: readonly unknown[],
    ) {}

    bind(...args: unknown[]): ShimStatement {
        // D1 rejects `undefined` bindings just like SQLite does; mirror that instead of coercing.
        if (args.some((a) => a === undefined)) throw new Error('D1_TYPE_ERROR: undefined binding');

        return new ShimStatement(this.db, this.sql, args);
    }

    async first<T = unknown>(column?: string): Promise<T | null> {
        const row = this.db.prepare(this.sql).get(...this.params) as Record<string, unknown> | undefined;
        if (!row) return null;
        if (column !== undefined) return (row[column] as T) ?? null;

        return row as T;
    }

    async all<T = unknown>(): Promise<{ results: T[]; success: true }> {
        return { results: this.db.prepare(this.sql).all(...this.params) as T[], success: true };
    }

    async run(): Promise<{ success: true; meta: { changes: number; last_row_id: number | bigint } }> {
        const info = this.db.prepare(this.sql).run(...this.params);

        return { success: true, meta: { changes: info.changes, last_row_id: info.lastInsertRowid } };
    }
}
