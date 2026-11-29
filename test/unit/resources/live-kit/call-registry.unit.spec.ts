import { CallRegistry } from '../../../../src/resources/live-kit/call-registry.service';

describe('CallRegistry', () => {
    let registry: CallRegistry;

    beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-11-29T10:00:00Z'));
        registry = new CallRegistry();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    describe('Call invites', () => {
        it('only the invite\'s callee can accept it, and only once', () => {
            const invite = registry.invite(1, 2);

            expect(registry.accept(invite.id, 1)).toBeNull();
            expect(registry.accept(invite.id, 3)).toBeNull();

            const call = registry.accept(invite.id, 2);
            expect(call?.roomName).toMatch(/^call-[0-9a-f-]{36}$/);
            expect(call?.participants).toEqual([1, 2]);
            expect(registry.accept(invite.id, 2)).toBeNull();
        });

        it('an invite nobody answered within 60 seconds can no longer be accepted', () => {
            const invite = registry.invite(1, 2);
            jest.advanceTimersByTime(60_001);
            expect(registry.accept(invite.id, 2)).toBeNull();
        });

        it('either participant can end a pending invite; a third user cannot', () => {
            const first = registry.invite(1, 2);
            expect(registry.end(first.id, 3)).toBeNull();
            expect(registry.end(first.id, 2)).toEqual(first);
            expect(registry.accept(first.id, 2)).toBeNull();

            const second = registry.invite(1, 2);
            expect(registry.end(second.id, 1)).toEqual(second);
        });

        it('an unknown invite id is refused', () => {
            expect(registry.accept('nope', 2)).toBeNull();
            expect(registry.end('nope', 2)).toBeNull();
        });
    });

    describe('canMint', () => {
        it('lets only the two participants mint a token, within 2 minutes of the accept', () => {
            const call = registry.accept(registry.invite(1, 2).id, 2)!;

            expect(registry.canMint(call.roomName, 1)).toBe(true);
            expect(registry.canMint(call.roomName, 2)).toBe(true);
            expect(registry.canMint(call.roomName, 3)).toBe(false);

            jest.advanceTimersByTime(120_001);
            expect(registry.canMint(call.roomName, 1)).toBe(false);
        });

        it('refuses a room it never created', () => {
            expect(registry.canMint('call-00000000-0000-0000-0000-000000000000', 1)).toBe(false);
        });
    });
});
