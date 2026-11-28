import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export const CurrentCaller = createParamDecorator(
    (_data: unknown, ctx: ExecutionContext) => {
        if (ctx.getType() === 'ws') {
            return ctx.switchToWs().getClient().data?.caller;
        }
        return ctx.switchToHttp().getRequest().caller;
    },
);

/** The owner/access info the access guard resolved for this request (see AccessGuard). */
export const AccessOwner = createParamDecorator(
    (_data: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().accessOwner,
);
