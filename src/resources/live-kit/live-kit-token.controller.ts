import { Controller, Post, Body, OnModuleInit, Inject } from '@nestjs/common';
import { ClientGrpc } from '@nestjs/microservices';
import { lastValueFrom, Observable } from 'rxjs';
import { CreateLiveKitDto } from './dto/create-live-kit.dto';
import { User } from '../users/decorators/user.decorator';
import { Users } from '../users/entities/users.entity';
import { AuthOnly } from '../../common/access/access.decorators';

export interface LiveKitTokenMicroservice {
  LiveKitToken(data: { roomName: string; participantName: string }): Observable<{ token: string }>;
}

@Controller('api')
export class LiveKitTokenController implements OnModuleInit {
    private livekitService: LiveKitTokenMicroservice;

    constructor (@Inject('LIVEKIT_PACKAGE') private readonly client: ClientGrpc) {}

    onModuleInit () {
        this.livekitService = this.client.getService<LiveKitTokenMicroservice>('LiveKitMicroservice');
    }

  @Post('token')
  // TODO(Plan 4): room authorization. Until then any authenticated caller may
  // ask for a token to any room; identity already comes from the caller.
  @AuthOnly()
    async getToken (@User() user: Users, @Body() body: CreateLiveKitDto) {
        // Identity is derived from the authenticated caller, never the body —
        // otherwise any user can mint a token impersonating anyone (e.g. the
        // CEO) for any room. Room-level authorization is a separate follow-up.
        const obs = this.livekitService.LiveKitToken({
            roomName: body.roomName,
            participantName: user.email,
        });
        const response = await lastValueFrom(obs);
        return { token: response.token };
    }
}
