import { describe, expect, test } from 'vitest';
import { socketUserFrom } from '@api/room/identity';

describe('socketUserFrom', () => {
    test('decodesNameAndAvatar', () => {
        // Arrange
        const headers = new Headers({
            'x-room-user-id': '7',
            'x-room-user-name': encodeURIComponent('Zoë Ana'),
            'x-room-user-avatar': encodeURIComponent('https://i.scdn.co/a?b=1'),
        });

        // Act, Assert
        expect(socketUserFrom(headers)).toEqual({ userId: 7, name: 'Zoë Ana', avatarUrl: 'https://i.scdn.co/a?b=1' });
    });

    test('leavesAvatarOutWhenAbsent', () => {
        // Arrange
        const headers = new Headers({ 'x-room-user-id': '7', 'x-room-user-name': 'Ana' });

        // Act, Assert
        expect(socketUserFrom(headers)).toEqual({ userId: 7, name: 'Ana' });
    });
});
