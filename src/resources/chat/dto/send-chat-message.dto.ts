import { IsNotEmpty, IsString } from 'class-validator';

/** What a client may send with `sendMessage`: only the text. The room and the sender come from the socket. */
export class SendChatMessageDto {
    @IsString()
    @IsNotEmpty()
        content: string;
}
