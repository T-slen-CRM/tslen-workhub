import { sanitizePostCreate, sanitizePostUpdate } from '../../../../src/resources/posts/posts-write.sanitizer';

const caller = { id: 7, companyId: 3 };

describe('post write sanitizer', () => {
    it('create keeps the content fields and forces owner, company and like counters', () => {
        const out = sanitizePostCreate({
            id: 99, userId: 1, companyId: 2, likes: 50, likesOwners: '1|2', createdAt: '2020-01-01',
            title: 't', subtitle: 's', text: 'x', image: 'i', avatar: 'a', company: { id: 2 },
        }, caller);
        expect(out).toEqual({
            title: 't', subtitle: 's', text: 'x', image: 'i', avatar: 'a',
            userId: 7, companyId: 3, likes: 0, likesOwners: '',
        });
    });

    it('update keeps only title, subtitle, text and image', () => {
        const out = sanitizePostUpdate({
            id: 99, userId: 1, companyId: 2, likes: 50, likesOwners: '1', createdAt: 'x',
            title: 't', subtitle: 's', text: 'x', image: 'i', avatar: 'a', company: { id: 2 },
        });
        expect(out).toEqual({ title: 't', subtitle: 's', text: 'x', image: 'i' });
    });

    it('update omits fields the body does not carry', () => {
        expect(sanitizePostUpdate({ text: 'x', companyId: 2 })).toEqual({ text: 'x' });
    });
});
