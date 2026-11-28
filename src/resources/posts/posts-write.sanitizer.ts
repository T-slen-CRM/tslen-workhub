/**
 * What a post create/update may persist. Everything else in the body (id,
 * userId, companyId, likes, likesOwners, createdAt, nested objects) is
 * dropped, so a client can neither re-target a post nor forge ownership.
 */
export interface PostContentFields {
    title?: string | null;
    subtitle?: string | null;
    text?: string | null;
    image?: string | null;
}

export interface SanitizedPostCreate extends PostContentFields {
    avatar?: string | null;
    userId: number;
    companyId: number;
    likes: 0;
    likesOwners: '';
}

const UPDATE_FIELDS = ['title', 'subtitle', 'text', 'image'] as const;
const CREATE_FIELDS = [...UPDATE_FIELDS, 'avatar'] as const;

function pick (body: unknown, fields: readonly string[]): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (typeof body !== 'object' || body === null) {
        return out;
    }
    for (const field of fields) {
        if ((body as Record<string, unknown>)[field] !== undefined) {
            out[field] = (body as Record<string, unknown>)[field];
        }
    }
    return out;
}

export function sanitizePostCreate (body: unknown, caller: { id: number; companyId: number }): SanitizedPostCreate {
    return {
        ...pick(body, CREATE_FIELDS),
        userId: caller.id,
        companyId: caller.companyId,
        likes: 0,
        likesOwners: '',
    };
}

export function sanitizePostUpdate (body: unknown): PostContentFields {
    return pick(body, UPDATE_FIELDS) as PostContentFields;
}
