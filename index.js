const { Client, GatewayIntentBits, SlashCommandBuilder, REST, Routes } = require('discord.js');

const { TOKEN, CLIENT_ID, GUILD_ID } = process.env;
const SPAM_ROLE_ID = process.env.SPAM_ROLE_ID || '1494348524224250039';
const MAX = 50;
const COOLDOWN_MS = 5 * 60 * 1000;
const lastUsed = new Map(); // shortcut: in-memory, cooldown resets on restart

const cmd = new SlashCommandBuilder()
  .setName('spam')
  .setDescription('Gửi lặp tin nhắn trong kênh')
  .addStringOption(o => o.setName('noidung').setDescription('Nội dung').setMaxLength(500).setRequired(true))
  .addIntegerOption(o => o.setName('solan').setDescription(`Số lần (1-${MAX})`).setMinValue(1).setMaxValue(MAX).setRequired(true));

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('ready', async () => {
  await new REST().setToken(TOKEN).put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: [cmd.toJSON()] });
  console.log('Bot sẵn sàng:', client.user.tag);
});

client.on('interactionCreate', async i => {
  if (!i.isChatInputCommand() || i.commandName !== 'spam') return;

  if (!i.member.roles.cache.has(SPAM_ROLE_ID))
    return i.reply({ content: '❌ Bạn không có role được phép dùng lệnh này.', ephemeral: true });

  const wait = (lastUsed.get(i.user.id) || 0) + COOLDOWN_MS - Date.now();
  if (wait > 0)
    return i.reply({ content: `⏳ Chờ **${Math.ceil(wait / 1000)}s** nữa mới dùng lại được.`, ephemeral: true });
  lastUsed.set(i.user.id, Date.now());

  const text = i.options.getString('noidung');
  const n = i.options.getInteger('solan');
  await i.reply({ content: `✅ Đang gửi ${n} tin...`, ephemeral: true });

  for (let k = 0; k < n; k++)
    await i.channel.send({ content: text, allowedMentions: { parse: [] } }); // discord.js tự xếp hàng theo rate limit
});

client.login(TOKEN);
