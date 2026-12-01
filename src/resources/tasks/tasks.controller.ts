import {
    Controller,
    Delete,
    Get, MaxFileSizeValidator,
    Param,
    ParseFilePipe,
    ParseIntPipe,
    Post, Query,
    UploadedFiles,
    UseInterceptors
} from '@nestjs/common';
import { TasksService } from './tasks.service';
import { Tasks } from './entities/task.entity';
import { Access, AuthOnly, TenantList } from '../../common/access/access.decorators';
import { CurrentCaller } from '../../common/access/caller.decorator';
import { Caller } from '../../common/access/access.types';
import { FilesInterceptor } from '@nestjs/platform-express';
import { FilesExtensionValidatorPipe } from '../../common/pipes/files-extension-validator.pipe';
import { diskStorage } from 'multer';
import { Request } from 'express';
import { TaskAttachments } from './entities/task-attachments.entity';
import { AuditLogService, ITaskHistoryEntry } from '../audit-log/audit-log.service';
import { TaskKeyLookup } from '@tslen-workhub/shared';

@Controller('tasks')
export class TasksController {
    constructor (
      private readonly tasksService: TasksService,
      private readonly auditLogService: AuditLogService,
    ) {}

    @Get()
    @TenantList()
    findAll (@CurrentCaller() caller: Caller): Promise<Tasks[]> {
        return this.tasksService.findAllForCaller(caller);
    }

    /**
     * The task a current or old Task key (`WEB-42`) names in the caller's
     * Company; 404 for an unknown key, another Company's or a hidden Project's.
     */
    @Get('key/:key')
    @AuthOnly()
    findByKey (@CurrentCaller() caller: Caller, @Param('key') key: string): Promise<TaskKeyLookup> {
        return this.tasksService.findByKey(key, caller);
    }

    @Get(':id')
    @Access('task', 'read')
    findOne (@CurrentCaller() caller: Caller, @Param('id', ParseIntPipe) id: number): Promise<Tasks> {
        return this.tasksService.findOneById(id, caller);
    }

    @Get(':id/history')
    @Access('task', 'read')
    getHistory (@Param('id', ParseIntPipe) id: number): Promise<ITaskHistoryEntry[]> {
        return this.auditLogService.findTaskHistory(id);
    }
    @Post('/upload-attachments')
    @AuthOnly()
    @UseInterceptors(FilesInterceptor('attachments', 10, {
        storage: diskStorage({
            destination: './upload/attachments',
            filename: (req: Request, file: Express.Multer.File, cb) => {
                const userId = req.query.userId;
                const hashedName = Math.random().toString(36).substring(2);
                const fileName = `${userId}_${Date.now()}_${hashedName}`;
                cb(null, fileName);
            }
        })
    }
    ))
    async uploadFile (
      @CurrentCaller() caller: Caller,
      @UploadedFiles(
          new ParseFilePipe({ validators: [new MaxFileSizeValidator({ maxSize: 2 * 1024 * 1024 })] }), // 2MB
          new FilesExtensionValidatorPipe()
      ) files: Array<Express.Multer.File>,
      @Query('userId', ParseIntPipe) userId: number): Promise<TaskAttachments[]> {
        return await this.tasksService.uploadFiles(caller, userId, files);
    }

    @Delete('delete-attachment/:id')
    @Access('taskAttachment', 'delete')
    deleteAttachment (@Param('id', ParseIntPipe) id: number): Promise<void> {
        return this.tasksService.deleteAttachment(id);
    }

}
