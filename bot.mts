// HostShip's Node egg routes non-.js files through ts-node --esm.
// Import the CommonJS bot through Node's native ESM interoperability.
import bot from './bot.js';

bot.start().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error('Could not start the Discord bot:', message);
  process.exitCode = 1;
});
