const { Client, GatewayIntentBits, SlashCommandBuilder, ChannelType, Routes } = require('discord.js');
const { joinVoiceChannel, VoiceConnectionStatus, entersState } = require('@discordjs/voice');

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

const voiceCmd = new SlashCommandBuilder()
  .setName('treovoice')
  .setDescription('Cho bot vào treo trong kênh voice')
  .addChannelOption(o => o.setName('kenh').setDescription('Kênh voice').addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice).setRequired(true));

const muteCmd = new SlashCommandBuilder()
  .setName('khoamo')
  .setDescription('Khóa mõm một người (tối đa 30s)')
  .addUserOption(o => o.setName('nguoi').setDescription('Người bị khóa mõm').setRequired(true))
  .addIntegerOption(o => o.setName('giay').setDescription('Số giây (1-30)').setMinValue(1).setMaxValue(30).setRequired(true));
const unmuteCmd = new SlashCommandBuilder()
  .setName('thatoi')
  .setDescription('Thả tội: bỏ khóa mõm cho một người')
  .addUserOption(o => o.setName('nguoi').setDescription('Người được thả').setRequired(true));
const muteUsed = new Map(); // shortcut: in-memory, cooldown resets on restart

const allowed = i => SPAM_ROLE_IDS.some(r => i.member.roles.cache.has(r));

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });

client.once('clientReady', async () => {
  await client.rest.put(Routes.applicationGuildCommands(client.user.id, GUILD_ID), { body: [cmd.toJSON(), voiceCmd.toJSON(), muteCmd.toJSON(), unmuteCmd.toJSON()] });
  console.log('Bot sẵn sàng:', client.user.tag);
});

client.on('interactionCreate', async i => {
  if (!i.isChatInputCommand() || i.commandName !== 'spam') return;

  if (!allowed(i))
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

client.on('interactionCreate', async i => {
  if (!i.isChatInputCommand() || i.commandName !== 'treovoice') return;
  if (!allowed(i)) return i.reply({ content: '❌ boost server đi em.', flags: 64 });

  const ch = i.options.getChannel('kenh');
  const conn = joinVoiceChannel({ channelId: ch.id, guildId: i.guildId, adapterCreator: i.guild.voiceAdapterCreator, selfDeaf: true });
  // bị kick/chuyển kênh thì thử nối lại, không được thì bỏ
  conn.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      await Promise.race([entersState(conn, VoiceConnectionStatus.Signalling, 5000), entersState(conn, VoiceConnectionStatus.Connecting, 5000)]);
    } catch { conn.destroy(); }
  });
  try {
    await entersState(conn, VoiceConnectionStatus.Ready, 15000);
    i.reply({ content: `✅ Đã vào <#${ch.id}>`, flags: 64 });
  } catch {
    conn.destroy();
    i.reply({ content: '❌ Không vào được kênh (thiếu quyền Connect?).', flags: 64 });
  }
});

client.on('interactionCreate', async i => {
  if (!i.isChatInputCommand() || i.commandName !== 'khoamo') return;
  if (!allowed(i)) return i.reply({ content: '❌ boost server đi em.', flags: 64 });

  const wait = (muteUsed.get(i.user.id) || 0) + 30000 - Date.now();
  if (wait > 0) return i.reply({ content: `⏳ Chờ **${Math.ceil(wait / 1000)}s** nữa mới dùng lại được.`, flags: 64 });

  const m = i.options.getMember('nguoi');
  const sec = i.options.getInteger('giay');
  if (!m || !m.moderatable || m.id === i.user.id)
    return i.reply({ content: '❌ Không khóa mõm được người này (bot thiếu quyền, role cao hơn bot, hoặc là chính bạn).', flags: 64 });

  muteUsed.set(i.user.id, Date.now());
  try {
    await m.timeout(sec * 1000, `khoamo bởi ${i.user.tag}`);
    i.reply({ content: `🤐  <@${m.id}> bị cấm ngôn bởi cường giả trong ${sec}s.`, allowedMentions: { parse: [] } });
  } catch {
    muteUsed.delete(i.user.id);
    i.reply({ content: '❌ Lỗi khi khóa mõm, kiểm tra quyền Timeout Members của bot.', flags: 64 });
  }
});

client.on('interactionCreate', async i => {
  if (!i.isChatInputCommand() || i.commandName !== 'thatoi') return;
  if (!allowed(i)) return i.reply({ content: '❌ boost server đi em.', flags: 64 });

  const m = i.options.getMember('nguoi');
  if (!m || !m.moderatable) return i.reply({ content: '❌ Không thả được người này.', flags: 64 });
  try {
    await m.timeout(null, `thatoi bởi ${i.user.tag}`);
    i.reply({ content: `🔓 Đã thả <@${m.id}>.`, allowedMentions: { parse: [] } });
  } catch {
    i.reply({ content: '❌ Lỗi khi thả, kiểm tra quyền Timeout Members của bot.', flags: 64 });
  }
});

client.login(TOKEN);

// Render Web Service cần một cổng mở; shortcut: free plan vẫn ngủ sau 15 phút, cần ping ngoài để giữ online
require('http').createServer((_, r) => r.end('ok')).listen(process.env.PORT || 3000);
