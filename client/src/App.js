import { useState, useEffect, useRef, useCallback } from 'react';
import './App.css';

const API = process.env.REACT_APP_API_URL || 'http://localhost:3001';
const WS_URL = API.replace('http', 'ws');

function useApi(token) {
  const call = useCallback(async (method, path, body) => {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  }, [token]);
  return call;
}

// ── Auth screen ────────────────────────────────────────────────────────────
function AuthScreen({ onAuth }) {
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const api = useApi(null);

  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      const data = await api('POST', `/api/${mode}`, { username, password });
      localStorage.setItem('token', data.token);
      localStorage.setItem('user', JSON.stringify(data.user));
      onAuth(data.token, data.user);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-logo">💬</div>
        <h1>Nexus Chat</h1>
        <p className="auth-sub">Connect with anyone, anywhere</p>
        <div className="auth-tabs">
          <button className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>Sign in</button>
          <button className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')}>Create account</button>
        </div>
        <form onSubmit={submit}>
          <input placeholder="Username" value={username} onChange={e => setUsername(e.target.value)} autoFocus />
          <input type="password" placeholder="Password" value={password} onChange={e => setPassword(e.target.value)} />
          {error && <p className="error">{error}</p>}
          <button type="submit" className="btn-primary">{mode === 'login' ? 'Sign in' : 'Create account'}</button>
        </form>
        <p className="auth-note">Messages auto-delete after 7 days</p>
      </div>
    </div>
  );
}

// ── Message list ───────────────────────────────────────────────────────────
function MessageList({ messages, currentUserId }) {
  const endRef = useRef(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  if (!messages.length) return (
    <div className="empty-messages">
      <span>No messages yet — say hello! 👋</span>
    </div>
  );

  let lastDate = null;
  return (
    <div className="message-list">
      {messages.map(msg => {
        const date = new Date(msg.created_at * 1000).toLocaleDateString();
        const showDate = date !== lastDate;
        lastDate = date;
        const isMe = msg.sender_id === currentUserId;
        const time = new Date(msg.created_at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        return (
          <div key={msg.id}>
            {showDate && <div className="date-divider"><span>{date}</span></div>}
            <div className={`message ${isMe ? 'mine' : ''}`}>
              {!isMe && <div className="msg-avatar">{msg.username[0].toUpperCase()}</div>}
              <div className="msg-body">
                {!isMe && <span className="msg-username">{msg.username}</span>}
                <div className="msg-bubble">{msg.content}</div>
                <span className="msg-time">{time}</span>
              </div>
              {isMe && <div className="msg-avatar me">{msg.username[0].toUpperCase()}</div>}
            </div>
          </div>
        );
      })}
      <div ref={endRef} />
    </div>
  );
}

// ── Message input ──────────────────────────────────────────────────────────
function MessageInput({ onSend }) {
  const [text, setText] = useState('');
  const ref = useRef(null);

  function send() {
    if (!text.trim()) return;
    onSend(text.trim());
    setText('');
    ref.current?.focus();
  }

  return (
    <div className="message-input">
      <textarea
        ref={ref}
        value={text}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
        placeholder="Send a message..."
        rows={1}
      />
      <button onClick={send} className="send-btn" aria-label="Send">➤</button>
    </div>
  );
}

// ── Main App ───────────────────────────────────────────────────────────────
export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem('token'));
  const [user, setUser] = useState(() => { try { return JSON.parse(localStorage.getItem('user')); } catch { return null; } });
  const [servers, setServers] = useState([]);
  const [activeServer, setActiveServer] = useState(null);
  const [channels, setChannels] = useState([]);
  const [activeChannel, setActiveChannel] = useState(null);
  const [messages, setMessages] = useState([]);
  const [friends, setFriends] = useState([]);
  const [dms, setDms] = useState([]);
  const [activeDm, setActiveDm] = useState(null);
  const [view, setView] = useState('servers'); // servers | friends | dms
  const [modal, setModal] = useState(null);
  const [members, setMembers] = useState([]);
  const wsRef = useRef(null);
  const api = useApi(token);

  // WebSocket setup
  useEffect(() => {
    if (!token) return;
    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token }));
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === 'message') {
        setMessages(prev => {
          if (activeChannel?.id === msg.channel_id) return [...prev, msg];
          return prev;
        });
      }
      if (msg.type === 'dm_message') {
        setMessages(prev => {
          if (activeDm?.id === msg.dm_id) return [...prev, msg];
          return prev;
        });
      }
    };
    return () => ws.close();
  }, [token]); // eslint-disable-line

  // Load servers
  useEffect(() => {
    if (!token) return;
    api('GET', '/api/servers').then(setServers).catch(() => {});
    api('GET', '/api/friends').then(setFriends).catch(() => {});
    api('GET', '/api/dms').then(setDms).catch(() => {});
  }, [token, api]);

  // Load channels when server changes
  useEffect(() => {
    if (!activeServer) return;
    api('GET', `/api/servers/${activeServer.id}/channels`).then(chs => {
      setChannels(chs);
      if (chs.length) selectChannel(chs[0]);
    });
    api('GET', `/api/servers/${activeServer.id}/members`).then(setMembers);
  }, [activeServer]); // eslint-disable-line

  async function selectChannel(ch) {
    setActiveChannel(ch);
    setActiveDm(null);
    const msgs = await api('GET', `/api/channels/${ch.id}/messages`);
    setMessages(msgs);
  }

  async function selectDm(dm) {
    setActiveDm(dm);
    setActiveChannel(null);
    setActiveServer(null);
    const msgs = await api('GET', `/api/dms/${dm.id}/messages`);
    setMessages(msgs);
  }

  function sendMessage(content) {
    if (!wsRef.current) return;
    if (activeChannel) {
      wsRef.current.send(JSON.stringify({ type: 'message', channel_id: activeChannel.id, content }));
    } else if (activeDm) {
      wsRef.current.send(JSON.stringify({ type: 'message', dm_id: activeDm.id, content }));
    }
  }

  function logout() {
    localStorage.clear();
    setToken(null);
    setUser(null);
  }

  if (!token || !user) return <AuthScreen onAuth={(t, u) => { setToken(t); setUser(u); }} />;

  const pendingRequests = friends.filter(f => f.status === 'pending' && f.direction === 'received');

  return (
    <div className="app">
      {/* Modal */}
      {modal && (
        <Modal modal={modal} onClose={() => setModal(null)} api={api}
          onServerCreated={s => { setServers(p => [...p, s]); setModal(null); }}
          onJoined={s => { setServers(p => [...p, s]); setModal(null); }}
          onFriendRequest={() => { api('GET', '/api/friends').then(setFriends); setModal(null); }}
          onChannelCreated={c => { setChannels(p => [...p, c]); setModal(null); }}
          activeServer={activeServer}
          serverInviteCode={activeServer?.invite_code}
        />
      )}

      {/* Server sidebar */}
      <div className="sidebar-servers">
        <button className={`server-icon home ${view === 'dms' ? 'active' : ''}`} title="Direct messages" onClick={() => { setView('dms'); setActiveServer(null); setActiveChannel(null); }}>💬</button>
        <button className={`server-icon home ${view === 'friends' ? 'active' : ''}`} title="Friends" onClick={() => { setView('friends'); setActiveServer(null); setActiveChannel(null); }}>
          👥{pendingRequests.length > 0 && <span className="badge">{pendingRequests.length}</span>}
        </button>
        <div className="server-divider" />
        {servers.map(s => (
          <button key={s.id} className={`server-icon ${activeServer?.id === s.id ? 'active' : ''}`} title={s.name}
            onClick={() => { setActiveServer(s); setView('servers'); }}>
            {s.name[0].toUpperCase()}
          </button>
        ))}
        <button className="server-icon add" title="Create or join server" onClick={() => setModal('server')}>+</button>
      </div>

      {/* Channel / friends sidebar */}
      <div className="sidebar-channels">
        {view === 'servers' && activeServer && (
          <>
            <div className="sidebar-header">
              <span>{activeServer.name}</span>
              {activeServer.owner_id === user.id && (
                <button className="icon-btn" title="Add channel" onClick={() => setModal('channel')}>+</button>
              )}
            </div>
            <div className="sidebar-section-label">Channels</div>
            {channels.map(ch => (
              <button key={ch.id} className={`channel-item ${activeChannel?.id === ch.id ? 'active' : ''}`} onClick={() => selectChannel(ch)}>
                # {ch.name}
              </button>
            ))}
            <div className="sidebar-section-label">Members</div>
            {members.map(m => (
              <div key={m.id} className="member-item">
                <div className="member-dot" />
                {m.username}
              </div>
            ))}
            <div className="sidebar-footer">
              <span className="invite-code">Invite: {activeServer.invite_code}</span>
            </div>
          </>
        )}

        {view === 'friends' && (
          <>
            <div className="sidebar-header">
              <span>Friends</span>
              <button className="icon-btn" onClick={() => setModal('friend')}>+</button>
            </div>
            {pendingRequests.length > 0 && (
              <>
                <div className="sidebar-section-label">Pending ({pendingRequests.length})</div>
                {pendingRequests.map(f => (
                  <div key={f.friend_id} className="friend-item">
                    <div className="friend-avatar">{f.username[0].toUpperCase()}</div>
                    <span>{f.username}</span>
                    <button className="accept-btn" onClick={async () => {
                      await api('POST', `/api/friends/${f.friend_id}/accept`);
                      const updated = await api('GET', '/api/friends');
                      setFriends(updated);
                    }}>✓</button>
                  </div>
                ))}
              </>
            )}
            <div className="sidebar-section-label">Friends</div>
            {friends.filter(f => f.status === 'accepted').map(f => (
              <div key={f.friend_id} className="friend-item">
                <div className="friend-avatar">{f.username[0].toUpperCase()}</div>
                <span>{f.username}</span>
                <button className="dm-btn" title="Send DM" onClick={async () => {
                  const dm = await api('POST', '/api/dms', { user_id: f.id });
                  const updated = await api('GET', '/api/dms');
                  setDms(updated);
                  setView('dms');
                  selectDm({ ...dm, other_username: f.username });
                }}>💬</button>
              </div>
            ))}
            {friends.filter(f => f.status === 'accepted').length === 0 && pendingRequests.length === 0 && (
              <p className="empty-hint">No friends yet. Add someone with the + button!</p>
            )}
          </>
        )}

        {view === 'dms' && (
          <>
            <div className="sidebar-header"><span>Messages</span></div>
            {dms.map(dm => (
              <button key={dm.id} className={`channel-item ${activeDm?.id === dm.id ? 'active' : ''}`} onClick={() => selectDm(dm)}>
                @ {dm.other_username}
              </button>
            ))}
            {dms.length === 0 && <p className="empty-hint">No DMs yet. Friend someone and message them!</p>}
          </>
        )}

        <div className="user-bar">
          <div className="user-avatar">{user.username[0].toUpperCase()}</div>
          <span className="user-name">{user.username}</span>
          <button className="logout-btn" onClick={logout} title="Sign out">⏻</button>
        </div>
      </div>

      {/* Main chat area */}
      <div className="main">
        {(activeChannel || activeDm) ? (
          <>
            <div className="chat-header">
              <span className="chat-title">
                {activeChannel ? `# ${activeChannel.name}` : `@ ${activeDm.other_username}`}
              </span>
              {activeChannel && <span className="chat-sub">Messages auto-delete after 7 days</span>}
            </div>
            <MessageList messages={messages} currentUserId={user.id} />
            <MessageInput onSend={sendMessage} />
          </>
        ) : (
          <div className="welcome">
            <div className="welcome-icon">💬</div>
            <h2>Welcome to Nexus Chat</h2>
            <p>Pick a channel or DM to start chatting</p>
            {servers.length === 0 && (
              <button className="btn-primary" onClick={() => setModal('server')}>Create your first server</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Modal ──────────────────────────────────────────────────────────────────
function Modal({ modal, onClose, api, onServerCreated, onJoined, onFriendRequest, onChannelCreated, activeServer, serverInviteCode }) {
  const [tab, setTab] = useState('create');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [username, setUsername] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      if (modal === 'server') {
        if (tab === 'create') {
          const s = await api('POST', '/api/servers', { name });
          onServerCreated(s);
        } else {
          const s = await api('POST', '/api/servers/join', { invite_code: code });
          onJoined(s);
        }
      } else if (modal === 'friend') {
        await api('POST', '/api/friends/request', { username });
        onFriendRequest();
      } else if (modal === 'channel') {
        const c = await api('POST', `/api/servers/${activeServer.id}/channels`, { name });
        onChannelCreated(c);
      }
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <button className="modal-close" onClick={onClose}>✕</button>
        {modal === 'server' && (
          <>
            <h2>{tab === 'create' ? 'Create a server' : 'Join a server'}</h2>
            <div className="auth-tabs">
              <button className={tab === 'create' ? 'active' : ''} onClick={() => setTab('create')}>Create</button>
              <button className={tab === 'join' ? 'active' : ''} onClick={() => setTab('join')}>Join</button>
            </div>
            <form onSubmit={submit}>
              {tab === 'create' ? (
                <input placeholder="Server name" value={name} onChange={e => setName(e.target.value)} autoFocus />
              ) : (
                <input placeholder="Invite code" value={code} onChange={e => setCode(e.target.value)} autoFocus />
              )}
              {error && <p className="error">{error}</p>}
              <button type="submit" className="btn-primary">{tab === 'create' ? 'Create server' : 'Join server'}</button>
            </form>
          </>
        )}
        {modal === 'friend' && (
          <>
            <h2>Add a friend</h2>
            <form onSubmit={submit}>
              <input placeholder="Enter their username" value={username} onChange={e => setUsername(e.target.value)} autoFocus />
              {error && <p className="error">{error}</p>}
              <button type="submit" className="btn-primary">Send request</button>
            </form>
          </>
        )}
        {modal === 'channel' && (
          <>
            <h2>Create a channel</h2>
            <form onSubmit={submit}>
              <input placeholder="Channel name" value={name} onChange={e => setName(e.target.value)} autoFocus />
              {error && <p className="error">{error}</p>}
              <button type="submit" className="btn-primary">Create channel</button>
            </form>
            {serverInviteCode && (
              <div className="invite-section">
                <p>Invite code for this server:</p>
                <div className="invite-row">
                  <code>{serverInviteCode}</code>
                  <button onClick={() => { navigator.clipboard.writeText(serverInviteCode); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
                    {copied ? '✓ Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
