import { RatLogo } from './RatLogo';

const MESSAGES: Record<string, string> = {
    denied: 'Spotify sign-in was cancelled.',
    failed: 'Sign-in failed. If it keeps failing, ask the room owner to add your Spotify account to the app.',
};

export function SignIn() {
    const reason = new URLSearchParams(location.search).get('auth');

    return (
        <main className="signin">
            <RatLogo size={112} className="hero-logo" />
            <h1>Ratos Bar</h1>
            <p>A tiny bar for rats with good taste. Grab a seat, take turns on the decks.</p>
            {reason && MESSAGES[reason] && (
                <p className="banner" role="alert">
                    {MESSAGES[reason]}
                </p>
            )}
            <a className="button primary" href="/api/auth/login">
                Sign in with Spotify
            </a>
            <p className="hint">Needs Spotify Premium and a desktop browser to listen.</p>
        </main>
    );
}
