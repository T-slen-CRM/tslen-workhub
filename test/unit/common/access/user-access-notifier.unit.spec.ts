import { Logger } from '@nestjs/common';
import { UserAccessNotifier } from '../../../../src/common/access/user-access-notifier.service';

describe('UserAccessNotifier', () => {
    afterEach(() => jest.restoreAllMocks());

    it('calls every listener with the user id', async () => {
        const notifier = new UserAccessNotifier();
        const a = jest.fn();
        const b = jest.fn(async () => undefined);
        notifier.onChange(a);
        notifier.onChange(b);
        await notifier.notify(7);
        expect(a).toHaveBeenCalledWith(7);
        expect(b).toHaveBeenCalledWith(7);
    });

    it('a failing listener is logged and does not stop the others or the caller', async () => {
        jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        const notifier = new UserAccessNotifier();
        const ok = jest.fn();
        notifier.onChange(async () => { throw new Error('boom'); });
        notifier.onChange(ok);
        await expect(notifier.notify(7)).resolves.toBeUndefined();
        expect(ok).toHaveBeenCalledWith(7);
        expect(Logger.prototype.error).toHaveBeenCalled();
    });
});
