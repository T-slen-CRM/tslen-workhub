import { Injectable } from '@nestjs/common';
import { UsersRepository } from '../../resources/users/users.repository';
import { isUserActive } from '../../resources/users/utils/active-user-condition.util';
import { Caller } from './access.types';

@Injectable()
export class CallerService {
    constructor (private readonly usersRepository: UsersRepository) {}

    async load (userId: number): Promise<Caller | null> {
        if (!Number.isInteger(userId)) {
            return null;
        }
        const row = await this.usersRepository.findOneByCondition({
            where: { id: userId },
            select: ['id', 'role', 'companyId', 'email', 'isActive', 'lastDayInCompany'],
        } as never);
        if (!row || !isUserActive(row)) {
            return null;
        }
        return {
            id: row.id,
            role: row.role,
            companyId: row.companyId ?? null,
            email: row.email,
        };
    }
}
