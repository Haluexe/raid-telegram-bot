
// index.js
require('dotenv').config();
const { Telegraf, Markup } = require('telegraf');
const fs = require('fs');
const path = require('path');

const DATA_FILE = path.join(__dirname, 'data.json');
const BOT_TOKEN = process.env.BOT_TOKEN;
if (!BOT_TOKEN) {
  console.error('Set BOT_TOKEN di environment variable.');
  process.exit(1);
}

function loadData(){
  if(!fs.existsSync(DATA_FILE)) return { raids: {}, admins: [] };
  const d = JSON.parse(fs.readFileSync(DATA_FILE));
  d.raids = d.raids || {};
  d.admins = d.admins || [];
  return d;
}
function saveData(d){ fs.writeFileSync(DATA_FILE, JSON.stringify(d, null, 2)); }

const bot = new Telegraf(BOT_TOKEN);

bot.command('myid', ctx => ctx.reply(`Your Telegram id: ${ctx.from.id}`));

bot.command('setadmin', ctx => {
  const data = loadData();
  const fromId = String(ctx.from.id);
  if (data.admins.length === 0) {
    data.admins.push(fromId);
    saveData(data);
    return ctx.reply('Kamu diset sebagai admin (first setup).');
  }
  if (!data.admins.includes(fromId)) return ctx.reply('Hanya admin yang bisa menjalankan perintah ini.');
  const parts = ctx.message.text.split(' ').slice(1);
  const newId = parts[0];
  if (!newId) return ctx.reply('Gunakan: /setadmin <telegram_id>');
  data.admins.push(String(newId));
  saveData(data);
  ctx.reply(`Added admin: ${newId}`);
});

function isAdmin(id){
  const data = loadData();
  return data.admins.includes(String(id));
}

function makeRaidId(name){
  const safe = (name||'raid').replace(/\s+/g,'_').toLowerCase().slice(0,20);
  return `${safe}_${Date.now().toString().slice(-6)}`;
}

bot.command('newraid', async ctx => {
  if (!isAdmin(ctx.from.id)) return ctx.reply('Hanya admin yang bisa buat raid.');
  const parts = ctx.message.text.split(' ').slice(1);
  const raidName = parts.join(' ') || `raid_${Date.now()}`;
  const raidId = makeRaidId(raidName);
  const data = loadData();
  data.raids[raidId] = {
    name: raidName,
    createdAt: new Date().toISOString(),
    participants: {},
    message: {}
  };
  saveData(data);

  const keyboard = Markup.inlineKeyboard([
    Markup.button.callback(`I've raided ✅ (0)`, `raid|${raidId}`)
  ]);
  const sent = await ctx.reply(`*New raid:* ${raidName}\nRaid ID: \`${raidId}\``, { parse_mode: 'Markdown', ...keyboard });
  data.raids[raidId].message = { chatId: sent.chat.id, messageId: sent.message_id };
  saveData(data);
});

bot.action(/^raid\|(.+)$/, async ctx => {
  const raidId = ctx.match[1];
  const data = loadData();
  if (!data.raids[raidId]) {
    await ctx.answerCbQuery('Raid tidak ditemukan.');
    return;
  }
  const raid = data.raids[raidId];
  const uid = String(ctx.from.id);
  if (raid.participants[uid]) {
    await ctx.answerCbQuery('Kamu sudah tercatat.');
    return;
  }
  raid.participants[uid] = {
    username: ctx.from.username || '',
    name: ctx.from.first_name || '',
    ts: new Date().toISOString()
  };
  saveData(data);

  const count = Object.keys(raid.participants).length;
  try {
    await ctx.editMessageReplyMarkup(Markup.inlineKeyboard([
      Markup.button.callback(`I've raided ✅ (${count})`, `raid|${raidId}`)
    ]).reply_markup);
  } catch (e) { }

  await ctx.answerCbQuery('Thanks! Kamu tercatat.');
});

bot.command('participants', ctx => {
  if (!isAdmin(ctx.from.id)) return ctx.reply('Hanya admin.');
  const parts = ctx.message.text.split(' ').slice(1);
  const raidId = parts[0];
  if (!raidId) return ctx.reply('Gunakan: /participants <raidId>');
  const data = loadData();
  const raid = data.raids[raidId];
  if (!raid) return ctx.reply('Raid tidak ditemukan.');
  const list = Object.values(raid.participants).map((p,i)=> `${i+1}. ${p.username?('@'+p.username):p.name} — ${p.ts}`).join('\n') || 'Belum ada peserta.';
  ctx.reply(`Participants for ${raid.name} (${raidId}):\n\n${list}`);
});

bot.command('export', ctx => {
  if (!isAdmin(ctx.from.id)) return ctx.reply('Hanya admin.');
  const parts = ctx.message.text.split(' ').slice(1);
  const raidId = parts[0];
  if (!raidId) return ctx.reply('Gunakan: /export <raidId>');
  const data = loadData();
  const raid = data.raids[raidId];
  if (!raid) return ctx.reply('Raid tidak ditemukan.');
  const rows = [['no','user_id','username','name','ts']];
  let i = 1;
  for (const [uid, p] of Object.entries(raid.participants)) {
    rows.push([i++, uid, p.username || '', p.name || '', p.ts]);
  }
  const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');
  const buffer = Buffer.from(csv);
  ctx.replyWithDocument({ source: buffer, filename: `${raidId}.csv` });
});

bot.launch();
console.log('Bot started');
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
