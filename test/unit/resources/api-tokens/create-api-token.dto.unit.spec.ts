import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { ApiTokenScope } from '@tslen-workhub/shared';
import { CreateApiTokenDto } from '../../../../src/resources/api-tokens/dto/create-api-token.dto';

describe('CreateApiTokenDto', () => {
    async function errorProps (payload: Record<string, unknown>): Promise<string[]> {
        const errors = await validate(plainToInstance(CreateApiTokenDto, payload));
        return errors.map((e) => e.property);
    }

    it('accepts just a name (read-write, no expiry)', async () => {
        expect(await errorProps({ name: 'CI' })).toEqual([]);
    });

    it.each([30, 90, 365])('accepts an expiry of %i days', async (expiresInDays) => {
        expect(await errorProps({ name: 'CI', scope: ApiTokenScope.ReadOnly, expiresInDays })).toEqual([]);
    });

    it('accepts no expiry given as null', async () => {
        expect(await errorProps({ name: 'CI', expiresInDays: null })).toEqual([]);
    });

    it('rejects an unknown scope', async () => {
        expect(await errorProps({ name: 'CI', scope: 'admin' })).toContain('scope');
    });

    it('rejects an expiry the form does not offer', async () => {
        expect(await errorProps({ name: 'CI', expiresInDays: 7 })).toContain('expiresInDays');
    });

    it('rejects an empty name', async () => {
        expect(await errorProps({ name: '' })).toContain('name');
    });
});
