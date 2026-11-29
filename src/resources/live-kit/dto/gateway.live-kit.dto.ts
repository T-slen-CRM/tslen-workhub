import { Type } from 'class-transformer';
import { IsInt, IsUUID } from 'class-validator';

/** `incoming_call`: only who to call. The caller and their details come from the server. */
export class StartCallDto {
  @Type(() => Number)
  @IsInt()
      calleeId: number;
}

/** `call_accepted` / `call_rejected`: which Call invite is being answered. */
export class AnswerCallDto {
  @IsUUID()
      inviteId: string;
}
