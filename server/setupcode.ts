import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SetupCodeMode } from '../shared/types.ts';

/** SETUP_CODE: `auto`, `off`, or the code itself. Keywords ignore case. */
export type SetupCodeSetting = { mode: 'auto' } | { mode: 'off' } | { mode: 'custom'; code: string };

export const MIN_SETUP_CODE = 8;

export function parseSetupCode(raw: string): SetupCodeSetting {
    const value = raw.trim();
    const keyword = value.toLowerCase();
    if (keyword === 'auto' || keyword === 'off') return { mode: keyword };
    if (value.length < MIN_SETUP_CODE) {
        throw new Error(`SETUP_CODE must be "auto", "off" or a code of at least ${MIN_SETUP_CODE} characters`);
    }
    return { mode: 'custom', code: value };
}

export const SETUP_CODE_FILE = 'setup-code.txt';

// No 0/O, 1/I/L: easy to read from a log and type on a phone.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LETTERS = 12; // about 59 bits; guessing is also slowed down per client

function generate(): string {
    const chars = [...randomBytes(LETTERS)].map(b => ALPHABET[b % ALPHABET.length]).join('');
    return chars.match(/.{4}/g)!.join('-');
}

/** Generated codes are compared without dashes, spaces and case: `abcd efgh` = `ABCD-EFGH`. */
const normalizeGenerated = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const digest = (s: string) => createHash('sha256').update(s).digest();

/**
 * The code needed to create the first administrator. With `auto` it is generated once and kept in
 * DATA_ROOT/setup-code.txt (so a restart shows the same code), and the file is deleted once an
 * administrator exists.
 */
export class SetupCode {
    readonly mode: SetupCodeMode;
    private readonly file: string;
    private code: string | null;

    constructor(setting: SetupCodeSetting, dataRoot: string) {
        this.mode = setting.mode;
        this.file = join(dataRoot, SETUP_CODE_FILE);
        this.code = setting.mode === 'custom' ? setting.code : null;
    }

    /** The generated code, created if needed (`auto` only). Call while no administrator exists. */
    generated(): string | null {
        if (this.mode !== 'auto') return null;
        if (this.code) return this.code;
        let code = '';
        try {
            code = readFileSync(this.file, 'utf8').trim();
        } catch {}
        if (normalizeGenerated(code).length !== LETTERS) {
            code = generate();
            writeFileSync(this.file, code + '\n');
        }
        this.code = code;
        return code;
    }

    get filePath() {
        return this.file;
    }

    matches(input: unknown): boolean {
        if (this.mode === 'off') return true;
        if (typeof input !== 'string') return false;
        const expected = this.mode === 'auto' ? this.generated()! : this.code!;
        const [a, b] = this.mode === 'auto'
            ? [normalizeGenerated(input), normalizeGenerated(expected)]
            : [input.trim(), expected];
        return timingSafeEqual(digest(a), digest(b));
    }

    /** An administrator exists: the generated code is no longer needed. */
    discard() {
        rmSync(this.file, { force: true });
    }
}
