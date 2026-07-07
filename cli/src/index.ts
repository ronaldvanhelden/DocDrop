import { parseArgs } from 'node:util';
import { pull } from './pull.js';
import { push } from './push.js';

const HELP = `docdrop — sync DocDrop notes to disk and back

Usage:
  docdrop pull <dir> [options]     download notes into <dir> as markdown files
  docdrop push <dir> [options]     upload local markdown edits back to the server

Options:
  --server <url>   DocDrop server URL          (or env DOCDROP_SERVER)
  --token <token>  Personal Access Token       (or env DOCDROP_TOKEN)
  --limit <n>      pull page size               (default 200)
  --dry-run        push: show planned changes without sending them
  --force          pull: discard un-pushed local edits instead of aborting
  -h, --help       show this help

Create a token in the DocDrop web UI (🔑 in the sidebar). Example:
  DOCDROP_TOKEN=ddp_… docdrop pull ./vault --server https://docs.example.com`;

function fail(message: string): never {
  console.error(`error: ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      server: { type: 'string' },
      token: { type: 'string' },
      limit: { type: 'string' },
      'dry-run': { type: 'boolean' },
      force: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });

  const command = positionals[0];
  if (values.help || !command) {
    console.log(HELP);
    return;
  }
  if (command !== 'pull' && command !== 'push') fail(`unknown command "${command}" (expected pull or push)`);

  const dir = positionals[1];
  if (!dir) fail(`missing <dir> — usage: docdrop ${command} <dir>`);

  const server = values.server ?? process.env.DOCDROP_SERVER;
  if (!server) fail('no server — pass --server <url> or set DOCDROP_SERVER');
  const token = values.token ?? process.env.DOCDROP_TOKEN;
  if (!token) fail('no token — pass --token <token> or set DOCDROP_TOKEN (create one in the web UI)');

  if (command === 'pull') {
    const limit = values.limit ? Number(values.limit) : undefined;
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 500)) {
      fail('--limit must be an integer between 1 and 500');
    }
    const { written, deleted } = await pull(dir, server, token, { limit, force: values.force });
    console.log(`pulled: ${written} written, ${deleted} deleted → ${dir}`);
  } else {
    const { applied, stale, skipped, planned } = await push(dir, server, token, { dryRun: values['dry-run'] });
    if (!values['dry-run'] && planned > 0) {
      console.log(`pushed: ${applied} applied, ${stale} superseded${skipped ? `, ${skipped} skipped` : ''}`);
    }
  }
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
