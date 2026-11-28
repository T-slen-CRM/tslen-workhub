import { IsNumber, IsOptional, IsString } from 'class-validator';

/**
 * Only title, subtitle, text, image and avatar are persisted on create.
 * The rest is accepted for older clients but ignored: owner, company and
 * like counters come from the caller (see posts-write.sanitizer.ts).
 */
export class CreatePostDto {
    @IsOptional()
    @IsNumber()
        userId?: number;

    @IsOptional()
    @IsNumber()
        companyId?: number;

    @IsString()
        title: string;

    @IsOptional()
        subtitle: string;

    @IsOptional()
    @IsString()
        createdAt?: Date;

    @IsOptional()
    @IsString()
        text: string | null;

    @IsOptional()
    @IsNumber()
        likes?: number;

    @IsOptional()
        image: string;

    @IsOptional()
    @IsString()
        likesOwners?: string;

    @IsOptional()
    @IsString()
        avatar: string;

    @IsOptional()
    @IsNumber()
        id?: number;
}
