// HostShip's Node egg routes non-.js files through ts-node --esm.
// This ESM shim hands control to the JavaScript bot implementation.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const bot = require('./bot.js') as { start: () => Promise<void> };
bot.start().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error('Could not start the Discord bot:', message);
  process.exitCode = 1;
});
