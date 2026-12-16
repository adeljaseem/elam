import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const object = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Read incoming chat metadata only. No messages, offsets or webhook changes. */
export async function telegramChatId({ env = process.env, transport = fetch,
  write = console.log, error = console.error } = {}) {
  const token = env.TELEGRAM_BOT_TOKEN?.trim() || '';
  if (!/^\d+:[A-Za-z0-9_-]+$/.test(token)) {
    error('Set TELEGRAM_BOT_TOKEN in your private .env.local file, then run this helper with --env-file=.env.local.');
    return 1;
  }
  try {
    const response = await transport(`https://api.telegram.org/bot${token}/getUpdates`, {
      method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10_000),
      headers: { 'Content-Type': 'application/json' },
      // No offset: do not acknowledge/discard updates. No allowed_updates:
      // preserve any existing subscription configuration.
      body: JSON.stringify({ limit: 100, timeout: 0 }),
    });
    let data;
    try { data = await response.json(); } catch { data = null; }
    if (response.status === 409 || (object(data) && data.error_code === 409)) {
      error('This bot has another update receiver, such as a webhook or polling process. Use a new ELAM bot or resolve that receiver yourself; this helper does not change webhooks.');
      return 1;
    }
    if (response.status === 401 || (object(data) && data.error_code === 401)) {
      error('Telegram did not accept the bot token. Check the token in your private environment file.');
      return 1;
    }
    if (!response.ok || !object(data) || data.ok !== true || !Array.isArray(data.result)) {
      error('Telegram chat lookup did not complete. Check the bot setup and try again.');
      return 1;
    }
    const chats = new Map();
    for (const update of data.result) {
      if (!object(update)) continue;
      const sources = ['message', 'edited_message', 'channel_post', 'edited_channel_post',
        'my_chat_member', 'chat_member', 'chat_join_request'].map(key => update[key]);
      if (object(update.callback_query)) sources.push(update.callback_query.message);
      for (const source of sources) {
        const chat = object(source) && object(source.chat) ? source.chat : null;
        if (!chat || !Number.isSafeInteger(chat.id) || chat.id === 0) continue;
        const type = ['private', 'group', 'supergroup', 'channel'].includes(chat.type) ? chat.type : 'unknown';
        const username = typeof chat.username === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(chat.username)
          ? '@' + chat.username : '';
        const title = typeof chat.title === 'string' ? chat.title.replaceAll(token, '[redacted]')
          .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 80) : '';
        chats.set(String(chat.id), { type, label: username || title || '(no username or title)' });
      }
    }
    if (!chats.size) {
      write('No chats found. Open your bot in Telegram, tap Start, send a new message, then run this command again.');
      return 0;
    }
    write('CHAT ID\tTYPE\tUSERNAME / TITLE');
    for (const [id, chat] of chats) write(`${id}\t${chat.type}\t${chat.label}`);
    write('Copy the intended private chat ID into ELAM_TELEGRAM_CHAT_ID in Netlify.');
    return 0;
  } catch {
    // Fetch exceptions may contain the URL, which includes the secret token.
    error('Telegram chat lookup could not connect or timed out. Check your connection and try again.');
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await telegramChatId();
}
