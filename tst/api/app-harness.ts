import { randomBytes } from 'node:crypto';
import type { Hono } from 'hono';
import { signToken } from '@api/crypto';
import type { AppEnv, Bindings } from '@api/types';
import { createTestDb } from './testdb';

export const ORIGIN = 'http://127.0.0.1:5173';

/** Stands in for the ROOM Durable Object namespace, recording what the Worker forwards. */
export class FakeRoomNamespace {
    readonly names: string[] = [];
    readonly requests: { url: string; headers: Headers; json(): Promise<unknown> }[] = [];
    respond: () => Response | Promise<Response> = () => new Response(null, { status: 204 });

    idFromName(name: string): unknown {
        this.names.push(name);

        return { name };
    }

    get(): { fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> } {
        return {
            fetch: async (input, init) => {
                const req = new Request(input, init);
                this.requests.push(req.clone());

                return this.respond();
            },
        };
    }
}

export type TestEnv = Bindings & { ROOM: FakeRoomNamespace & DurableObjectNamespace };

export function makeEnv(overrides: Partial<Bindings> = {}): TestEnv {
    return {
        DB: createTestDb(),
        ROOM: new FakeRoomNamespace() as FakeRoomNamespace & DurableObjectNamespace,
        SPOTIFY_CLIENT_ID: 'cid',
        SPOTIFY_CLIENT_SECRET: 'csecret',
        SPOTIFY_REDIRECT_URI: `${ORIGIN}/api/auth/callback`,
        SESSION_SECRET: 'test-session-secret-0123456789abcdef',
        TOKEN_ENC_KEY: randomBytes(32).toString('base64'),
        DEPLOYMENT_STAGE: 'TEST',
        ...overrides,
    } as TestEnv;
}

/** The `name=value` pair of a cookie set by a response, or undefined. */
export function setCookie(res: Response, name: string): string | undefined {
    const header = res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`));

    return header?.split(';')[0];
}

/** Signs in through the TEST-stage login route and returns the session cookie pair. */
export async function signIn(app: Hono<AppEnv>, env: TestEnv, name = 'Ana'): Promise<string> {
    const res = await app.request(
        '/api/test/login',
        { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ name }) },
        env,
    );

    if (res.status !== 204) throw new Error(`test login failed: ${res.status}`);

    return setCookie(res, 'rb_session') as string;
}

export async function errorCode(res: Response): Promise<string | undefined> {
    const body = (await res.json()) as { error?: { code?: string } };

    return body.error?.code;
}

/** A session cookie pair for an existing user, signed like the app signs them. */
export async function sessionCookie(env: TestEnv, uid: number, exp: number, sv = 0): Promise<string> {
    return `rb_session=${await signToken({ typ: 'session', uid, sv, exp }, env.SESSION_SECRET)}`;
}
