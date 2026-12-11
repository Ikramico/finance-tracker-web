// Sends a short message to an admin channel. Telegram bot or any webhook that accepts {"text": "..."}.
// Never throws: an alert failing must not break the request that caused it.
export async function sendAlert(msg: string): Promise<void> {
  const tg = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID, hook = process.env.ALERT_WEBHOOK_URL;
  try {
    if (tg && chat) {
      await fetch(`https://api.telegram.org/bot${tg}/sendMessage`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text: msg }), signal: AbortSignal.timeout(3000),
      });
    } else if (hook) {
      await fetch(hook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: msg }), signal: AbortSignal.timeout(3000) });
    }
  } catch (e) {
    console.error('alert failed', e instanceof Error ? e.message : e);
  }
}
