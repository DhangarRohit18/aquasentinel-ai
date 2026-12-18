/**
 * AquaSentinel AI Real-Time Telegram Bot & Control Server.
 * Mirrors the WhatsApp bot architecture:
 *  1) Telegram Bot API long-polling loop for incoming Q&A, /start, /subscribe, /unsubscribe, /status.
 *  2) Real-time Firebase RTDB SSE watcher broadcasting crisis breaches & quarantined sensor faults.
 *  3) HTTP JSON bridge on http://127.0.0.1:3002 for status, subscribers, and manual broadcast testing.
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AquaSentinelBotBrain } from '../../whatsapp-bot/src/bot_brain.js';
import { startFirebaseLiveWatcher } from '../../whatsapp-bot/src/firebase_stream.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BOT_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(BOT_ROOT, 'data');
const SUBSCRIBERS_FILE = path.join(DATA_DIR, 'subscribers.json');

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '9041839752:AAE6ail8iM0Dtr4mqSZizQP63DdKg2hq6zA';
const TG_API_BASE = `https://api.telegram.org/bot${BOT_TOKEN}`;
const PORT = Number(process.env.TG_BOT_PORT || 3002);
const API_BASE = process.env.AQUASENTINEL_API_URL || 'http://127.0.0.1:8000/api/v1';

class TelegramSubscribersStore {
  constructor(filePath = SUBSCRIBERS_FILE) {
    this.filePath = filePath;
    this.items = new Map();
    this._load();
  }

  _load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (Array.isArray(raw)) {
          for (const item of raw) {
            if (item?.chatId) this.items.set(String(item.chatId), item);
          }
        }
      }
    } catch {
      // Start fresh if file is missing or corrupted
    }
  }

  _save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify([...this.items.values()], null, 2), 'utf8');
  }

  get(chatId) {
    return this.items.get(String(chatId)) || null;
  }

  upsert(chatId, patch = {}) {
    const key = String(chatId);
    const existing = this.items.get(key) || {
      chatId: key,
      jid: key,
      phone: key,
      lang: 'en',
      active: true,
      createdAt: new Date().toISOString(),
    };
    const updated = { ...existing, ...patch, chatId: key, jid: key, updatedAt: new Date().toISOString() };
    this.items.set(key, updated);
    this._save();
    return updated;
  }

  listActive() {
    return [...this.items.values()].filter((s) => s.active !== false);
  }

  listAll() {
    return [...this.items.values()];
  }
}

const subscribers = new TelegramSubscribersStore();
const brain = new AquaSentinelBotBrain({ subscribers, apiBase: API_BASE });

const activityLog = [];
function logActivity(entry) {
  activityLog.unshift({ timestamp: new Date().toISOString(), ...entry });
  if (activityLog.length > 35) activityLog.length = 35;
}

const state = {
  connection: 'initializing',
  botUsername: null,
  botId: null,
  firebaseStatus: 'connecting',
  lastError: null,
  lastFirebaseSignal: null,
};

let isShuttingDown = false;
let updateOffset = 0;

async function tgRequest(method, payload = {}) {
  const res = await fetch(`${TG_API_BASE}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!data.ok) {
    throw new Error(`Telegram API ${method} failed: ${data.description || res.statusText}`);
  }
  return data.result;
}

async function sendTelegramText(chatId, text) {
  const res = await tgRequest('sendMessage', {
    chat_id: String(chatId),
    text,
  });
  logActivity({ type: 'outbound', to: String(chatId), preview: text.slice(0, 120) });
  return { sent: true, messageId: res?.message_id || null, to: String(chatId) };
}

async function broadcastLiveSignal(signal) {
  state.lastFirebaseSignal = signal;
  brain.setLatestFirebaseSignal(signal);

  const targets = subscribers.listActive();
  logActivity({
    type: 'firebase_signal',
    mode: signal.mode,
    station_code: signal.station_code,
    subscribers_targeted: targets.length,
  });

  if (state.connection !== 'connected' || targets.length === 0) return;

  for (const sub of targets) {
    try {
      const msgText = await brain.formatLiveSignalBroadcast(signal, sub.lang || 'en', sub);
      await sendTelegramText(sub.chatId, msgText);
    } catch (err) {
      logActivity({ type: 'broadcast_error', to: sub.chatId, error: String(err) });
    }
  }
}

async function handleTelegramMessage(msg) {
  const chatId = msg?.chat?.id;
  const text = (msg?.text || msg?.caption || '').trim();
  if (!chatId || !text) return;

  const senderName =
    [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') ||
    msg.from?.username ||
    `User ${String(chatId).slice(-4)}`;

  if (text === '/start' || text === '/subscribe') {
    subscribers.upsert(chatId, {
      username: msg.from?.username || null,
      name: senderName,
      active: true,
    });
    await sendTelegramText(
      chatId,
      `Welcome to AquaSentinel AI, ${senderName}! You are subscribed to live water-quality & level alerts.\n\nAsk any question about water quality, groundwater, or telemetry, or send /unsubscribe to pause alerts.`
    );
    return;
  }

  if (text === '/unsubscribe') {
    subscribers.upsert(chatId, { active: false });
    await sendTelegramText(chatId, 'You have been unsubscribed from live alerts. Send /subscribe anytime to re-enable.');
    return;
  }

  if (text === '/status') {
    const sub = subscribers.get(chatId);
    const active = sub?.active !== false;
    await sendTelegramText(
      chatId,
      `AquaSentinel Telegram Bot: ${state.connection}\nFirebase Stream: ${state.firebaseStatus}\nYour Alerts: ${active ? 'Subscribed' : 'Paused'}`
    );
    return;
  }

  // Auto-register user on first message so they can receive replies/alerts
  if (!subscribers.get(chatId)) {
    subscribers.upsert(chatId, { username: msg.from?.username || null, name: senderName, active: true });
  }

  const result = await brain.generateReply({
    fromJid: String(chatId),
    senderName,
    message: text,
  });

  logActivity({
    type: 'inbound_qa',
    from: String(chatId),
    intent: result.intent,
    confidence: result.confidence,
    question: text.slice(0, 100),
  });

  await sendTelegramText(chatId, result.reply);
}

async function pollUpdates() {
  while (!isShuttingDown) {
    try {
      const updates = await tgRequest('getUpdates', {
        offset: updateOffset,
        timeout: 25,
        allowed_updates: ['message'],
      });

      for (const update of updates) {
        updateOffset = update.update_id + 1;
        if (update.message) {
          await handleTelegramMessage(update.message).catch((err) => {
            logActivity({ type: 'message_error', error: String(err) });
          });
        }
      }
    } catch (err) {
      state.lastError = String(err);
      logActivity({ type: 'poll_error', error: String(err) });
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

function startHttpServer() {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
    res.setHeader('Content-Type', 'application/json');

    if (req.method === 'GET' && url.pathname === '/status') {
      res.end(
        JSON.stringify({
          ...state,
          subscribersCount: subscribers.listActive().length,
          recentActivity: activityLog.slice(0, 15),
        })
      );
      return;
    }

    if (req.method === 'GET' && url.pathname === '/subscribers') {
      res.end(JSON.stringify({ subscribers: subscribers.listAll() }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/send') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', async () => {
        try {
          const { chatId, text } = JSON.parse(body || '{}');
          if (!chatId || !text) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'chatId and text are required' }));
            return;
          }
          const result = await sendTelegramText(chatId, text);
          res.end(JSON.stringify(result));
        } catch (err) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(err) }));
        }
      });
      return;
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  server.listen(PORT, '127.0.0.1', () => {
    console.log(`[AquaSentinel Telegram Bot] HTTP bridge listening on http://127.0.0.1:${PORT}`);
  });
  return server;
}

async function main() {
  try {
    const me = await tgRequest('getMe');
    state.connection = 'connected';
    state.botUsername = me.username;
    state.botId = me.id;
    console.log(`[AquaSentinel Telegram Bot] Connected as @${me.username} (id: ${me.id})`);
  } catch (err) {
    state.connection = 'error';
    state.lastError = String(err);
    console.error('[AquaSentinel Telegram Bot] Failed to connect:', err);
    process.exit(1);
  }

  startHttpServer();

  startFirebaseLiveWatcher({
    onStatus: (status) => {
      state.firebaseStatus = status;
    },
    onSignal: (signal) => {
      void broadcastLiveSignal(signal);
    },
  });

  void pollUpdates();
}

process.on('SIGINT', () => {
  isShuttingDown = true;
  process.exit(0);
});

void main();
