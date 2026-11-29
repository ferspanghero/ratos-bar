import { describe, expect, test } from 'vitest';
import { safeAvatarUrl } from '@api/avatar';

describe('safeAvatarUrl', () => {
    test.each([
        ['https://i.scdn.co/image/abc', true],
        ['https://scdn.co/x', true],
        ['https://platform-lookaside.fbsbx.com/p.jpg', true],
        ['http://i.scdn.co/image/abc', false],
        ['https://user@i.scdn.co/x', false],
        ['https://i.scdn.co:8443/x', false],
        ['https://evil.example/x.png', false],
        ['https://scdn.co.evil.example/x.png', false],
        ['https://notscdn.co/x', false],
        ['javascript:alert(1)', false],
        ['not a url', false],
        [`https://i.scdn.co/${'a'.repeat(600)}`, false],
        [42, false],
        [undefined, false],
    ])('%j is accepted: %s', (input, accepted) => {
        // Act, Assert
        expect(safeAvatarUrl(input)).toBe(accepted ? input : undefined);
    });
});
