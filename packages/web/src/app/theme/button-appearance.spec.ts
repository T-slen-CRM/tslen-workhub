import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

// A <button> carrying both `mat-button` and a specific appearance
// (`mat-raised-button`, ...) renders as whichever directive Material picks,
// which under M3 was the plain text style: dialog Save buttons lost their
// fill and disappeared in dark mode. One appearance attribute per button or link.
const APPEARANCE = /(?<![-\w])mat-(raised|stroked|flat)-button(?![-\w])/;
const PLAIN = /(?<![-\w])mat-button(?![-\w])/;
// Opening <button>/<a> tags; quoted attribute values may contain '>'
// (e.g. [disabled]="count > 0"), so skip over them instead of stopping.
const TAG = /<(?:button|a)\b(?:[^>"']|"[^"]*"|'[^']*')*>/g;

function templates(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return templates(path);
    return name.endsWith('.html') ? [path] : [];
  });
}

describe('button appearance attributes', () => {
  const files = templates(join(__dirname, '..'));

  it('finds the app templates', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it('sees links and tags with ">" inside a binding', () => {
    const sample = '<a mat-button mat-raised-button routerLink="/x">x</a>'
      + '<button [disabled]="n > 0" mat-button mat-stroked-button>y</button>';
    const tags = [...sample.matchAll(TAG)].map((m) => m[0]);

    expect(tags.filter((tag) => APPEARANCE.test(tag) && PLAIN.test(tag))).toHaveLength(2);
  });

  it('never combine mat-button with a specific appearance', () => {
    const offenders = files.flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(TAG)]
        .map((m) => m[0])
        .filter((tag) => APPEARANCE.test(tag) && PLAIN.test(tag))
        .map((tag) => `${file}: ${tag.replace(/\s+/g, ' ')}`),
    );
    expect(offenders).toEqual([]);
  });
});
