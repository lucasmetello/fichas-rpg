/**
 * Mesa ao Vivo P2P (WebRTC via PeerJS CDN — zero backend, 100% grátis no GitHub Pages).
 * - Modo Mestre (Host): cria uma sala com código curto e acompanha PV/PM/Sanidade,
 *   condições e rolagens de dados de todos os jogadores conectados em tempo real.
 * - Modo Jogador (Client): entra na sala pelo código e envia automaticamente
 *   atualizações de status e rolagens de dados.
 */

const PEERJS_CDN = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
const ROOM_PREFIX = 'fichas-rpg-mesa-';

let peerJsLoaded = null;

function loadPeerJs() {
  if (window.Peer) return Promise.resolve(window.Peer);
  if (!peerJsLoaded) {
    peerJsLoaded = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = PEERJS_CDN;
      script.async = true;
      script.onload = () => (window.Peer ? resolve(window.Peer) : reject(new Error('PeerJS não carregou.')));
      script.onerror = () => reject(new Error('Falha ao carregar biblioteca P2P (PeerJS). Verifique sua conexão.'));
      document.head.appendChild(script);
    });
  }
  return peerJsLoaded;
}

function randomRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function createLiveTable({ onUpdate, onToast }) {
  let peer = null;
  let mode = 'idle'; // 'idle' | 'host' | 'player'
  let roomCode = '';
  let hostConn = null;
  const hostConnections = new Map(); // peerId -> DataConnection
  const players = new Map(); // peerId -> playerState
  const rollFeed = [];

  function notify() {
    if (onUpdate) {
      onUpdate({
        mode,
        roomCode,
        connected: mode === 'host' ? Boolean(peer && !peer.destroyed) : Boolean(hostConn && hostConn.open),
        players: Array.from(players.values()),
        rollFeed: [...rollFeed],
      });
    }
  }

  function pushRollToFeed(entry) {
    rollFeed.unshift(entry);
    if (rollFeed.length > 40) rollFeed.pop();
    notify();
  }

  async function hostRoom(customCode = '') {
    disconnect();
    const Peer = await loadPeerJs();
    roomCode = (customCode || randomRoomCode()).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || randomRoomCode();

    return new Promise((resolve, reject) => {
      peer = new Peer(`${ROOM_PREFIX}${roomCode}`);
      mode = 'host';

      peer.on('open', () => {
        notify();
        resolve(roomCode);
      });

      peer.on('connection', (conn) => {
        hostConnections.set(conn.peer, conn);
        conn.on('data', (msg) => {
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'state') {
            players.set(conn.peer, {
              peerId: conn.peer,
              ...msg.payload,
              updatedAt: Date.now(),
            });
            notify();
          } else if (msg.type === 'roll') {
            pushRollToFeed({
              ...msg.payload,
              peerId: conn.peer,
              timestamp: Date.now(),
            });
            // Reenvia a rolagem para os outros jogadores da mesa
            for (const [id, c] of hostConnections.entries()) {
              if (id !== conn.peer && c.open) {
                c.send(msg);
              }
            }
          }
        });

        conn.on('close', () => {
          hostConnections.delete(conn.peer);
          players.delete(conn.peer);
          notify();
        });
      });

      peer.on('error', (err) => {
        console.error('PeerJS Host error:', err);
        if (onToast) onToast(`Erro P2P: ${err.type || err.message}`, 'error');
        reject(err);
      });
    });
  }

  async function joinRoom(code, initialState = null) {
    const cleanCode = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!cleanCode) throw new Error('Informe o código da sala do Mestre.');

    disconnect();
    const Peer = await loadPeerJs();
    roomCode = cleanCode;
    mode = 'player';

    return new Promise((resolve, reject) => {
      peer = new Peer();

      peer.on('open', () => {
        hostConn = peer.connect(`${ROOM_PREFIX}${roomCode}`, { reliable: true });

        hostConn.on('open', () => {
          if (initialState) {
            sendPlayerState(initialState);
          }
          notify();
          resolve(roomCode);
        });

        hostConn.on('data', (msg) => {
          if (msg?.type === 'roll') {
            pushRollToFeed(msg.payload);
          }
        });

        hostConn.on('close', () => {
          if (onToast) onToast('Desconectado da sala do Mestre.');
          mode = 'idle';
          hostConn = null;
          notify();
        });

        hostConn.on('error', (err) => {
          reject(err);
        });
      });

      peer.on('error', (err) => {
        console.error('PeerJS Player error:', err);
        if (onToast) onToast(`Não foi possível conectar à sala ${cleanCode}.`, 'error');
        mode = 'idle';
        notify();
        reject(err);
      });
    });
  }

  function sendPlayerState(payload) {
    if (mode === 'player' && hostConn && hostConn.open) {
      hostConn.send({ type: 'state', payload });
    }
  }

  function broadcastRoll(rollObj, playerName = 'Jogador') {
    const payload = {
      playerName,
      label: rollObj.label,
      expression: rollObj.expression,
      total: rollObj.total,
      breakdown: rollObj.breakdown,
      isCrit: rollObj.isCrit,
      isFumble: rollObj.isFumble,
      timestamp: Date.now(),
    };
    if (mode === 'player' && hostConn && hostConn.open) {
      hostConn.send({ type: 'roll', payload });
      pushRollToFeed(payload);
    } else if (mode === 'host') {
      pushRollToFeed(payload);
      for (const c of hostConnections.values()) {
        if (c.open) c.send({ type: 'roll', payload });
      }
    }
  }

  function disconnect() {
    if (hostConn) {
      try {
        hostConn.close();
      } catch {}
      hostConn = null;
    }
    for (const c of hostConnections.values()) {
      try {
        c.close();
      } catch {}
    }
    hostConnections.clear();
    players.clear();
    if (peer) {
      try {
        peer.destroy();
      } catch {}
      peer = null;
    }
    mode = 'idle';
    roomCode = '';
    notify();
  }

  function getState() {
    return {
      mode,
      roomCode,
      connected: mode === 'host' ? Boolean(peer && !peer.destroyed) : Boolean(hostConn && hostConn.open),
      players: Array.from(players.values()),
      rollFeed: [...rollFeed],
    };
  }

  return {
    hostRoom,
    joinRoom,
    sendPlayerState,
    broadcastRoll,
    disconnect,
    getState,
  };
}
