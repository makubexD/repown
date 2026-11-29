// Shared by the new-clones tests: the rule's path is `~/…`, so each test gets a home folder
// of its own, and never touches the real one.

/** Points git's home (`~/`) at `home` for this process; returns what puts it back. */
export function ownHome(home: string): () => void {
  const saved = { HOME: process.env['HOME'], USERPROFILE: process.env['USERPROFILE'] };
  process.env['HOME'] = home;
  process.env['USERPROFILE'] = home;
  return () => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
}
