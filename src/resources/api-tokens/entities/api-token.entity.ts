import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { ApiTokenScope } from '@tslen-workhub/shared';
import { Users } from '../../users/entities/users.entity';

@Index('apiTokens_users_id_fk', ['userId'], {})
@Entity('apiTokens')
export class ApiToken {
    @PrimaryGeneratedColumn({ type: 'int', name: 'id' })
        id: number;

    @Column('varchar', { name: 'token', length: 64, unique: true })
        token: string;

    @Column('int', { name: 'userId' })
        userId: number;

    @Column('varchar', { name: 'name', length: 250 })
        name: string;

    @CreateDateColumn({ name: 'createdAt' })
        createdAt: Date;

    @Column('timestamp', { name: 'lastUsedAt', nullable: true })
        lastUsedAt: Date | null;

    // Tokens made before scopes existed are read-write (the column default).
    @Column('varchar', { name: 'scope', length: 20, default: ApiTokenScope.ReadWrite })
        scope: ApiTokenScope;

    @Column('timestamp', { name: 'expiresAt', nullable: true })
        expiresAt: Date | null;

    // Revoked tokens stay in the table, because history names them (ADR 0004).
    @Column('timestamp', { name: 'revokedAt', nullable: true })
        revokedAt: Date | null;

    @ManyToOne(() => Users, { eager: true })
    @JoinColumn([{ name: 'userId', referencedColumnName: 'id' }])
        user: Users;
}
