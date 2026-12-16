const { Client, GatewayIntentBits, SlashCommandBuilder, Routes } = require('discord.js');

const { GUILD_ID } = process.env;
const TOKEN = process.env.TOKEN || process.env.DISCORD_TOKEN;
const SPAM_ROLE_IDS = ['1494348524224250039', '1420260959913775155'];
const MAX = 50;
const COOLDOWN_MS = 1 * 60 * 1000;
const lastUsed = new Map(); // shortcut: in-memory, cooldown resets on restart

const cmd = new SlashCommandBuilder()
  .setName('spam')
  .setDescription('Gửi lặp tin nhắn trong kênh')
  .addStringOption(o => o.setName('noidung').setDescription('Nội dung').setMaxLength(500).setRequired(true))
  .addIntegerOption(o => o.setName('solan').setDescription(`Số lần (1-${MAX})`).setMinValue(1).setMaxValue(MAX).setRequired(true));

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('clientReady', async () => {
  await client.rest.put(Routes.applicationGuildCommands(client.user.id, GUILD_ID), { body: [cmd.toJSON()] });
  console.log('Bot sẵn sàng:', client.user.tag);
});

client.on('interactionCreate', async i => {
  if (!i.isChatInputCommand() || i.commandName !== 'spam') return;

  if (!SPAM_ROLE_IDS.some(r => i.member.roles.cache.has(r)))
    return i.reply({ content: '❌ boost server đi em.', flags: 64 });

  const wait = (lastUsed.get(i.user.id) || 0) + COOLDOWN_MS - Date.now();
  if (wait > 0)
    return i.reply({ content: `⏳ Chờ **${Math.ceil(wait / 1000)}s** nữa mới dùng lại được.`, flags: 64 });
  lastUsed.set(i.user.id, Date.now());

  const text = i.options.getString('noidung');
  const n = i.options.getInteger('solan');
  await i.reply({ content: `✅ Đang gửi ${n} tin...`, flags: 64 });

  for (let k = 0; k < n; k++)
    await i.channel.send({ content: text, allowedMentions: { parse: [] } }); // discord.js tự xếp hàng theo rate limit
});

client.login(TOKEN);

// Render Web Service cần một cổng mở; shortcut: free plan vẫn ngủ sau 15 phút, cần ping ngoài để giữ online
require('http').createServer((_, r) => r.end('ok')).listen(process.env.PORT || 3000);
