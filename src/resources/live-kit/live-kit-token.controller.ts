import { Controller, Post, Body, OnModuleInit, Inject, ForbiddenException } from '@nestjs/common';
import { ClientGrpc } from '@nestjs/microservices';
import { lastValueFrom, Observable } from 'rxjs';
import { CreateLiveKitDto } from './dto/create-live-kit.dto';
import { AuthOnly } from '../../common/access/access.decorators';
import { CurrentCaller } from '../../common/access/caller.decorator';
import { Caller } from '../../common/access/access.types';
import { LiveKitRoomAuthorizer } from './live-kit-room.authorizer';

export interface LiveKitTokenMicroservice {
  LiveKitToken(data: { roomName: string; participantName: string }): Observable<{ token: string }>;
}

@Controller('api')
export class LiveKitTokenController implements OnModuleInit {
    private livekitService: LiveKitTokenMicroservice;

    constructor (
        @Inject('LIVEKIT_PACKAGE') private readonly client: ClientGrpc,
        private readonly roomAuthorizer: LiveKitRoomAuthorizer,
    ) {}

    onModuleInit () {
        this.livekitService = this.client.getService<LiveKitTokenMicroservice>('LiveKitMicroservice');
    }

  @Post('token')
  // Authenticated callers only, and only for a room LiveKitRoomAuthorizer
  // lets them into. Every refusal is the same 403 (no telling an unknown
  // room from a forbidden one).
  @AuthOnly()
    async getToken (@CurrentCaller() caller: Caller, @Body() body: CreateLiveKitDto) {
        if (!(await this.roomAuthorizer.mayJoin(caller, body.roomName, body.linkToken))) {
            throw new ForbiddenException('Forbidden');
        }
        // Identity is derived from the authenticated caller, never the body —
        // otherwise any user can mint a token impersonating anyone (e.g. the
        // CEO) for any room.
        const obs = this.livekitService.LiveKitToken({
            roomName: body.roomName,
            participantName: caller.email,
        });
        const response = await lastValueFrom(obs);
        return { token: response.token };
    }
}
