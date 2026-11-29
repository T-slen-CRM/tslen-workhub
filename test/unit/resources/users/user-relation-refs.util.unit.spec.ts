import { collectOwnedRowIds, collectUserRelationRefs } from '../../../../src/resources/users/utils/user-relation-refs.util';

describe('collectUserRelationRefs', () => {
    it('collects nothing from a profile-only update', () => {
        expect(collectUserRelationRefs({ firstName: 'Ann' })).toEqual({
            users: [], jobPositions: [], groups: [], projects: [],
        });
    });

    it('collects every relation a user row can point at', () => {
        const refs = collectUserRelationRefs({
            jobPosition: '4',
            chiefId: 2,
            mentorId: 3,
            userChiefRelations: [{ id: 1, userId: 10, chiefId: 5 }],
            userChiefRelationsByChief: [{ id: 2, userId: 6, chiefId: 10 }],
            userRelationToGroups: [{ id: 1, userId: 10, groupId: 7 }, { groupId: 8 }],
            taskProjectPermissions: [{ projectId: 9, userId: 10 }],
            jobPositionDetails: [{ id: 4, title: 'Dev' }],
        });
        expect(refs.users).toEqual([2, 3, 5, 6, 10]);
        expect(refs.jobPositions).toEqual([4]);
        expect(refs.groups).toEqual([7, 8]);
        expect(refs.projects).toEqual([9]);
    });

    it('ignores null, empty and non-numeric ids', () => {
        const refs = collectUserRelationRefs({
            jobPosition: null,
            chiefId: null,
            mentorId: '',
            userRelationToGroups: [{ groupId: null }],
            taskProjectPermissions: 'nope',
        });
        expect(refs).toEqual({ users: [], jobPositions: [], groups: [], projects: [] });
    });

    it('keeps a non-integer id so the caller rejects it', () => {
        expect(collectUserRelationRefs({ chiefId: 'abc' }).users).toEqual([NaN]);
    });

    it('reads a job position sent as a single relation object (ManyToOne)', () => {
        expect(collectUserRelationRefs({ jobPositionDetails: { id: 4 } }).jobPositions).toEqual([4]);
    });

    it('reads nested relation objects on relation rows, not only the scalar ids', () => {
        const refs = collectUserRelationRefs({
            userChiefRelations: [{ user: { id: 10 }, chief: { id: 5 } }],
            userChiefRelationsByChief: [{ user: { id: 6 }, chief: { id: 10 } }],
            userRelationToGroups: [{ user: { id: 11 }, group: { id: 7 } }],
            taskProjectPermissions: [{ user: { id: 12 }, project: { id: 9 } }],
        });
        expect(refs.users).toEqual([5, 6, 10, 11, 12]);
        expect(refs.groups).toEqual([7]);
        expect(refs.projects).toEqual([9]);
    });
});

describe('collectOwnedRowIds', () => {
    it('collects the ids of every cascaded row a user body carries', () => {
        expect(collectOwnedRowIds({
            userChiefRelations: [{ id: 1, chiefId: 5 }, { chiefId: 6 }],
            userRelationToGroups: [{ id: 2, groupId: 7 }],
            daysOff: { id: 3 },
            googlePermissions: { id: 4 },
            userProbation: [{ id: 5 }],
        })).toEqual({
            userChiefRelation: [1],
            userRelationToGroup: [2],
            daysOff: [3],
            userGooglePermission: [4],
            userProbation: [5],
        });
    });

    it('collects nothing when rows carry no id', () => {
        expect(collectOwnedRowIds({ firstName: 'Ann', userRelationToGroups: [{ groupId: 7 }] })).toEqual({
            userChiefRelation: [], userRelationToGroup: [], daysOff: [], userGooglePermission: [], userProbation: [],
        });
    });

    it('keeps a non-integer row id so the caller rejects it', () => {
        expect(collectOwnedRowIds({ daysOff: { id: 'x' } }).daysOff).toEqual([NaN]);
    });
});
