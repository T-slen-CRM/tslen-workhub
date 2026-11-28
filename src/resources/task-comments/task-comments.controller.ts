import { Body, Controller, Get, ParseIntPipe, Post, Query } from '@nestjs/common';
import { TaskCommentsService } from './task-comments.service';
import { CreateTaskCommentDto } from './dto/create-task-comment.dto';
import { TaskComment } from '../tasks/entities/task-comment.entity';
import { User } from '../users/decorators/user.decorator';
import { Users } from '../users/entities/users.entity';
import { TasksService } from '../tasks/tasks.service';
import { TaskNotificationsService } from '../tasks/task-notifications.service';
import { TasksGateway, TasksEvents } from '../tasks/gateway/tasks.gateway';
import { Access } from '../../common/access/access.decorators';

@Controller('task-comments')
export class TaskCommentsController {
    constructor (
        private readonly taskCommentsService: TaskCommentsService,
        private readonly tasksService: TasksService,
        private readonly taskNotificationsService: TaskNotificationsService,
        private readonly tasksGateway: TasksGateway,
    ) {}

    @Get()
    @Access('task', 'read', { source: 'query', key: 'taskId' })
    findAll (@Query('taskId', ParseIntPipe) taskId: number): Promise<TaskComment[]> {
        return this.taskCommentsService.findByTask(taskId);
    }

    @Post()
    @Access('task', 'write', { source: 'body', key: 'taskId' })
    async create (
        @Body() createTaskCommentDto: CreateTaskCommentDto,
        @User() user: Users,
    ): Promise<TaskComment> {
        const comment = await this.taskCommentsService.create({
            taskId: createTaskCommentDto.taskId,
            content: createTaskCommentDto.content,
            userId: user.id,
        });
        const task = await this.tasksService.findOneById(createTaskCommentDto.taskId, null);
        if (task) {
            // Only sockets that can see the task get the comment: its project
            // room, or for a projectless task its creator and assignees.
            if (typeof task.projectId === 'number') {
                this.tasksGateway.broadcastToProject(task.projectId, TasksEvents.COMMENT_CREATED, comment);
            } else {
                this.tasksGateway.broadcastToTaskAudience(task, TasksEvents.COMMENT_CREATED, comment);
            }
            const recipients = await this.tasksService.collectTaskRecipients(task);
            await this.taskNotificationsService.notifyCommented(task, comment.content, user, recipients);
        }
        return comment;
    }
}
