/**
 * Verify Recipes (run by /thoth:verify)
 *
 * A recipe records how a feature was verified, so the next change to that feature replays the
 * same steps instead of working them out again. Recipes are markdown files in
 * `.claude/skills/verify/recipes/`. The frontmatter says what a recipe proves and which code it
 * covers:
 *
 *   ---
 *   description: A viewer sends a chat message and other viewers see it in the chat panel
 *   covers:
 *     - "src/chat/**"
 *   ---
 *
 * Prints the recipes that cover this branch's changes, and the changed files no recipe covers.
 * Needs no skill-rules.json, so it works in any repository.
 *
 * Usage, from inside a repository: node <plugin>/dist/verify-recipes.mjs
 */
import { readdirSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { SKILL_RULES_PATH, VERIFY_DIR } from './project.mjs';
import { baseName, branchPoint, defaultBranch, getChangedFiles } from './changes.mjs';
import { matchesGlobPattern } from './glob.mjs';
const RECIPES = '.claude/skills/verify/recipes';
/** A scalar without its quotes or its trailing ` # comment`. */
function unquote(value) {
    const trimmed = value.trim();
    const quoted = /^(["'])(.*?)\1\s*(#.*)?$/.exec(trimmed);
    return quoted ? quoted[2] : trimmed.replace(/(^|\s+)#.*$/, '');
}
/**
 * Reads `key: value` lines, `- item` lists and indented continuation lines from a file's
 * frontmatter. Not a YAML parser: a recipe needs one string and one list, and the plugin ships
 * without dependencies.
 */
function parseFrontmatter(text) {
    const block = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(text.replace(/^\uFEFF/, ''));
    if (!block)
        return null;
    const fields = {};
    let key = '';
    for (const line of block[1].split(/\r?\n/)) {
        const pair = /^([A-Za-z][\w-]*):(.*)$/.exec(line);
        if (pair) {
            key = pair[1];
            // `>` and `|` start a block scalar; its text is on the lines below.
            const value = unquote(pair[2]).replace(/^[>|][+-]?$/, '');
            fields[key] = value || [];
            continue;
        }
        if (!key)
            continue;
        const current = fields[key];
        const item = /^\s*-\s+(.+)$/.exec(line);
        if (item && Array.isArray(current)) {
            current.push(unquote(item[1]));
        }
        else if (!/^\s+\S/.test(line)) {
            continue;
        }
        else if (typeof current === 'string') {
            // A value wrapped onto the next line.
            fields[key] = `${current} ${line.trim()}`.trim();
        }
        else if (current.length === 0) {
            fields[key] = line.trim();
        }
    }
    return fields;
}
function loadRecipes() {
    const recipes = [];
    const problems = [];
    const dir = join(VERIFY_DIR, 'recipes');
    let names = [];
    try {
        names = readdirSync(dir, { withFileTypes: true })
            .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
            .map((entry) => entry.name)
            .sort();
    }
    catch {
        // No recipes recorded yet.
    }
    for (const name of names) {
        const path = `${RECIPES}/${name}`;
        let fields;
        try {
            fields = parseFrontmatter(readFileSync(join(dir, name), 'utf-8'));
        }
        catch {
            problems.push(`${path}: can't be read`);
            continue;
        }
        if (!fields) {
            problems.push(`${path}: no frontmatter`);
            continue;
        }
        const covers = [fields.covers ?? []].flat().filter(Boolean);
        if (covers.some((pattern) => /^\[.*\]$/.test(pattern))) {
            problems.push(`${path}: write \`covers\` as a list, one \`- "pattern"\` per line`);
            continue;
        }
        if (covers.length === 0) {
            problems.push(`${path}: no \`covers\` patterns, so it never matches a change`);
            continue;
        }
        const description = typeof fields.description === 'string' ? fields.description : '';
        if (!description)
            problems.push(`${path}: no \`description\` of what it proves`);
        recipes.push({ path, description, covers });
    }
    return { recipes, problems };
}
/** `config.baseBranch`, when the repository has a skill-rules.json that sets one. */
function configuredBase() {
    try {
        const base = JSON.parse(readFileSync(SKILL_RULES_PATH, 'utf-8'))?.config?.baseBranch;
        return typeof base === 'string' && base ? base : null;
    }
    catch {
        return null;
    }
}
/** One line per directory, so a large branch stays readable: `src/polls/ (4 files)`. */
function byDirectory(paths, limit = 12) {
    const groups = new Map();
    for (const path of paths) {
        const dir = dirname(path);
        if (!groups.has(dir))
            groups.set(dir, []);
        groups.get(dir).push(path);
    }
    const lines = [...groups].map(([dir, files]) => files.length === 1 ? files[0] : `${dir}/ (${files.length} files)`);
    const extra = lines.length - limit;
    return extra > 0 ? [...lines.slice(0, limit), `(+${extra} more)`] : lines;
}
function main() {
    const baseBranch = configuredBase() ?? defaultBranch() ?? 'main';
    const { files, source } = getChangedFiles(baseBranch);
    const { recipes, problems } = loadRecipes();
    const changed = files.map((f) => f.path);
    const replay = recipes
        .map((recipe) => ({
        recipe,
        files: changed.filter((path) => recipe.covers.some((p) => matchesGlobPattern(path, p))),
    }))
        .filter((match) => match.files.length > 0);
    const covered = new Set(replay.flatMap((match) => match.files));
    const uncovered = changed.filter((path) => !covered.has(path));
    const rule = '\u2501'.repeat(65);
    const lines = ['', rule, '\u{1F9EA} VERIFY RECIPES', rule, ''];
    const base = baseName(baseBranch);
    const baseFound = branchPoint(baseBranch) !== null;
    const scope = source === 'working-tree'
        ? 'uncommitted working tree'
        : baseFound
            ? `against ${base}`
            : 'last commit and uncommitted work only';
    lines.push(`\u{1F4CA} Files changed: ${changed.length} (${scope})`);
    if (!baseFound) {
        lines.push(`\u26A0\uFE0F  Base branch "${base}" isn't in this checkout, so the whole branch can't be`, '   compared. Fetch it, or set BASE_BRANCH to the branch this one started from.');
    }
    lines.push('');
    if (replay.length > 0) {
        lines.push('\u25B6\uFE0F  REPLAY: recipes that cover these changes');
        for (const { recipe, files: matched } of replay) {
            const extra = matched.length - 3;
            lines.push(`   \u2192 ${recipe.path}`);
            if (recipe.description)
                lines.push(`      Proves: ${recipe.description}`);
            lines.push(`      Changed: ${matched.slice(0, 3).join(', ')}${extra > 0 ? ` (+${extra} more)` : ''}`, '');
        }
    }
    else if (changed.length > 0) {
        lines.push(recipes.length > 0
            ? `No recipe covers these changes (${recipes.length} recorded in ${RECIPES}/).`
            : `No recipes recorded in this repository yet (${RECIPES}/).`, '');
    }
    if (uncovered.length > 0) {
        lines.push('\u2753 NO RECIPE: changed files no recipe covers');
        for (const line of byDirectory(uncovered))
            lines.push(`   ${line}`);
        lines.push('   If they change behaviour someone can observe, verify it and record a recipe.');
        lines.push('');
    }
    if (problems.length > 0) {
        lines.push('\u26A0\uFE0F  RECIPES TO FIX');
        for (const problem of problems)
            lines.push(`   \u2192 ${problem}`);
        lines.push('');
    }
    if (changed.length === 0)
        lines.push('\u2705 No changes to verify.', '');
    lines.push(rule, '');
    process.stdout.write(lines.join('\n'));
}
main();
