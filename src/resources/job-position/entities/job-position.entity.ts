import { Column, Entity, Index, OneToMany, PrimaryGeneratedColumn } from "typeorm";
import { Users } from '../../users/entities/users.entity';

@Index("jobPosition_companyId_idx", ["companyId"], {})
@Entity("jobPosition")
export class JobPosition {
    @PrimaryGeneratedColumn({ type: "int", name: "id" })
        id: number;

    @Column("varchar", { name: "title", nullable: true, length: 255 })
        title: string | null;

    @Column("int", { name: "companyId", nullable: true })
        companyId: number | null;

    @OneToMany(() => Users, (users) => users.jobPosition)
        users: Users[];
}

