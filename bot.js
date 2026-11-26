'use strict';

require('dotenv').config();

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createGzip } = require('node:zlib');
const { pipeline } = require('node:stream/promises');
const { spawn } = require('node:child_process');
const { Client, GatewayIntentBits, AttachmentBuilder, REST, Routes, SlashCommandBuilder } = require('discord.js');

const ROOT = __dirname;

function readBotToken(env = process.env, tokenFile = path.join(ROOT, 'token.txt')) {
  try {
    const token = fs.readFileSync(tokenFile, 'utf8').trim();
    if (token) return token;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return env.DISCORD_TOKEN || env.DISCORD_BOT_TOKEN || env.BOT_TOKEN || env.TOKEN;
}

const TOKEN = readBotToken(process.env);
const GUILD_ID = process.env.DISCORD_GUILD_ID;
const MAX_INPUT_BYTES = positiveInt(process.env.MAX_INPUT_MB, 8) * 1024 * 1024;
const MAX_OUTPUT_BYTES = positiveInt(process.env.MAX_OUTPUT_MB, 8) * 1024 * 1024;
const JOB_TIMEOUT_MS = positiveInt(process.env.JOB_TIMEOUT_MINUTES, 10) * 60 * 1000;
const ALLOWED_HOSTS = new Set(['cdn.discordapp.com', 'media.discordapp.net']);
let busy = false;

function positiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

const command = new SlashCommandBuilder()
  .setName('deobfuscate')
  .setDescription('Deobfuscate a supported Lua or Luau script')
  .addAttachmentOption(option => option
    .setName('script')
    .setDescription('The .lua or .luau file to process')
    .setRequired(true));

async function registerCommand(applicationId) {
  const rest = new REST({ version: '10' }).setToken(TOKEN);
  const route = GUILD_ID
    ? Routes.applicationGuildCommands(applicationId, GUILD_ID)
    : Routes.applicationCommands(applicationId);
  await rest.put(route, { body: [command.toJSON()] });
  console.log(`Registered /deobfuscate ${GUILD_ID ? `in guild ${GUILD_ID}` : 'globally'}.`);
}

async function downloadAttachment(attachment, dest) {
  const ext = path.extname(attachment.name || '').toLowerCase();
  if (!['.lua', '.luau'].includes(ext)) throw new UserError('Please attach a `.lua` or `.luau` file.');
  if (attachment.size > MAX_INPUT_BYTES) {
    throw new UserError(`That file is too large. The limit is ${Math.floor(MAX_INPUT_BYTES / 1024 / 1024)} MB.`);
  }

  let url;
  try { url = new URL(attachment.url); } catch { throw new UserError('Discord provided an invalid attachment URL.'); }
  if (url.protocol !== 'https:' || !ALLOWED_HOSTS.has(url.hostname)) {
    throw new UserError('The attachment must be hosted by Discord.');
  }

  const response = await fetch(url, { signal: AbortSignal.timeout(30_000), redirect: 'error' });
  if (!response.ok || !response.body) throw new UserError(`Could not download the attachment (HTTP ${response.status}).`);
  const declaredLength = Number(response.headers.get('content-length') || 0);
  if (declaredLength > MAX_INPUT_BYTES) throw new UserError('That file exceeds the configured size limit.');

  const file = await fs.promises.open(dest, 'wx', 0o600);
  let total = 0;
  try {
    for await (const chunk of response.body) {
      total += chunk.length;
      if (total > MAX_INPUT_BYTES) throw new UserError('That file exceeds the configured size limit.');
      await file.writeFile(chunk);
    }
  } catch (error) {
    await file.close();
    await fs.promises.rm(dest, { force: true });
    throw error;
  }
  await file.close();
  if (declaredLength > 0 && total !== declaredLength) throw new UserError('The attachment download was incomplete; please try again.');
  if (total === 0) throw new UserError('The attached file is empty.');
}

function childEnvironment() {
  const safeKeys = ['PATH', 'PYTHON_BIN', 'PYTHONPATH', 'TEMP', 'TMP', 'TMPDIR', 'SYSTEMROOT', 'WINDIR'];
  const env = { CI: '1' };
  for (const key of safeKeys) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  return env;
}

function runDeobfuscator(input, output) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'deob.js'), input, '--output', output], {
      cwd: ROOT,
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32',
      shell: false,
      env: childEnvironment(),
    });
    let stderr = '';
    let timedOut = false;
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', data => { stderr = (stderr + data).slice(-5000); });
    const timer = setTimeout(() => {
      timedOut = true;
      if (process.platform !== 'win32' && child.pid) {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
      } else {
        child.kill('SIGKILL');
      }
    }, JOB_TIMEOUT_MS);
    child.once('error', error => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0 && fs.existsSync(output)) resolve();
      else if (timedOut || signal === 'SIGKILL') reject(new UserError('Processing took too long and was stopped.'));
      else reject(new UserError(explainFailure(stderr, code)));
    });
  });
}

function explainFailure(stderr, code) {
  if (/python not found|Python not found/i.test(stderr)) return 'The bot host is missing Python 3.10 or newer.';
  if (/luau-ast not found|luau not found/i.test(stderr)) return 'The Luau runtime tools are missing. See the setup section in README.md.';
  if (/not valid Luau|AST parse failed/i.test(stderr)) return 'The attachment is not valid Lua/Luau or is not supported by this deobfuscator.';
  const lastLine = stderr.trim().split('\n').filter(Boolean).at(-1);
  return lastLine ? `Deobfuscation failed: ${lastLine.slice(0, 350)}` : `Deobfuscation failed (exit code ${code ?? 'unknown'}).`;
}

class UserError extends Error {}

async function main() {
  if (!TOKEN) {
    console.error('Set a bot token using DISCORD_TOKEN, DISCORD_BOT_TOKEN, BOT_TOKEN, or TOKEN.');
    process.exitCode = 1;
    return;
  }

  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  client.once('ready', async ready => {
    console.log(`Ready as ${ready.user.tag}.`);
    try {
      await registerCommand(ready.application.id);
      console.log(`Registered /deobfuscate ${GUILD_ID ? `in guild ${GUILD_ID}` : 'globally'}.`);
    } catch (error) {
      console.error('Could not register /deobfuscate:', error.message || error);
      process.exitCode = 1;
      await ready.destroy();
    }
  });
  client.on('interactionCreate', async interaction => {
    if (!interaction.isChatInputCommand() || interaction.commandName !== 'deobfuscate') return;
    await interaction.deferReply({ ephemeral: true });
    if (busy) {
      await interaction.editReply('The bot is already processing a script. Please try again in a moment.');
      return;
    }

    busy = true;
    let workdir;
    try {
      workdir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'lph-discord-'));
      const attachment = interaction.options.getAttachment('script', true);
      const input = path.join(workdir, 'input' + path.extname(attachment.name).toLowerCase());
      const output = path.join(workdir, 'deobfuscated.luau');
      await downloadAttachment(attachment, input);
      await runDeobfuscator(input, output);
      const stat = await fs.promises.stat(output);
      if (stat.size === 0) throw new UserError('The deobfuscator produced an empty file.');

      let uploadPath = output;
      let uploadName = 'deobfuscated.luau';
      if (stat.size > MAX_OUTPUT_BYTES) {
        uploadPath = path.join(workdir, 'deobfuscated.luau.gz');
        uploadName = 'deobfuscated.luau.gz';
        await pipeline(fs.createReadStream(output), createGzip(), fs.createWriteStream(uploadPath, { flags: 'wx', mode: 0o600 }));
      }
      const uploadStat = await fs.promises.stat(uploadPath);
      if (uploadStat.size > MAX_OUTPUT_BYTES) {
        throw new UserError(`The result still exceeds the bot's ${Math.floor(MAX_OUTPUT_BYTES / 1024 / 1024)} MB upload limit after compression. Use the local CLI for this script.`);
      }
      await interaction.editReply({
        content: `Finished processing **${safeDisplayName(attachment.name)}**. Results are attached${uploadPath === output ? '.' : ' as a gzip-compressed file.'}`,
        files: [new AttachmentBuilder(uploadPath, { name: uploadName })],
      });
    } catch (error) {
      const message = error instanceof UserError
        ? error.message
        : `An internal error occurred (${String(error.message || error).slice(0, 200)}).`;
      await interaction.editReply(message).catch(() => {});
      if (!(error instanceof UserError)) console.error('Deobfuscation job failed:', error);
    } finally {
      if (workdir) await fs.promises.rm(workdir, { recursive: true, force: true }).catch(() => {});
      busy = false;
    }
  });
  await client.login(TOKEN);
}

function safeDisplayName(name) {
  return String(name || 'script').replace(/[\r\n@`*_~|<>]/g, '_').slice(0, 80);
}

if (require.main === module) {
  main().catch(error => {
    console.error('Could not start the Discord bot:', error.message || error);
    process.exitCode = 1;
  });
}

module.exports = { positiveInt, safeDisplayName, explainFailure, readBotToken, start: main };
