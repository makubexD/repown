// Everything this tool asks of git, in one place.
//
// Bound to a working directory rather than reading a global: every command runs
// against an explicit clone, `repown scan` walks seventeen of them in one process,
// and the pre-push hook runs inside whichever worktree git invoked it from.
//
// STRIP-ONLY TYPESCRIPT throughout this project: no parameter properties, no
// enums, no namespaces -- nothing that needs code GENERATED rather than types
// removed. That keeps every source file runnable by bare `node`, which is what
// lets the pre-push hook and the tests run without a build step standing
// between a change and its verification.
//
// `git config --get` EXITS 1 WHEN A KEY IS NOT SET. That is an answer, not a
// failure, and it is why nothing here treats a non-zero code as an error by
// itself. See the note in exec.ts.

import { existsSync, lstatSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { run, succeeded, output, lines, type ExecResult } from './exec.ts';
import { ok, err, type Result } from './result.ts';
import { positional } from './shell.ts';

export type ConfigScope = 'local' | 'global' | 'system';
/** Where a config write (or a read of one file alone) goes: a scope, or a file named outright. */
export type ConfigTarget = ConfigScope | { readonly file: string };

export interface CommitIdentity {
  readonly sha: string;
  readonly subject: string;
  readonly authorName: string;
  readonly authorEmail: string;
  readonly committerName: string;
  readonly committerEmail: string;
}

export interface ConfigEntry {
  readonly file: string;
  readonly key: string;
  readonly value: string;
}

/** What HEAD points at. An unborn branch still has a name; a detached HEAD has only a commit. */
export type CurrentBranch =
  | { readonly kind: 'branch'; readonly name: string }
  | { readonly kind: 'detached'; readonly hash: string };

export class Git {
  readonly cwd: string;

  constructor(cwd: string = process.cwd()) {
    this.cwd = cwd;
  }

  /** Every short git call. A ConfigSnapshot answers plain config reads here instead (ADR-029). */
  protected exec(args: readonly string[], input?: string): Promise<ExecResult> {
    return this.spawnGit(args, input);
  }

  /**
   * Starts the git child for exec() (execLong starts its own, for fetch and ls-remote).
   * --no-replace-objects on every call: `git replace` changes what git SHOWS for
   * an object, never what a push SENDS, so a replaced foreign commit read as the
   * clean replacement while the original was published.
   */
  protected spawnGit(args: readonly string[], input?: string): Promise<ExecResult> {
    const full = ['--no-replace-objects', ...args];
    return input === undefined
      ? run('git', full, { cwd: this.cwd })
      : run('git', full, { cwd: this.cwd, input });
  }

  // ---- location -----------------------------------------------------------

  async isRepo(): Promise<boolean> {
    return succeeded(await this.exec(['rev-parse', '--git-dir']));
  }

  /** No work tree to pin a commit identity in. A failed rev-parse is not bare. */
  async isBare(): Promise<boolean> {
    return output(await this.exec(['rev-parse', '--is-bare-repository'])) === 'true';
  }

  /** The working tree root. Asked of git so a linked worktree resolves to itself. */
  async root(): Promise<string | null> {
    return output(await this.exec(['rev-parse', '--show-toplevel']));
  }

  /**
   * `symbolic-ref` answers with the branch name even when that branch has no
   * commits yet. Detached HEAD is not a symbolic ref, so the short hash names it.
   */
  async currentBranch(): Promise<CurrentBranch | null> {
    const name = output(await this.exec(['symbolic-ref', '--short', '-q', 'HEAD']));
    if (name) return { kind: 'branch', name };
    const hash = output(await this.exec(['rev-parse', '--short', 'HEAD']));
    return hash ? { kind: 'detached', hash } : null;
  }

  /** `git --version`, or null when git cannot be run. Unreadable is not a version. */
  async version(): Promise<string | null> {
    return output(await this.exec(['--version']));
  }

  /** The tracked ref as git reports it (`origin/main`), or null when none is set. */
  async upstreamRef(): Promise<string | null> {
    return output(await this.exec(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']));
  }

  /** Remote names, in the order git lists them. */
  async remotes(): Promise<string[]> {
    return lines(await this.exec(['remote']));
  }

  /**
   * The URL `git push <remote>` uses, as the pre-push hook receives it: pushurl, then
   * pushInsteadOf and insteadOf applied by git itself (the first, when there are several).
   * The raw keys only when git can't say (an old git without `remote get-url`).
   */
  async remotePushUrl(remote: string): Promise<string | null> {
    const asked = output(await this.exec(['remote', 'get-url', '--push', '--', remote]));
    if (asked) return asked;
    return (await this.getConfig('remote.' + remote + '.pushurl')) ?? this.getConfig('remote.' + remote + '.url');
  }

  /** Every URL git pushes (`push`) or fetches with, after insteadOf/pushInsteadOf; offline. */
  async remoteUrls(remote: string, push: boolean): Promise<Result<string[]>> {
    const asked = await this.exec(['remote', 'get-url', ...(push ? ['--push'] : []), '--all', '--', remote]);
    return succeeded(asked) ? ok(lines(asked)) : err(asked.stderr.trim() || 'git remote get-url failed');
  }

  /**
   * A bare URL after git's insteadOf rewriting (`ls-remote --get-url` contacts nothing).
   * It reads fetch rules, so a pushInsteadOf on a bare push URL is not applied.
   */
  async rewrittenUrl(url: string): Promise<string | null> {
    return output(await this.exec(['ls-remote', '--get-url', '--', url]));
  }

  /**
   * The values of every key matching `pattern`, null for a key set with no value. A failed
   * read keeps no git message: one can quote a key that holds a token (`url.<base>.*`).
   */
  async configValues(pattern: string): Promise<Result<(string | null)[]>> {
    const asked = await this.exec(['config', '--get-regexp', '-z', pattern]);
    if (asked.code === 1 && !asked.stdout) return ok([]);
    if (!succeeded(asked)) return err('git config could not be read');
    return ok(asked.stdout.split('\0').filter(Boolean).map((entry) => {
      const newline = entry.indexOf('\n');
      return newline < 0 ? null : entry.slice(newline + 1);
    }));
  }

  /** Remote names, in the order git lists them. A failed read is an error, not "none". */
  async readRemotes(): Promise<Result<string[]>> {
    const listed = await this.exec(['remote']);
    if (!succeeded(listed)) return err(listed.stderr.trim() || 'git remote failed');
    return ok(lines(listed));
  }

  /** Whether any ref exists under `refs/remotes/<remote>/`. A failed read is an error, not "none". */
  /**
   * Whether any ref lies under `prefixes` but not under `excluded` (namespaces nested inside
   * them that belong to someone else). No prefix is no ref. Listing stops at one when
   * nothing is excluded.
   */
  async hasRefsUnder(prefixes: readonly string[], excluded: readonly string[] = []): Promise<Result<boolean>> {
    if (prefixes.length === 0) return ok(false);
    const count = excluded.length === 0 ? ['--count=1'] : [];
    const listed = await this.exec(['for-each-ref', ...count, '--format=%(refname)', ...prefixes]);
    if (!succeeded(listed)) return err(listed.stderr.trim() || 'git for-each-ref failed');
    return ok(lines(listed).some((ref) => !excluded.some((prefix) => ref.startsWith(prefix))));
  }

  /**
   * The directory every worktree shares -- where hooks and config actually live.
   * In a linked worktree `.git` is a FILE, so joining '.git' to the root gives a
   * path that cannot be written to. `--git-common-dir` is the only right answer.
   */
  async commonDir(): Promise<string | null> {
    return output(await this.exec(['rev-parse', '--git-common-dir']));
  }

  /**
   * The directory git will actually run hooks from: `core.hooksPath` when it is
   * set (husky and friends set it), otherwise the common dir's `hooks`. May be
   * relative to `cwd`, like commonDir(). NOT `--path-format=absolute`: that needs
   * git 2.31, and older git echoes the unknown flag back and exits 0, which
   * would turn the answer into a path nobody runs hooks from.
   */
  async hooksDir(): Promise<string | null> {
    return output(await this.exec(['rev-parse', '--git-path', 'hooks']));
  }

  // ---- config -------------------------------------------------------------

  /** argv addressed to a scope's own file, or to one file named outright: every write. */
  private scoped(target: ConfigTarget | undefined, args: readonly string[]): string[] {
    if (target === undefined) return ['config', ...args];
    return ['config', typeof target === 'string' ? `--${target}` : `--file=${target.file}`, ...args];
  }

  /**
   * A read's argv. git follows include.path only when no scope is named, unless told to:
   * without --includes a global or system read misses a value kept in a file it includes,
   * which git itself applies (ADR-030). A local read stays bare: a clone's include can name a
   * file the repository tracks, and committed content must not set the guard's own keys.
   * A file named outright is read on its own.
   */
  private reading(target: ConfigTarget | undefined, args: readonly string[]): string[] {
    const scoped = this.scoped(target, args);
    return followsIncludes(target) ? [...scoped.slice(0, 2), '--includes', ...scoped.slice(2)] : scoped;
  }

  /** The value, or null when unset. Omit `scope` to read what git would EFFECTIVELY use. */
  async getConfig(key: string, scope?: ConfigScope): Promise<string | null> {
    return output(await this.exec(this.reading(scope, ['--get', key])));
  }

  /** Effective boolean, or null when unset or not a bool. Omit `scope` for any-scope. */
  async getBoolConfig(key: string, scope?: ConfigScope): Promise<boolean | null> {
    const value = output(await this.exec(this.reading(scope, ['--type=bool', '--get', key])));
    return value === 'true' ? true : value === 'false' ? false : null;
  }

  async getAllConfig(key: string, scope?: ConfigScope): Promise<string[]> {
    return lines(await this.exec(this.reading(scope, ['--get-all', key])));
  }

  /**
   * Every value of a multi-valued key, INCLUDING empty ones.
   *
   * `getAllConfig` drops blanks, which is right for a list of owners or branches
   * and wrong here. An empty `credential.<url>.helper` is not noise: it is the
   * list reset that discards every helper configured before it, and so it is the
   * single most important line to show someone asking why their credentials
   * stopped working. Filtering it out made `repown fix` preview two values while
   * removing four, and hid the one the explanation is actually about.
   */
  async getAllConfigRaw(key: string, target?: ConfigTarget): Promise<string[]> {
    const result = await this.exec(this.reading(target, ['--get-all', key]));
    if (!succeeded(result)) return [];
    // git ends every value with LF on every platform, so a CR is part of a value: kept.
    const split = result.stdout.split('\n');
    // git terminates the last value with a newline, so a trailing empty element
    // is an artefact of splitting -- unlike any earlier one, which is a value.
    if (split[split.length - 1] === '') split.pop();
    return split;
  }

  async setConfig(key: string, value: string, scope: ConfigScope = 'local'): Promise<boolean> {
    return succeeded(await this.exec(this.scoped(scope, [key, value])));
  }

  /** Appends one more value to a multi-valued key. */
  async addConfig(key: string, value: string, target: ConfigTarget): Promise<boolean> {
    return succeeded(await this.exec(this.scoped(target, ['--add', key, value])));
  }

  /** True when the key is gone afterwards -- including when it was never set. */
  async unsetConfig(key: string, target: ConfigTarget = 'local'): Promise<boolean> {
    const result = await this.exec(this.scoped(target, ['--unset-all', key]));
    return succeeded(result) || result.code === 5; // 5 = the key did not exist
  }

  /**
   * What git would really use for `url`, honouring the credential.<pattern> rules.
   *
   * THIS IS THE ONLY CORRECT WAY TO READ A CREDENTIAL HELPER. An empty
   * `credential.<url>.helper` value is defined by gitcredentials(7) as RESETTING
   * the list, discarding every helper configured before it. Collecting entries by
   * hand and taking the last -- or worse, the first -- gets the wrong answer on
   * exactly the machine this tool exists to diagnose.
   */
  async getUrlMatch(key: string, url: string): Promise<string | null> {
    return output(await this.exec(['config', '--get-urlmatch', key, url]));
  }

  /**
   * Which FILE each matching value lives in, so a repair edits the file that holds it: with a
   * scope, an included file too, under the scope that includes it (ADR-030).
   */
  async configOrigins(pattern: string, scope?: ConfigScope): Promise<ConfigEntry[]> {
    const result = await this.exec(this.reading(scope, ['--show-origin', '-z', '--get-regexp', pattern]));
    return succeeded(result) ? parseOrigins(result.stdout) : [];
  }

  /**
   * The address a clone whose remote is `url` would commit as with none of its own: a remote
   * given for this one command makes git apply its `includeIf "hasconfig:remote.*.url:…"`
   * rules as that clone would (measured, ADR-036). Null when git has no address for it.
   * Meant for a git outside any repository: inside one, its own remotes count too.
   */
  async emailWithRemote(url: string): Promise<Result<string | null>> {
    const result = await this.spawnGit(['-c', 'remote.repown-probe.url=' + url, 'config', '--get', 'user.email']);
    if (result.code === 0) return ok(result.stdout.trim());
    return result.code === 1 && !result.timedOut ? ok(null) : err(networkReason(result));
  }

  /**
   * The home folder as git expands `~/` in a config path (measured, ADR-037), without a
   * trailing separator; null when git can't say.
   */
  async homeDir(): Promise<string | null> {
    const home = output(await this.spawnGit(['-c', 'repown.home=~/', 'config', '--type=path', '--get', 'repown.home']));
    // A home that is the root itself keeps its one separator.
    return home ? home.replace(/[\\/]+$/, '') || home.slice(0, 1) : null;
  }

  /**
   * A key's values in the global file ITSELF, not in a file it includes: what a write or an
   * unset there would touch (ADR-037). Empty when unset; an error when git can't read it.
   */
  async globalValues(key: string): Promise<Result<string[]>> {
    const result = await this.spawnGit(['config', '--global', '--get-all', key]);
    if (notSet(result)) return ok([]);
    if (!succeeded(result)) return err(networkReason(result));
    const values = result.stdout.split('\n');
    if (values[values.length - 1] === '') values.pop();
    return ok(values);
  }

  /** Removes a single-valued key from the global file itself. True only when git removed it. */
  async unsetGlobal(key: string): Promise<boolean> {
    return succeeded(await this.spawnGit(['config', '--global', '--unset', key]));
  }

  /** Every key and value one config file holds on its own, in order; an error when git can't read it. */
  async fileEntries(file: string): Promise<Result<[string, string][]>> {
    const listed = await this.spawnGit(['config', '--file=' + file, '--list', '-z']);
    if (!succeeded(listed)) return err(networkReason(listed));
    const entries = listed.stdout.split('\0').filter((entry) => entry !== '');
    return ok(entries.map((entry): [string, string] => {
      const at = entry.indexOf('\n');
      return at < 0 ? [entry, ''] : [entry.slice(0, at), entry.slice(at + 1)];
    }));
  }

  /**
   * Every value matching `pattern` in git's effective config, with the file each is in:
   * system, global and what they include, as git reads them. Run it outside any repository.
   * An error when git can't read its config: never an empty list for a config nobody saw.
   */
  async effectiveEntries(pattern: string): Promise<Result<ConfigEntry[]>> {
    const result = await this.spawnGit(['config', '--show-origin', '-z', '--get-regexp', pattern]);
    if (succeeded(result)) return ok(parseOrigins(result.stdout));
    return notSet(result) ? ok([]) : err(networkReason(result));
  }

  // ---- history ------------------------------------------------------------

  /**
   * Author and committer of every commit in `range`, which is passed to git as
   * separate arguments so a caller can use `<sha> --not --remotes=origin`. `excluded`
   * commits (and what they reach) are left out, through stdin (see excludedInput).
   */
  async identitiesIn(range: readonly string[], excluded: readonly string[] = []): Promise<Result<CommitIdentity[]>> {
    const [stdin, input] = excludedInput(excluded);
    const [log, count] = await Promise.all([
      this.exec(['log', '--no-show-signature', `--format=${IDENTITY_FORMAT}`, ...range, ...stdin], input),
      this.exec(['rev-list', '--count', ...range, ...stdin], input),
    ]);
    // An empty list would read as "no foreign commits": a failure must stay one.
    if (!succeeded(log)) return err(log.timedOut ? 'git log timed out reading the range' : log.stderr.trim() || 'git log failed');
    const commits = parseIdentities(log.stdout);
    // The author writes the subject and the name. Whatever they contain, every
    // commit in the range must come back parsed, or the answer is not trusted.
    if (!commits.ok) return commits;
    if (!succeeded(count) || Number(count.stdout.trim()) !== commits.value.length) {
      return err('could not account for every commit in the range');
    }
    return commits;
  }

  /**
   * The tagger address of every annotated tag in the chain starting at `sha`
   * (a tag may point at a tag). Empty when `sha` is not a tag at all. `git log`
   * peels tags to their commit, so this is the only place a tagger is seen.
   */
  async taggersOf(sha: string): Promise<Result<string[]>> {
    const taggers: string[] = [];
    for (let object = sha, depth = 0; depth < MAX_TAG_CHAIN; depth++) {
      const type = await this.exec(['cat-file', '-t', object]);
      // A missing starting object is the range check's to refuse; only a broken chain is ours.
      if (!succeeded(type)) return depth === 0 ? ok(taggers) : err('could not read object ' + object);
      if (type.stdout.trim() !== 'tag') return ok(taggers);
      const body = await this.exec(['cat-file', 'tag', object]);
      const next = /^object ([0-9a-f]+)$/m.exec(body.stdout)?.[1];
      if (!succeeded(body) || !next) return err('could not read tag ' + object);
      const tagger = /^tagger [^<\n]*<([^>\n]*)>/m.exec(body.stdout)?.[1];
      taggers.push(tagger ?? '');                        // no tagger line: '' never matches
      object = next;
    }
    return err('tag chain longer than ' + MAX_TAG_CHAIN + ' starting at ' + sha);
  }

  // ---- rewriting (repown reauthor only) -------------------------------------

  /** A long or networked call: its own environment and timeout. Still only exec.ts spawns. */
  private execLong(args: readonly string[], env: NodeJS.ProcessEnv, timeoutMs: number): Promise<ExecResult> {
    return run('git', ['--no-replace-objects', ...args], { cwd: this.cwd, env, timeoutMs });
  }

  /** Fetch with every prompt off: a sign-in that would ask fails instead. The reason is cleaned for display. */
  async fetchQuietly(remote: string): Promise<Result<void>> {
    const fetched = await this.execLong([...QUIET, 'fetch', '--quiet', '--no-recurse-submodules', '--', remote], await this.quietEnvHere(), NETWORK_MS);
    return succeeded(fetched) ? ok(undefined) : err(networkReason(fetched));
  }

  /**
   * A dry-run push of HEAD to a branch nobody has (network, prompts off, no pre-push hook): it
   * signs in as a push would and sends nothing. git's raw answer, for classifySignIn (ADR-031).
   * `--no-recurse-submodules` overrides push.recurseSubmodules: on-demand would run each
   * submodule's own push, and its hook, which --no-verify doesn't reach.
   */
  async signInProbe(remote: string): Promise<ExecResult> {
    const push = ['push', '--dry-run', '--no-verify', '--no-recurse-submodules', '--porcelain', ...positional(remote), 'HEAD:refs/heads/repown-sign-in-check'];
    return this.execLong([...QUIET, ...push], await this.quietEnvHere(), NETWORK_MS);
  }

  /** How many branches the remote lists (network, prompts off). */
  async remoteHeadCount(remote: string): Promise<Result<number>> {
    const listed = await this.execLong([...QUIET, 'ls-remote', '--heads', '--', remote], await this.quietEnvHere(), NETWORK_MS);
    return succeeded(listed) ? ok(lines(listed).length) : err(networkReason(listed));
  }

  /**
   * The commits the remote's branches and tags point at (network, prompts off), as the
   * remote lists them: a tag's peeled `^{}` line when there is one, else the tag itself.
   */
  async remoteTips(remote: string): Promise<Result<RemoteTips>> {
    const listed = await this.execLong([...QUIET, 'ls-remote', '--heads', '--tags', '--', remote], await this.quietEnvHere(), NETWORK_MS);
    return succeeded(listed) ? ok(parseTips(lines(listed))) : err(networkReason(listed));
  }

  /**
   * Each object as the commit it peels to here, or null when this clone has no such commit.
   * Lazy fetching is off: a partial clone must not reach the network to answer.
   */
  async localCommits(objects: readonly string[]): Promise<Result<Array<string | null>>> {
    if (objects.length === 0) return ok([]);
    const env = { ...process.env, GIT_NO_LAZY_FETCH: '1' };
    const input = objects.map((sha) => sha + '^{commit}').join('\n') + '\n';
    const checked = await run('git', ['--no-replace-objects', 'cat-file', '--batch-check=%(objectname) %(objecttype)'], { cwd: this.cwd, input, env });
    if (!succeeded(checked)) return err(checked.stderr.trim() || 'git cat-file failed');
    return ok(lines(checked).map((line) => line.endsWith(' commit') ? line.split(' ')[0]! : null));
  }

  /** Prompts off. ssh gets BatchMode only where neither the shell nor this clone names an ssh command. */
  private async quietEnvHere(): Promise<NodeJS.ProcessEnv> {
    return quietEnv(process.env, await this.getConfig('core.sshCommand') !== null);
  }

  /**
   * `git rebase <base> --exec <cmd>`, without moving other branches' refs, without folding
   * commits (autosquash), and with no hook at all: hooksPath names a directory that does not
   * exist, and `-c` reaches the --exec child too, so its `git commit` runs none either.
   */
  async rebaseExec(base: string, exec: string): Promise<Result<void>> {
    const noHooks = join(tmpdir(), 'repown-no-hooks-' + randomUUID());
    const off = ['-c', 'rebase.updateRefs=false', '-c', 'rebase.autoSquash=false', '-c', 'core.hooksPath=' + noHooks];
    const args = [...off, 'rebase', '--quiet', base, '--exec', exec];
    const rebased = await this.execLong(args, process.env, REBASE_MS);
    return succeeded(rebased) ? ok(undefined) : err(rebased.timedOut ? 'timed out' : networkReason(rebased));
  }

  async abortRebase(): Promise<boolean> {
    return succeeded(await this.exec(['rebase', '--abort']));
  }

  /** Creates `ref` at `sha`; refuses when it exists already, so nothing is overwritten. */
  async createRef(ref: string, sha: string): Promise<boolean> {
    return succeeded(await this.exec(['update-ref', ref, sha, '']));
  }

  /** Full hash of `rev`, or null when it does not resolve. */
  async revParse(rev: string): Promise<string | null> {
    return output(await this.exec(['rev-parse', '--verify', '--quiet', rev + '^{commit}']));
  }

  /** Full hash of the first parent; null for a root commit. */
  async parentOf(sha: string): Promise<string | null> {
    return output(await this.exec(['rev-parse', '--verify', '--quiet', sha + '^']));
  }

  async countIn(range: readonly string[], excluded: readonly string[] = []): Promise<Result<number>> {
    const [stdin, input] = excludedInput(excluded);
    const counted = await this.exec(['rev-list', '--count', ...range, ...stdin], input);
    const count = Number(counted.stdout.trim());
    return succeeded(counted) && Number.isInteger(count) ? ok(count) : err(counted.stderr.trim() || 'git rev-list failed');
  }

  /**
   * Tracked changes, or entries hidden with skip-worktree / assume-unchanged, that a rebase could
   * clobber, anywhere in the work tree. In a sparse checkout a skip-worktree entry whose file is
   * not on disk is what sparse-checkout left out, and a rebase keeps it out.
   */
  async hasTrackedChanges(): Promise<Result<boolean>> {
    const [status, files, sparse] = await Promise.all([
      this.exec(['status', '--porcelain', '--untracked-files=no']), this.exec(['ls-files', '-v', '-z', '--', ':/']),
      this.getBoolConfig('core.sparseCheckout'),
    ]);
    if (!succeeded(status) || !succeeded(files)) return err('git status failed');
    const hidden = files.stdout.split('\0').filter((entry) => /^([a-z]|S) /.test(entry));
    const kept = sparse === true ? hidden.filter((entry) => !this.leftOut(entry)) : hidden;
    return ok(status.stdout.trim().length > 0 || kept.length > 0);
  }

  /** An `ls-files -v` entry marked skip-worktree only (`S`) whose file is not there. */
  private leftOut(entry: string): boolean {
    if (!entry.startsWith('S ')) return false;
    try {
      lstatSync(resolve(this.cwd, entry.slice(2)));
      return false;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      return code === 'ENOENT' || code === 'ENOTDIR';
    }
  }

  /** The operation a half-finished rebase, merge, cherry-pick, revert or bisect left, or null. */
  async operationInProgress(): Promise<string | null> {
    for (const [path, name] of IN_PROGRESS) {
      const where = output(await this.exec(['rev-parse', '--git-path', path]));
      if (where && existsSync(resolve(this.cwd, where))) return name;
    }
    return null;
  }

  /** `git rev-list --left-right --count A...B`: commits only on the left, and only on the right. */
  async leftRightCount(range: string): Promise<Result<{ left: number; right: number }>> {
    const counted = await this.exec(['rev-list', '--left-right', '--count', range]);
    const [left, right] = (succeeded(counted) ? counted.stdout.trim() : '').split(/\s+/).map(Number);
    if (!succeeded(counted) || !Number.isInteger(left) || !Number.isInteger(right)) {
      return err(counted.stderr.trim() || 'git rev-list could not count ' + range);
    }
    return ok({ left: left!, right: right! });
  }

  /** Each commit in `range` (full hash) and its first parent's short hash, null for a root. */
  async firstParentsIn(range: readonly string[]): Promise<Result<Map<string, string | null>>> {
    const listed = await this.exec(['log', '--no-show-signature', '--format=%H %p', ...range]);
    if (!succeeded(listed)) return err(listed.stderr.trim() || 'git log failed');
    return ok(new Map(lines(listed).map(parentPair)));
  }

  /** Whether this clone has the commit at all -- a remote tip it never fetched is absent. */
  async hasCommit(sha: string): Promise<boolean> {
    return succeeded(await this.exec(['cat-file', '-e', sha + '^{commit}']));
  }

  /**
   * Author/committer addresses across every ref, with a count each.
   *
   * `exclude` drops commits reachable from another ref, which is how a fork gets
   * a useful answer: counting every address in a mirror of someone else's
   * project reports that project's contributors and says nothing about this
   * clone. Excluding the mirror branch leaves the commits written HERE.
   */
  async emailCounts(exclude?: string): Promise<Result<Map<string, number>>> {
    // repown reauthor's backups keep the old commits alive; they are not this clone's history.
    const all = ['--exclude=refs/repown/*', '--all'];
    const range = exclude ? [...all, '--not', exclude] : all;
    // --no-show-signature: a scanned repository's own log.showSignature + gpg.program
    // would otherwise run a program of its choosing.
    const result = await this.exec(['log', '--no-show-signature', ...range, '--format=%ae%n%ce']);
    // An empty map would read as "no identities in history": a failure stays one.
    if (!succeeded(result)) return err(result.stderr.trim() || 'git log failed');
    const counts = new Map<string, number>();
    for (const address of lines(result)) {
      counts.set(address, (counts.get(address) ?? 0) + 1);
    }
    return ok(counts);
  }
}

/** The machine's own scopes, whose includes are the user's files (ADR-030). */
export function followsIncludes(target: ConfigTarget | undefined): boolean {
  return target === 'global' || target === 'system';
}

/**
 * `--show-origin -z --get-regexp`: `<origin>\0<key>\n<value>\0` per value, a key with no
 * `=` written without the newline. NUL can't occur in a path, key or value, so a path with
 * spaces or a value with a tab or newline comes back whole. Only a `file:` origin can be
 * edited; a command-line or blob one is left out.
 */
function parseOrigins(stdout: string): ConfigEntry[] {
  const fields = stdout.split('\0');
  const entries: ConfigEntry[] = [];
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const origin = fields[index]!;
    const pair = fields[index + 1]!;
    if (!origin.startsWith('file:')) continue;
    const newline = pair.indexOf('\n');
    entries.push({ file: origin.slice('file:'.length), key: newline < 0 ? pair : pair.slice(0, newline), value: newline < 0 ? '' : pair.slice(newline + 1) });
  }
  return entries;
}

/**
 * NUL-terminated fields, subject LAST. git refuses NUL in a name or an address,
 * so nothing an author writes can shift them; the subject cannot reach past its
 * own terminator either. Records are a fixed IDENTITY_FIELDS long.
 */
const NETWORK_MS = 120_000;
const REBASE_MS = 600_000;
/** Empty askPass: git asks no helper for a password (GIT_TERMINAL_PROMPT covers the terminal). */
const QUIET = ['-c', 'core.askPass=', '-c', 'credential.interactive=false'];
const IN_PROGRESS: readonly (readonly [string, string])[] = [
  ['rebase-merge', 'rebase'], ['rebase-apply', 'rebase'], ['MERGE_HEAD', 'merge'],
  ['CHERRY_PICK_HEAD', 'cherry-pick'], ['REVERT_HEAD', 'revert'], ['BISECT_LOG', 'bisect'],
];

/**
 * The whole environment, with every way git could prompt turned off. ssh is made
 * non-interactive only where nothing names an ssh command already: GIT_SSH_COMMAND outranks
 * core.sshCommand and GIT_SSH, so setting it would replace a per-account key (`ssh -i ...`).
 */
export function quietEnv(env: NodeJS.ProcessEnv, sshConfigured: boolean): NodeJS.ProcessEnv {
  const { GIT_ASKPASS: _git, SSH_ASKPASS: _ssh, ...rest } = env;
  const ownSsh = sshConfigured || !!env['GIT_SSH_COMMAND'] || !!env['GIT_SSH'];
  const batch = ownSsh ? {} : { GIT_SSH_COMMAND: 'ssh -o BatchMode=yes' };
  return { ...rest, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', ...batch };
}

/**
 * `git config` exits 1 for "not set", and also when it could not open a file, which it says
 * on stderr (measured: `unable to access … Permission denied`). Only a silent 1 is "not set".
 */
function notSet(result: ExecResult): boolean {
  return result.code === 1 && !result.timedOut && result.stderr.trim() === '';
}

/** git's last error line, with a URL's credentials and query masked and control characters removed. */
export function networkReason(result: ExecResult): string {
  if (result.timedOut) return 'timed out';
  const last = result.stderr.trim().split('\n').filter(Boolean).at(-1) ?? 'git failed';
  return last.replace(/(\w+:\/\/)\S*@/g, '$1***@').replace(/(\w+:\/\/[^\s?]*)\?[^\s'"]*/g, '$1?***').replace(/[\x00-\x1f\x7f-\x9f]/g, '?');
}

/** `<sha> <parent> [<parent>...]`; a root has none. */
function parentPair(line: string): [string, string | null] {
  const [sha = '', first = ''] = line.trim().split(' ');
  return [sha, first || null];
}

const IDENTITY_FORMAT = '%H%x00%ae%x00%ce%x00%an%x00%cn%x00%s%x00';
const IDENTITY_FIELDS = 6;
const MAX_TAG_CHAIN = 16;
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

function parseIdentities(stdout: string): Result<CommitIdentity[]> {
  const fields = stdout.split('\0');
  const commits: CommitIdentity[] = [];
  for (let at = 0; at + IDENTITY_FIELDS <= fields.length; at += IDENTITY_FIELDS) {
    const [sha, authorEmail, committerEmail, authorName, committerName, subject] =
      fields.slice(at, at + IDENTITY_FIELDS).map((field, index) => index === 0 ? field.trim() : field);
    if (!SHA.test(sha!)) return err('unreadable commit record from git log');
    commits.push({ sha: sha!, subject: subject!, authorName: authorName!, authorEmail: authorEmail!,
      committerName: committerName!, committerEmail: committerEmail! });
  }
  return ok(commits);
}

/** What a remote's branches and tags point at: objects, not yet peeled here. */
export interface RemoteTips {
  readonly heads: readonly string[];
  readonly tags: readonly string[];
}

/** `ls-remote` lines: `<object><TAB><ref>`, any hash length; a tag's peeled line wins over the tag. */
function parseTips(listed: readonly string[]): RemoteTips {
  const heads: string[] = [];
  const tags = new Map<string, string>();
  for (const line of listed) {
    const [object, ref] = line.split(/\s+/);
    if (!object || !ref) continue;
    if (ref.startsWith('refs/heads/')) heads.push(object);
    else if (ref.endsWith('^{}')) tags.set(ref.slice(0, -3), object);
    else if (!tags.has(ref)) tags.set(ref, object);
  }
  return { heads, tags: [...tags.values()] };
}

/**
 * `--stdin` with one `^<sha>` per line: git reads each line with its own flags, so the
 * caret, not a `--not` on the command line, excludes it; and no command line is too long.
 */
function excludedInput(excluded: readonly string[]): [string[], string | undefined] {
  if (excluded.length === 0) return [[], undefined];
  return [['--stdin'], excluded.map((sha) => '^' + sha).join('\n') + '\n'];
}
