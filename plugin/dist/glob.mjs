/**
 * Glob matching for the path patterns in skill-rules.json and verify recipes.
 */
export function matchesGlobPattern(filePath, pattern) {
    try {
        // `**/` is zero or more directories, `**` anything, `*` anything within one segment, `?` one
        // character, `{a,b}` either. Everything else is literal (e.g. Next.js `app/(marketing)/**`).
        let regexPattern = '';
        let braces = 0;
        for (let i = 0; i < pattern.length; i++) {
            const c = pattern[i];
            if (pattern.startsWith('**/', i)) {
                regexPattern += '(?:.*/)?';
                i += 2;
            }
            else if (pattern.startsWith('**', i)) {
                regexPattern += '.*';
                i += 1;
            }
            else if (c === '*')
                regexPattern += '[^/]*';
            else if (c === '?')
                regexPattern += '[^/]';
            else if (c === '{') {
                braces++;
                regexPattern += '(?:';
            }
            else if (c === '}' && braces > 0) {
                braces--;
                regexPattern += ')';
            }
            else if (c === ',' && braces > 0)
                regexPattern += '|';
            else
                regexPattern += c.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
        }
        return new RegExp(`^${regexPattern}$`).test(filePath);
    }
    catch {
        return false;
    }
}
