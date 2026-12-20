const crypto = require('crypto');
const BOT_TOKEN = process.env.BOT_TOKEN || '';
const PUBLIC_URL = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
const ADMIN_IDS = String(process.env.ADMIN_IDS || '7995243814').split(/[\s,;]+/).map(x => x.trim()).filter(Boolean);
const WEBHOOK_SECRET = BOT_TOKEN ? crypto.createHash('sha256').update('webhook:' + BOT_TOKEN).digest('hex').slice(0, 48) : '';
const cfg = { BOT_TOKEN, BOT_USERNAME: String(process.env.BOT_USERNAME || '').replace(/^@/, ''), MINIAPP_SHORTNAME: process.env.MINIAPP_SHORTNAME || '', PUBLIC_URL, ADMIN_IDS, WEBHOOK_SECRET, PORT: Number(process.env.PORT || 3000), APP_NAME: 'Xmas Flex' };
module.exports = cfg;
