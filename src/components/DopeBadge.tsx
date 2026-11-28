import { Icon } from './Icon';

/** Small thumbs-up marker on an avatar: this rat liked the current track. */
export function DopeBadge() {
    return (
        <span className="dope-badge" title="Gave this track a thumbs up">
            <Icon name="thumbs-up" size={12} />
        </span>
    );
}
