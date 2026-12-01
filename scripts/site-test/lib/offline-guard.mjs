// Preload for a child process (`node --import`) that must work without the network and without
// git. Every attempt to open a TCP connection, to call `fetch` or to start git fails, and is
// appended to the file that OFFLINE_GUARD_LOG names: a caller that catches the error and goes on
// is seen too.
import childProcess from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';

const log = process.env.OFFLINE_GUARD_LOG;

/** @param {string} attempt @returns {never} */
function refuse(attempt) {
  if (log) appendFileSync(log, `${attempt}\n`);
  throw new Error(`offline guard: ${attempt}`);
}

net.Socket.prototype.connect = () => refuse('network connection');
globalThis.fetch = async (input) => refuse(`fetch ${input instanceof Request ? input.url : input}`);

/** A command line that runs git: the program itself, or `git` as a word of a shell command. */
const GIT = /(?:^|[\s;&|\\/"'])git(?:\.exe|\.cmd)?(?:["'\s]|$)/i;

for (const name of /** @type {const} */ (['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync'])) {
  const original = /** @type {Function} */ (childProcess[name]);
  Object.assign(childProcess, {
    [name]: (/** @type {unknown[]} */ ...args) => {
      if (GIT.test(String(args[0]))) refuse(`git: ${String(args[0])}`);
      return original(...args);
    },
  });
}
syncBuiltinESMExports();
