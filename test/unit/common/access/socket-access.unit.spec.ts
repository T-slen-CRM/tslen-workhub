import { CallerService } from '../../../../src/common/access/caller.service';
import { disconnectSocketsWhere, disconnectInactiveSockets } from '../../../../src/common/access/socket-access';

type FakeSocket = { data: Record<string, unknown>; disconnect: jest.Mock };

const sock = (data: Record<string, unknown>): FakeSocket => ({ data, disconnect: jest.fn() });

describe('socket-access', () => {
    describe('disconnectSocketsWhere', () => {
        it('disconnects only the sockets matching the predicate', async () => {
            const mine = sock({ callerId: 1 });
            const other = sock({ callerId: 2 });
            const server = { fetchSockets: jest.fn().mockResolvedValue([mine, other]) };

            await disconnectSocketsWhere(server as never, (data) => data.callerId === 1);

            expect(mine.disconnect).toHaveBeenCalledWith(true);
            expect(other.disconnect).not.toHaveBeenCalled();
        });
    });

    describe('disconnectInactiveSockets', () => {
        it('drops every socket of a user who is no longer an Active user, loading each user once', async () => {
            const gone1 = sock({ callerId: 1 });
            const gone2 = sock({ callerId: 1 });
            const active = sock({ callerId: 2 });
            const handshaking = sock({});
            const server = { fetchSockets: jest.fn().mockResolvedValue([gone1, gone2, active, handshaking]) };
            const callers = { load: jest.fn(async (id: number) => (id === 2 ? { id } : null)) };

            await disconnectInactiveSockets(server as never, callers as unknown as CallerService);

            expect(gone1.disconnect).toHaveBeenCalledWith(true);
            expect(gone2.disconnect).toHaveBeenCalledWith(true);
            expect(active.disconnect).not.toHaveBeenCalled();
            expect(handshaking.disconnect).not.toHaveBeenCalled();
            expect(callers.load).toHaveBeenCalledTimes(2);
        });
    });
});
