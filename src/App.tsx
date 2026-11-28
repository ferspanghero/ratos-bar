import { useEffect, useState } from 'react';
import { Room } from './components/Room';
import { SignIn } from './components/SignIn';
import { ApiError, api, type Me } from './lib/api';

/** Shows the sign-in screen or the room, depending on the session. */
export function App() {
    // undefined while the session check runs, null when signed out.
    const [me, setMe] = useState<Me | null>();

    useEffect(() => {
        api.me()
            .then(setMe)
            .catch((error: unknown) => {
                if (!(error instanceof ApiError && error.status === 401)) {
                    console.warn('[ratos] session check failed', error);
                }

                setMe(null);
            });
    }, []);

    if (me === undefined) {
        return <p className="loading">Loading...</p>;
    }

    return me === null ? <SignIn /> : <Room me={me} onSignedOut={() => setMe(null)} />;
}
