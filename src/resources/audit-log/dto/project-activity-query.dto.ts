import { Type } from 'class-transformer';
import { IsDate, IsInt, IsOptional } from 'class-validator';

export class ProjectActivityQueryDto {
    // Left out: the last 30 days.
    @IsOptional()
    @Type(() => Date)
    @IsDate()
        since?: Date;

    @IsOptional()
    @Type(() => Number)
    @IsInt()
        taskId?: number;
}
