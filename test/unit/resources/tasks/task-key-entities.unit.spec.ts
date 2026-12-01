import { getMetadataArgsStorage } from 'typeorm';
import { TaskProject } from '../../../../src/resources/task-project/entities/task-project.entity';
import { TaskKeyAlias } from '../../../../src/resources/tasks/entities/task-key-alias.entity';
import { Tasks } from '../../../../src/resources/tasks/entities/task.entity';

/**
 * The entities must describe every constraint the add-project-and-task-keys
 * migration creates: TypeORM's schema builder (migration:generate, DEV
 * synchronize) drops whatever the metadata doesn't know about.
 */
describe('Project key and Task key entity metadata', () => {
    const storage = getMetadataArgsStorage();

    it('TaskProject declares the key format check', () => {
        const check = storage.checks.find((row) => row.target === TaskProject && row.name === 'CHK_taskProject_key_format');
        expect(check?.expression).toBe(`"key" ~ '^[A-Z]{2,6}$'`);
    });

    it('TaskProject declares the unique key and previous-key indexes', () => {
        const indices = storage.indices.filter((row) => row.target === TaskProject);
        expect(indices).toEqual(expect.arrayContaining([
            expect.objectContaining({ name: 'taskProject_companyId_key_uq', unique: true }),
            expect.objectContaining({
                name: 'taskProject_companyId_previousKey_uq',
                unique: true,
                where: '"previousKey" IS NOT NULL',
            }),
        ]));
    });

    it.each([
        ['task', Tasks, 'taskId', 'FK_taskKeyAlias_taskId'],
        ['project', TaskProject, 'projectId', 'FK_taskKeyAlias_projectId'],
    ])('TaskKeyAlias.%s is a cascading foreign key with the migration\'s name', (property, target, column, fkName) => {
        const relation = storage.relations.find((row) => row.target === TaskKeyAlias && row.propertyName === property);
        expect(relation?.relationType).toBe('many-to-one');
        expect((relation?.type as () => unknown)()).toBe(target);
        expect(relation?.options.onDelete).toBe('CASCADE');
        const join = storage.joinColumns.find((row) => row.target === TaskKeyAlias && row.propertyName === property);
        expect(join).toEqual(expect.objectContaining({ name: column, referencedColumnName: 'id', foreignKeyConstraintName: fkName }));
    });
});
