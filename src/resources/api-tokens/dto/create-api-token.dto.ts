import { IsEnum, IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { API_TOKEN_EXPIRY_DAYS, ApiTokenExpiryDays, ApiTokenScope } from '@tslen-workhub/shared';

export class CreateApiTokenDto {
    @IsString()
    @IsNotEmpty()
        name: string;

    // Left out: read-write, which is what every token was before scopes.
    @IsOptional()
    @IsEnum(ApiTokenScope)
        scope?: ApiTokenScope;

    // Left out or null: the token never expires.
    @IsOptional()
    @IsIn(API_TOKEN_EXPIRY_DAYS)
        expiresInDays?: ApiTokenExpiryDays | null;
}
