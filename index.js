const { Client, GatewayIntentBits, SlashCommandBuilder, ChannelType, Routes } = require('discord.js');
const { joinVoiceChannel, VoiceConnectionStatus, entersState, getVoiceConnection, createAudioPlayer, createAudioResource, AudioPlayerStatus } = require('@discordjs/voice');
const { Readable } = require('stream');

const { GUILD_ID } = process.env;
const TOKEN = process.env.TOKEN || process.env.DISCORD_TOKEN;
const SPAM_ROLE_IDS = ['1494348524224250039', '1420260959913775155'];
const MAX = 7;
const COOLDOWN_MS = 2 * 60 * 1000;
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
const emojiCmd = new SlashCommandBuilder()
  .setName('chonemoji')
  .setDescription('Chọn emoji để bot tự thả vào tin nhắn của bạn')
  .addStringOption(o => o.setName('emoji').setDescription('Emoji yêu thích').setRequired(true));
const offEmojiCmd = new SlashCommandBuilder()
  .setName('tatchonemoji')
  .setDescription('Tắt việc bot tự thả emoji vào tin nhắn của bạn');
const favEmoji = new Map(); // shortcut: in-memory, mất khi bot restart; cần lưu lâu dài thì ghi file/DB
const EMOJI_RE = /<a?:\w+:\d+>|\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/u;
const welcomeCmd = new SlashCommandBuilder()
  .setName('ngaymoi')
  .setDescription('Cài hiệu ứng chào sân cho bạn')
  .addStringOption(o => o.setName('loai').setDescription('Loại hiệu ứng').setRequired(true)
    .addChoices({ name: 'sound (nhạc khi vào voice)', value: 'sound' }, { name: 'gif (khi nhắn tin đầu tiên trong ngày)', value: 'gif' }, { name: 'tắt cả hai', value: 'tat' }))
  .addStringOption(o => o.setName('url').setDescription('Link https tới file mp3/ogg (sound) hoặc ảnh/gif (gif)'));
const welcome = new Map(); // userId -> { sound: Buffer, gif: url }; shortcut: in-memory, mất khi restart
const welcomed = new Map(); // "uid:sound|gif" -> ngày đã chào
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
const MAX_SOUND = 2 * 1024 * 1024;
const muteUsed = new Map(); // shortcut: in-memory, cooldown resets on restart

const allowed = i => SPAM_ROLE_IDS.some(r => i.member.roles.cache.has(r));

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessages] });

client.once('clientReady', async () => {
  await client.rest.put(Routes.applicationGuildCommands(client.user.id, GUILD_ID), { body: [cmd.toJSON(), voiceCmd.toJSON(), muteCmd.toJSON(), unmuteCmd.toJSON(), emojiCmd.toJSON(), offEmojiCmd.toJSON(), welcomeCmd.toJSON()] });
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

client.on('interactionCreate', async i => {
  if (!i.isChatInputCommand() || !['chonemoji', 'tatchonemoji'].includes(i.commandName)) return;
  if (!allowed(i)) return i.reply({ content: '❌ boost server đi em.', flags: 64 });

  if (i.commandName === 'tatchonemoji') {
    favEmoji.delete(i.user.id);
    return i.reply({ content: '🔕 Đã tắt tự thả emoji.', flags: 64 });
  }
  const e = i.options.getString('emoji').match(EMOJI_RE)?.[0];
  if (!e) return i.reply({ content: '❌ Hãy nhập 1 emoji hợp lệ.', flags: 64 });
  favEmoji.set(i.user.id, e);
  i.reply({ content: `✅ Bot sẽ thả ${e} vào tin nhắn của bạn.`, flags: 64 });
});

client.on('messageCreate', async m => {
  const e = favEmoji.get(m.author.id);
  if (!e || m.author.bot || !m.member || !SPAM_ROLE_IDS.some(r => m.member.roles.cache.has(r))) return;
  try { await m.react(e); } catch { favEmoji.delete(m.author.id); } // emoji lỗi/không truy cập được thì tự tắt
});

client.on('interactionCreate', async i => {
  if (!i.isChatInputCommand() || i.commandName !== 'ngaymoi') return;
  if (!allowed(i)) return i.reply({ content: '❌ boost server đi em.', flags: 64 });

  const loai = i.options.getString('loai');
  const url = i.options.getString('url');
  if (loai === 'tat') {
    welcome.delete(i.user.id);
    return i.reply({ content: '🔕 Đã tắt hiệu ứng chào sân.', flags: 64 });
  }
  if (!url || !/^https:\/\/\S+$/.test(url))
    return i.reply({ content: '❌ Cần link bắt đầu bằng https://', flags: 64 });

  await i.deferReply({ flags: 64 });
  const cfg = welcome.get(i.user.id) || {};
  if (loai === 'gif') cfg.gif = url;
  else {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
      const buf = Buffer.from(await res.arrayBuffer());
      if (!res.ok || buf.length > MAX_SOUND) throw 0; // file lỗi hoặc quá 2MB
      cfg.sound = buf;
    } catch {
      return i.editReply('❌ Không tải được file (cần link trực tiếp tới mp3/ogg, tối đa 2MB).');
    }
  }
  welcome.set(i.user.id, cfg);
  i.editReply(loai === 'gif'
    ? '✅ Đã cài gif: sẽ hiện khi bạn nhắn tin đầu tiên trong ngày.'
    : '✅ Đã cài nhạc: phát khi bạn vào voice (chỉ khi bot đang treo trong đúng kênh đó, dùng /treovoice).');
});

// nhắn tin đầu tiên trong ngày -> gif
client.on('messageCreate', async m => {
  const g = welcome.get(m.author.id)?.gif;
  if (!g || m.author.bot || !m.member || !SPAM_ROLE_IDS.some(r => m.member.roles.cache.has(r))) return;
  const k = m.author.id + ':gif';
  if (welcomed.get(k) === today()) return;
  welcomed.set(k, today());
  m.reply({ content: g, allowedMentions: { repliedUser: false } }).catch(() => {});
});

// vào voice (lần đầu trong ngày) -> phát nhạc nếu bot đang ở đúng kênh
client.on('voiceStateUpdate', (o, n) => {
  const buf = welcome.get(n.id)?.sound;
  if (!buf || !n.channelId || o.channelId === n.channelId || !n.member || n.member.user.bot) return;
  if (!SPAM_ROLE_IDS.some(r => n.member.roles.cache.has(r))) return;
  const conn = getVoiceConnection(n.guild.id);
  if (!conn || conn.joinConfig.channelId !== n.channelId) return;
  const k = n.id + ':sound';
  if (welcomed.get(k) === today()) return;
  welcomed.set(k, today());
  const player = createAudioPlayer();
  conn.subscribe(player);
  player.play(createAudioResource(Readable.from([buf])));
  player.once(AudioPlayerStatus.Idle, () => player.stop());
  setTimeout(() => player.stop(), 15000); // cắt sau 15s
});

client.login(TOKEN);

// Render Web Service cần một cổng mở; shortcut: free plan vẫn ngủ sau 15 phút, cần ping ngoài để giữ online
require('http').createServer((_, r) => r.end('ok')).listen(process.env.PORT || 3000);
