import { ForbiddenException } from '@nestjs/common';
import { ClientGrpc } from '@nestjs/microservices';
import { of } from 'rxjs';
import { Role } from '@tslen-workhub/shared';
import { LiveKitTokenController } from '../../../../src/resources/live-kit/live-kit-token.controller';
import { CreateLiveKitDto } from '../../../../src/resources/live-kit/dto/create-live-kit.dto';
import { LiveKitRoomAuthorizer } from '../../../../src/resources/live-kit/live-kit-room.authorizer';
import { Caller } from '../../../../src/common/access/access.types';

describe('LiveKitTokenController', () => {
    const caller: Caller = { id: 4, role: Role.User, companyId: 1, email: 'victim@example.com' };
    let liveKitToken: jest.Mock;
    let authorizer: { mayJoin: jest.Mock };
    let controller: LiveKitTokenController;

    beforeEach(() => {
        liveKitToken = jest.fn().mockReturnValue(of({ token: 'tok-123' }));
        authorizer = { mayJoin: jest.fn().mockResolvedValue(true) };
        const client = { getService: () => ({ LiveKitToken: liveKitToken }) } as unknown as ClientGrpc;
        controller = new LiveKitTokenController(client, authorizer as unknown as LiveKitRoomAuthorizer);
        controller.onModuleInit();
    });

    it('mints a token with identity from the caller, ignoring body.participantName', async () => {
        const body = { roomName: 'meeting-x', participantName: 'someone-else@example.com (CEO)' } as CreateLiveKitDto;

        const result = await controller.getToken(caller, body);

        expect(liveKitToken).toHaveBeenCalledWith({ roomName: 'meeting-x', participantName: 'victim@example.com' });
        expect(result).toEqual({ token: 'tok-123' });
    });

    it('asks the room authorizer, passing the link token through', async () => {
        await controller.getToken(caller, { roomName: 'meeting-x', linkToken: 'secret' } as CreateLiveKitDto);
        expect(authorizer.mayJoin).toHaveBeenCalledWith(caller, 'meeting-x', 'secret');
    });

    it('refuses with 403 and mints nothing when the caller may not join the room', async () => {
        authorizer.mayJoin.mockResolvedValue(false);
        await expect(controller.getToken(caller, { roomName: 'admin-private-standup' } as CreateLiveKitDto))
            .rejects.toBeInstanceOf(ForbiddenException);
        expect(liveKitToken).not.toHaveBeenCalled();
    });
});
