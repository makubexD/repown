// Renders help from the same declarations the parser validates against, so
// help can never promise an option or a positional the parser would refuse.
//
// Side-effect free: nothing here writes output, prints go through cli.ts's own
// `out.line` calls, and nothing here is reachable except by an explicit
// `--help`/`-h`/`help` request. A command's `run()` never sees a help request --
// cli.ts intercepts it before parsing the command's own arguments.

import { GLOBAL_OPTIONS, type OptionSpec } from './args.ts';
import { isGroup, optionsOf, type Command, type CommandGroup } from './command.ts';

export function renderTopHelp(entries: ReadonlyMap<string, Command | CommandGroup>): string[] {
  return [
    ...topHeader(entries),
    ...globalOptionsHelp(),
    ...environmentHelp(),
    '  Exit codes: 0 success, 1 failure or refusal, 2 usage error,',
    '  3 not checked (doctor --online), 130 cancelled (setup, the start screen).',
    '',
  ];
}

function topHeader(entries: ReadonlyMap<string, Command | CommandGroup>): string[] {
  const lines = ['', '  repown <command> [options]', ''];
  // Wide enough for the longest name and a gap: a name as long as the column would run into its summary.
  const width = Math.max(10, ...[...entries.keys()].map((name) => name.length + 2));
  for (const [name, entry] of entries) lines.push('  ' + name.padEnd(width) + entry.summary);
  lines.push('', '  Bare `repown`, with stdin, stdout and stderr all terminals: `repown setup` in a');
  lines.push('  clone, and a start screen outside a clone or in a bare repository. With only');
  lines.push('  stdout redirected: status in a clone, and this help outside one (exit 0). With');
  lines.push('  no terminal on stdin or stderr, it is status (exit 1 outside a clone).');
  lines.push('  Run `repown help <command>` for its options.', '');
  return lines;
}

function globalOptionsHelp(): string[] {
  const lines = ['  Global options:'];
  for (const option of GLOBAL_OPTIONS) lines.push('    ' + optionHelp(option));
  lines.push('    ' + '--help, -h'.padEnd(20) + 'show help for the command', '');
  lines.push('  `repown --version` (or -v) prints the installed version.', '');
  return lines;
}

function environmentHelp(): string[] {
  return [
    '  Environment:',
    '    ' + 'REPOWN_CONFIG_DIR'.padEnd(20) + 'where the per-machine account registry lives',
    '    ' + 'NO_COLOR'.padEnd(20) + 'disable colored output when set to a non-empty value',
    '    ' + 'FORCE_COLOR'.padEnd(20) + 'colored output even when not a terminal; 0 or false turns it off (wins over NO_COLOR)',
    '    ' + 'TERM'.padEnd(20) + 'set to dumb, disables colored output (FORCE_COLOR still wins)',
    '',
  ];
}

export function renderCommandHelp(path: readonly string[], command: Command, program: string): string[] {
  const lines = ['', '  ' + usageFor(program, path, command), '', '  ' + command.summary, ''];
  if (optionsOf(command).length > 0) lines.push(...optionsHelp(command), '');
  lines.push('  Global options:', ...GLOBAL_OPTIONS.map((option) => '    ' + optionHelp(option)), '');
  if (command.examples && command.examples.length > 0) lines.push(...examplesHelp(command.examples), '');
  return lines;
}

export function renderGroupHelp(path: readonly string[], group: CommandGroup, program: string): string[] {
  const lines = ['', '  ' + program + ' ' + path.join(' ') + ' <action>', '', '  Actions:'];
  for (const [name, action] of Object.entries(group.actions)) {
    const marker = name === group.defaultAction ? '  (default)' : '';
    lines.push('    ' + name.padEnd(10) + action.summary + marker);
  }
  lines.push('', '  Run `' + program + ' help ' + path.join(' ') + ' <action>` for its options.', '');
  return lines;
}

export function renderHelpFor(path: readonly string[], entry: Command | CommandGroup, program: string): string[] {
  return isGroup(entry) ? renderGroupHelp(path, entry, program) : renderCommandHelp(path, entry, program);
}

function usageFor(program: string, path: readonly string[], command: Command): string {
  const positionals = positionalUsage(command);
  const options = optionsOf(command).map(optionUsageToken).join(' ');
  return [program, ...path, positionals, options].filter((part) => part.length > 0).join(' ');
}

function positionalUsage(command: Command): string {
  const spec = command.positionals;
  if (!spec || spec.max === 0) return '';
  const label = spec.label ?? '<arg>';
  const shown = spec.max === Infinity ? label + '...' : label;
  return spec.min === 0 ? '[' + shown + ']' : shown;
}

function optionUsageToken(option: OptionSpec): string {
  const value = option.kind === 'boolean' ? '' : ' ' + (option.choices?.join('|') ?? '<value>');
  return '[--' + option.name + value + ']';
}

function optionsHelp(command: Command): string[] {
  const lines = ['  Options:'];
  for (const option of optionsOf(command)) lines.push('    ' + optionHelp(option));
  return lines;
}

function examplesHelp(examples: readonly string[]): string[] {
  return ['  Examples:', ...examples.map((example) => '    ' + example)];
}

function optionHelp(option: OptionSpec): string {
  const value = option.kind === 'boolean' ? '' : ' <value>';
  const choices = option.choices ? ' (' + option.choices.join('|') + ')' : '';
  const fallback = option.default !== undefined && option.default !== '' ? '  [default: ' + option.default + ']' : '';
  const head = '--' + option.name + value;
  // A name too long for the column still gets a gap before its help.
  return (head.length >= 20 ? head + '  ' : head.padEnd(20)) + option.help + choices + fallback;
}
