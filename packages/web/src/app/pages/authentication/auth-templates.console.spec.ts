import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

// #25 / ADR 0002: auth pages use the console auth classes (shell/_console.scss),
// not Bootstrap. A page counts as migrated only when no Bootstrap classes remain.
const BOOTSTRAP_CLASS = /^(row|card|col(-[a-z]+)?-\d+|card-body|img-fluid|alert|alert-danger|form-control|input-group|btn(-[a-z]+)?|m[trblxy]?-\d|p[trblxy]?-\d|f-w-\d+|align-items-[a-z]+|text-center)$/;

// Routed but never declared in any module, so it can't render: a dead stub, left as is.
const DEAD_STUBS = ['auth-change-password'];

function templates(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return DEAD_STUBS.includes(name) ? [] : templates(path);
    return name.endsWith('.html') ? [path] : [];
  });
}

describe('auth page templates', () => {
  const files = templates(__dirname);

  it('are found', () => {
    expect(files.length).toBeGreaterThan(4);
  });

  it.each(files)('%s has no Bootstrap classes left', (file) => {
    const classes = [...readFileSync(file, 'utf8').matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/));
    expect(classes.filter((c) => BOOTSTRAP_CLASS.test(c) && !c.startsWith('auth-'))).toEqual([]);
  });
});
