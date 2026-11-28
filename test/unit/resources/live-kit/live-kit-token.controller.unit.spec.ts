import { LiveKitTokenController } from '../../../../src/resources/live-kit/live-kit-token.controller';
import { Users } from '../../../../src/resources/users/entities/users.entity';
import { CreateLiveKitDto } from '../../../../src/resources/live-kit/dto/create-live-kit.dto';
import { ClientGrpc } from '@nestjs/microservices';
import { of } from 'rxjs';

describe('LiveKitTokenController', () => {
    it('mints a token with identity from the authenticated user, ignoring body.participantName', async () => {
        const liveKitToken = jest.fn().mockReturnValue(of({ token: 'tok-123' }));
        const client = { getService: () => ({ LiveKitToken: liveKitToken }) } as unknown as ClientGrpc;
        const controller = new LiveKitTokenController(client);
        controller.onModuleInit();

        const user = { email: 'victim@local.test' } as Users;
        const body = { roomName: 'admin-private-standup', participantName: 'hunter@local.test (CEO)' } as CreateLiveKitDto;

        const result = await controller.getToken(user, body);

        // The spoofed participantName from the body is ignored; identity is the caller's.
        expect(liveKitToken).toHaveBeenCalledWith({
            roomName: 'admin-private-standup',
            participantName: 'victim@local.test',
        });
        expect(result).toEqual({ token: 'tok-123' });
    });
});
