import { Module } from '@nestjs/common';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { join } from 'path';
import { LiveKitGrpcController } from './microservice/live-kit.grpc.controller';
import { LiveKitGrpcService } from './microservice/live-kit.grpc.service';
import { LiveKitTokenController } from './live-kit-token.controller';
import { LiveKitWebhookController } from './live-kit-webhook.controller';
import { LiveKitGateway } from './gateway/live-kit.gateway';
import { JwtService } from '@nestjs/jwt';
import { UsersModule } from '../users/users.module';
import { CallRegistry } from './call-registry.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LiveKitRoomAuthorizer } from './live-kit-room.authorizer';
import { MeetingLink } from '../meeting-links/entities/meeting-link.entity';
import { EventAttendees } from '../events-by-user/entities/event-attendees.entity';

const liveKitClientModule = ClientsModule.register([
    {
        name: 'LIVEKIT_PACKAGE',
        transport: Transport.GRPC,
        options: {
            package: 'livekit',
            protoPath: join(process.cwd(), 'proto/live-kit.proto'),
            url: process.env.LIVE_KIT_SERVER
        },
    },
]);

@Module({
    imports: [liveKitClientModule, UsersModule, TypeOrmModule.forFeature([MeetingLink, EventAttendees])],
    controllers: [LiveKitTokenController, LiveKitGrpcController, LiveKitWebhookController],
    providers: [LiveKitGrpcService, LiveKitGateway, JwtService, CallRegistry, LiveKitRoomAuthorizer],
    exports: [LiveKitGateway, CallRegistry, liveKitClientModule],
})
export class LiveKitModule {}
