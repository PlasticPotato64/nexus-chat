const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const cron = require('node-cron');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const JWT_SECRET = process.env.JWT_SECRET || 'change-this-in-production';
const PORT = process.env.PORT || 3001;
const DB_FILE = process.env.DB_PATH || './db.json';

app.use(cors());
app.use(express.json());

// ── JSON "database" ───────────────────────────────────────────────────────
function loadDb() {
  if (!fs.existsSync(DB_FILE)) {
    const empty = { users: [], servers: [], channels: [], server_members: [], messages: [], friends: [], dms: [] };
    fs.writeFileSync(DB_FILE, JSON.stringify(empty, null, 2));
    return empty;
  }
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
}

function saveDb(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

// ── Auto-delete messages older than 7 days ────────────────────────────────
cron.schedule('0 * * * *', () => {
  const db = loadDb();
  const cutoff = Math.floor(Date.now() / 1000) - 7 * 24 * 60 * 60;
  const before = db.messages.length;
  db.messages = db.messages.filter(m => m.created_at >= cutoff);
  if (db.messages.length !== before) {
    saveDb(db);
    console.log(`Deleted ${before - db.messages.length} old messages`);
  }
});

// ── Auth middleware ───────────────────────────────────────────────────────
function auth(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No token' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

// ── Auth routes ───────────────────────────────────────────────────────────
app.post('/api/register', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });
  if (username.length < 3) return res.status(400).json({ error: 'Username must be at least 3 characters' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  const db = loadDb();
  if (db.users.find(u => u.username === username)) return res.status(400).json({ error: 'Username taken' });
  const id = uuidv4();
  const hash = bcrypt.hashSync(password, 10);
  db.users.push({ id, username, password: hash, created_at: Math.floor(Date.now() / 1000) });
  saveDb(db);
  const token = jwt.sign({ id, username }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, user: { id, username } });
});

app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  const db = loadDb();
  const user = db.users.find(u => u.username === username);
  if (!user || !bcrypt.compareSync(password, user.password)) return res.status(400).json({ error: 'Invalid credentials' });
  const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, user: { id: user.id, username: user.username } });
});

// ── Server routes ─────────────────────────────────────────────────────────
app.get('/api/servers', auth, (req, res) => {
  const db = loadDb();
  const memberOf = db.server_members.filter(m => m.user_id === req.user.id).map(m => m.server_id);
  res.json(db.servers.filter(s => memberOf.includes(s.id)));
});

app.post('/api/servers', auth, (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Name required' });
  const db = loadDb();
  const id = uuidv4();
  const invite_code = uuidv4().slice(0, 8);
  const srv = { id, name, owner_id: req.user.id, invite_code, created_at: Math.floor(Date.now() / 1000) };
  db.servers.push(srv);
  db.server_members.push({ server_id: id, user_id: req.user.id });
  db.channels.push({ id: uuidv4(), server_id: id, name: 'general', created_at: Math.floor(Date.now() / 1000) });
  saveDb(db);
  res.json(srv);
});

app.post('/api/servers/join', auth, (req, res) => {
  const { invite_code } = req.body;
  const db = loadDb();
  const srv = db.servers.find(s => s.invite_code === invite_code);
  if (!srv) return res.status(404).json({ error: 'Invalid invite code' });
  if (db.server_members.find(m => m.server_id === srv.id && m.user_id === req.user.id)) return res.status(400).json({ error: 'Already a member' });
  db.server_members.push({ server_id: srv.id, user_id: req.user.id });
  saveDb(db);
  res.json(srv);
});

app.get('/api/servers/:id/channels', auth, (req, res) => {
  const db = loadDb();
  if (!db.server_members.find(m => m.server_id === req.params.id && m.user_id === req.user.id)) return res.status(403).json({ error: 'Not a member' });
  res.json(db.channels.filter(c => c.server_id === req.params.id));
});

app.post('/api/servers/:id/channels', auth, (req, res) => {
  const { name } = req.body;
  const db = loadDb();
  const srv = db.servers.find(s => s.id === req.params.id && s.owner_id === req.user.id);
  if (!srv) return res.status(403).json({ error: 'Not the owner' });
  const ch = { id: uuidv4(), server_id: req.params.id, name, created_at: Math.floor(Date.now() / 1000) };
  db.channels.push(ch);
  saveDb(db);
  res.json(ch);
});

app.get('/api/servers/:id/members', auth, (req, res) => {
  const db = loadDb();
  const memberIds = db.server_members.filter(m => m.server_id === req.params.id).map(m => m.user_id);
  res.json(db.users.filter(u => memberIds.includes(u.id)).map(u => ({ id: u.id, username: u.username })));
});

// ── Message routes ────────────────────────────────────────────────────────
app.get('/api/channels/:id/messages', auth, (req, res) => {
  const db = loadDb();
  const msgs = db.messages.filter(m => m.channel_id === req.params.id).slice(-100);
  res.json(msgs.map(m => ({ ...m, username: db.users.find(u => u.id === m.sender_id)?.username })));
});

app.get('/api/dms/:id/messages', auth, (req, res) => {
  const db = loadDb();
  const dm = db.dms.find(d => d.id === req.params.id && (d.user1_id === req.user.id || d.user2_id === req.user.id));
  if (!dm) return res.status(403).json({ error: 'Not authorized' });
  const msgs = db.messages.filter(m => m.dm_id === req.params.id).slice(-100);
  res.json(msgs.map(m => ({ ...m, username: db.users.find(u => u.id === m.sender_id)?.username })));
});

// ── Friends routes ────────────────────────────────────────────────────────
app.get('/api/friends', auth, (req, res) => {
  const db = loadDb();
  const myFriends = db.friends.filter(f => f.requester_id === req.user.id || f.receiver_id === req.user.id);
  res.json(myFriends.map(f => {
    const otherId = f.requester_id === req.user.id ? f.receiver_id : f.requester_id;
    const other = db.users.find(u => u.id === otherId);
    return { friend_id: f.id, id: other.id, username: other.username, status: f.status, direction: f.requester_id === req.user.id ? 'sent' : 'received' };
  }));
});

app.post('/api/friends/request', auth, (req, res) => {
  const { username } = req.body;
  const db = loadDb();
  const target = db.users.find(u => u.username === username);
  if (!target) return res.status(404).json({ error: 'User not found' });
  if (target.id === req.user.id) return res.status(400).json({ error: "Can't friend yourself" });
  const existing = db.friends.find(f => (f.requester_id === req.user.id && f.receiver_id === target.id) || (f.requester_id === target.id && f.receiver_id === req.user.id));
  if (existing) return res.status(400).json({ error: 'Already sent' });
  const f = { id: uuidv4(), requester_id: req.user.id, receiver_id: target.id, status: 'pending' };
  db.friends.push(f);
  saveDb(db);
  broadcast({ type: 'friend_request', to: target.id, from: { id: req.user.id, username: req.user.username } });
  res.json({ success: true });
});

app.post('/api/friends/:id/accept', auth, (req, res) => {
  const db = loadDb();
  const f = db.friends.find(f => f.id === req.params.id && f.receiver_id === req.user.id);
  if (!f) return res.status(404).json({ error: 'Not found' });
  f.status = 'accepted';
  saveDb(db);
  res.json({ success: true });
});

app.delete('/api/friends/:id', auth, (req, res) => {
  const db = loadDb();
  db.friends = db.friends.filter(f => !(f.id === req.params.id && (f.requester_id === req.user.id || f.receiver_id === req.user.id)));
  saveDb(db);
  res.json({ success: true });
});

// ── DM routes ─────────────────────────────────────────────────────────────
app.post('/api/dms', auth, (req, res) => {
  const { user_id } = req.body;
  const [u1, u2] = [req.user.id, user_id].sort();
  const db = loadDb();
  let dm = db.dms.find(d => d.user1_id === u1 && d.user2_id === u2);
  if (!dm) {
    dm = { id: uuidv4(), user1_id: u1, user2_id: u2, created_at: Math.floor(Date.now() / 1000) };
    db.dms.push(dm);
    saveDb(db);
  }
  res.json(dm);
});

app.get('/api/dms', auth, (req, res) => {
  const db = loadDb();
  const myDms = db.dms.filter(d => d.user1_id === req.user.id || d.user2_id === req.user.id);
  res.json(myDms.map(d => {
    const otherId = d.user1_id === req.user.id ? d.user2_id : d.user1_id;
    const other = db.users.find(u => u.id === otherId);
    return { ...d, other_username: other?.username };
  }));
});

// ── WebSocket ─────────────────────────────────────────────────────────────
const clients = new Map();

function broadcast(data, excludeId = null) {
  const msg = JSON.stringify(data);
  clients.forEach((ws, userId) => {
    if (userId !== excludeId && ws.readyState === WebSocket.OPEN) ws.send(msg);
  });
}

function sendTo(userId, data) {
  const ws = clients.get(userId);
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
}

wss.on('connection', (ws) => {
  let userId = null;
  ws.on('message', (raw) => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === 'auth') {
      try {
        const user = jwt.verify(msg.token, JWT_SECRET);
        userId = user.id; clients.set(userId, ws);
        ws.send(JSON.stringify({ type: 'authed', userId }));
      } catch { ws.send(JSON.stringify({ type: 'error', error: 'Invalid token' })); }
      return;
    }
    if (!userId) return;
    if (msg.type === 'message') {
      const db = loadDb();
      const id = uuidv4();
      const now = Math.floor(Date.now() / 1000);
      const user = db.users.find(u => u.id === userId);
      if (msg.channel_id) {
        db.messages.push({ id, channel_id: msg.channel_id, sender_id: userId, content: msg.content, created_at: now });
        saveDb(db);
        broadcast({ type: 'message', id, channel_id: msg.channel_id, sender_id: userId, username: user.username, content: msg.content, created_at: now });
      } else if (msg.dm_id) {
        const dm = db.dms.find(d => d.id === msg.dm_id && (d.user1_id === userId || d.user2_id === userId));
        if (!dm) return;
        db.messages.push({ id, dm_id: msg.dm_id, sender_id: userId, content: msg.content, created_at: now });
        saveDb(db);
        const otherId = dm.user1_id === userId ? dm.user2_id : dm.user1_id;
        const payload = { type: 'dm_message', id, dm_id: msg.dm_id, sender_id: userId, username: user.username, content: msg.content, created_at: now };
        sendTo(userId, payload); sendTo(otherId, payload);
      }
    }
  });
  ws.on('close', () => { if (userId) clients.delete(userId); });
});

server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
