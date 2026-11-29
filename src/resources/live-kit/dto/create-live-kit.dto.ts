import { IsDefined, IsOptional, IsString } from 'class-validator';

export class CreateLiveKitDto {

  @IsDefined()
      roomName: string;

  // The token's identity is derived server-side from the authenticated user,
  // not this field — so it is no longer required input. Kept optional for
  // backward compatibility with clients that still send it (it is ignored).
  @IsOptional()
      participantName?: string;

  // The plaintext meeting-link token, sent by a logged-in user joining via
  // /meet/:token: holding the link is enough to join its Meeting.
  @IsOptional()
  @IsString()
      linkToken?: string;
}
