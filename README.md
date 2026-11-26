# Luraph deobfuscator + Discord bot

A consolidated Luraph v14/v15 Lua/Luau deobfuscation project with a Discord slash-command front end. The extracted project is the newer archive's source, with the Luau runtime binaries restored from the companion archive. Overlapping files use the newer archive's revisions.

## Discord bot setup

Requirements: Node.js 18.17+, Python 3.10+, and the bundled Luau binaries for your platform. The bot uses Discord application commands and needs only the `Guilds` gateway intent; it does not read message content.

1. Create a bot application in the [Discord Developer Portal](https://discord.com/developers/applications), add the bot to your server with the `applications.commands` and `bot` scopes, and copy its bot token.
2. Install packages: `npm install`.
3. Put the bot token on one line in `token.txt` at the project root (no quotes); this file is git-ignored and takes precedence. Alternatively, set `DISCORD_TOKEN` in `.env` or use `DISCORD_BOT_TOKEN`, `BOT_TOKEN`, or `TOKEN` as an environment variable. The application ID is read from the logged-in bot automatically. For fast command propagation while testing, set `DISCORD_GUILD_ID` to your test server ID. Never commit or share the token.
4. Start the bot: `npm start` (or `npm run start:bot`). It registers `/deobfuscate` on startup. Global command registration can take a while to appear; guild commands appear faster.
5. In Discord, run `/deobfuscate` and attach a `.lua` or `.luau` file. The bot replies privately with `deobfuscated.luau`.

For HostShip's supplied Node egg, set **Main File** to `bot.mts`. Its startup script's quoted `"*.js"` check sends files to `ts-node --esm`; this TypeScript ESM shim then starts `bot.js`. The egg's 16-character Main File limit is no problem. For a normal Node startup command, use `node bot.js` or `npm run start:bot`. `deob.js` is the standalone CLI, not the Discord bot.

Configuration options in `.env`:

- `MAX_INPUT_MB` — maximum downloaded attachment size (default 8 MB).
- `MAX_OUTPUT_MB` — maximum result upload size (default 8 MB). Larger outputs are gzip-compressed automatically; if the compressed result is still over this cap, use the local CLI.
- `JOB_TIMEOUT_MINUTES` — stop a run after this many minutes (default 10).

This bot intentionally processes one job at a time, restricts input to Discord-hosted Lua/Luau attachments, uses generated temporary paths, and removes temporary files after each request. Use a private/test server if the output itself is sensitive.

## Local CLI

```sh
node deob.js path/to/script.lua
node deob.js path/to/script.luau --detect
node deob.js path/to/script.lua --output result.luau
```

The CLI may need a patched Luau runtime and AST parser. Linux and Windows binaries are in `bin/`; macOS users should rebuild using `python build_luau.py` (requires Git, CMake, and a C++ compiler). If a bundled binary is missing or incompatible, rebuild it with the same command. Python 3.10+ is needed for the lifting pipeline. See [NOTES_15_2.md](NOTES_15_2.md) for supported behavior and known limitations.

## Development

```sh
npm test
node --check bot.js
```

The bot runs the existing deobfuscator in a child process and does not execute the result in Discord. The deobfuscator does simulate scripts in its own Luau harness; it is not an operating-system security sandbox. Run untrusted inputs only on a machine/environment where that risk is acceptable, and never run the reconstructed output blindly.

## License

The package metadata declares MIT. Check third-party Luau runtime licensing and any upstream notices before redistributing modified binaries.
