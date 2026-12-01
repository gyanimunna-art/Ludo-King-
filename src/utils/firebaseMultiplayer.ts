import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  GameRoom,
  GameSubMode,
  LobbyType,
  PlayerColor,
  UserProfile,
} from '../types/game';
import {
  SAFE_TRACK_INDICES,
  checkPlayerWon,
  chooseSmartTokenMove,
  getGlobalTrackIndex,
  getInitialTokensForMode,
  getMovableTokenIndices,
  getOppositeColor,
} from './ludoEngine';

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

const TURN_DURATION_MS = 14000;

const BOT_PROFILES = [
  { name: 'Rahul Sharma', avatar: '/assets/ludo/avatar_p4.png', coins: 8450, diamonds: 150 },
  { name: 'Priya Verma', avatar: '/assets/ludo/avatar_tyra.png', coins: 12400, diamonds: 210 },
  { name: 'Vikram Singh', avatar: '/assets/ludo/avatar_p2.png', coins: 6320, diamonds: 95 },
];

let lastMonotonicTs = 0;
export function nextMonotonicTimestamp(): number {
  const now = Date.now();
  lastMonotonicTs = Math.max(now, lastMonotonicTs + 1);
  return lastMonotonicTs;
}

function sanitizeData<T>(obj: T): Record<string, unknown> {
  return JSON.parse(
    JSON.stringify({
      ...obj,
      updatedAt: nextMonotonicTimestamp(),
    })
  );
}

export async function saveUserToFirestore(user: UserProfile): Promise<void> {
  try {
    const userRef = doc(db, 'users', user.id);
    await setDoc(userRef, sanitizeData(user));
  } catch (err) {
    console.error('Firestore saveUser error:', err);
  }
}

export async function getUserFromFirestore(userId: string): Promise<UserProfile | null> {
  try {
    const clean = (userId || '').trim();
    if (!clean) return null;
    const snap = await getDoc(doc(db, 'users', clean));
    if (!snap.exists()) return null;
    return snap.data() as UserProfile;
  } catch (err) {
    console.error('Firestore getUser error:', err);
    return null;
  }
}

export async function saveRoomToFirestore(room: GameRoom): Promise<void> {
  try {
    const stamped = sanitizeData(room);
    room.updatedAt = stamped.updatedAt as number;
    const roomRef = doc(db, 'rooms', room.code);
    await setDoc(roomRef, stamped);
  } catch (err) {
    console.error('Firestore saveRoom error:', err);
  }
}

function commitRoomUpdate(
  room: GameRoom,
  onLocalUpdate?: (updated: GameRoom) => void
): void {
  room.updatedAt = nextMonotonicTimestamp();
  const clone: GameRoom = JSON.parse(JSON.stringify(room));
  if (onLocalUpdate) {
    onLocalUpdate(clone);
  }
  if (room.type === 'FRIENDS' || room.type === 'TEAM_UP') {
    void saveRoomToFirestore(clone);
  }
}

export async function getRoomFromFirestore(code: string): Promise<GameRoom | null> {
  try {
    const clean = (code || '').trim();
    if (!clean) return null;
    const snap = await getDoc(doc(db, 'rooms', clean));
    if (!snap.exists()) return null;
    return snap.data() as GameRoom;
  } catch (err) {
    console.error('Firestore getRoom error:', err);
    return null;
  }
}

export function subscribeToFirestoreRoom(
  code: string,
  onUpdate: (room: GameRoom) => void
): Unsubscribe {
  const roomRef = doc(db, 'rooms', code);
  return onSnapshot(
    roomRef,
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as GameRoom;
        onUpdate(data);
      }
    },
    (err) => {
      console.error('Firestore room snapshot error:', err);
    }
  );
}

export function assignNextPlayerColor(room: GameRoom): PlayerColor {
  if (room.players.length === 1) {
    return getOppositeColor(room.players[0].color);
  }
  const used = new Set(room.players.map((p) => p.color));
  const allColors: PlayerColor[] = ['blue', 'green', 'red', 'yellow'];
  return allColors.find((c) => !used.has(c)) || 'green';
}

export function createRoomClientSide(
  user: UserProfile,
  opts: {
    mode: 'online' | 'friends' | 'computer' | 'passnplay' | 'teamup';
    subMode: GameSubMode;
    maxPlayers: 2 | 3 | 4 | 5 | 6;
    entryAmount: number;
    hostColor: PlayerColor;
    passNPlayNames?: string[];
  }
): GameRoom {
  const code = Math.floor(1000000 + Math.random() * 90000000)
    .toString()
    .padStart(8, '0')
    .slice(0, 8);
  const modeMap: Record<string, LobbyType> = {
    online: 'ONLINE',
    friends: 'FRIENDS',
    computer: 'COMPUTER',
    passnplay: 'PASS_N_PLAY',
    teamup: 'TEAM_UP',
  };
  const type: LobbyType = modeMap[opts.mode] || 'FRIENDS';
  const maxP: 2 | 4 = opts.maxPlayers >= 3 ? 4 : 2;
  const hostName =
    type === 'PASS_N_PLAY' && opts.passNPlayNames?.[0]?.trim()
      ? opts.passNPlayNames[0].trim()
      : user.name;

  const created: GameRoom = {
    code,
    type,
    gameMode: opts.subMode,
    maxPlayers: maxP,
    entryAmount: opts.entryAmount,
    winAmount:
      maxP === 2
        ? Math.round(opts.entryAmount * 1.9)
        : Math.round(opts.entryAmount * 3.6),
    voiceChat: false,
    status:
      type === 'ONLINE'
        ? 'MATCHMAKING'
        : type === 'FRIENDS' || type === 'TEAM_UP'
        ? 'WAITING'
        : 'PLAYING',
    hostId: user.id,
    players: [
      {
        id: user.id,
        name: hostName,
        avatar: user.avatar,
        color: opts.hostColor,
        isBot: false,
        isConnected: true,
        coins: Math.max(0, user.coins - opts.entryAmount),
        diamonds: user.diamonds,
        tokens: getInitialTokensForMode(opts.subMode),
        kills: 0,
        autoPlay: false,
        missedTurns: 0,
      },
    ],
    turnIndex: 0,
    diceValue: null,
    isRolling: false,
    isMoving: false,
    hasRolled: false,
    consecutiveSixes: 0,
    turnDeadline: Date.now() + TURN_DURATION_MS,
    winnerId: null,
    updatedAt: nextMonotonicTimestamp(),
  };

  if (type === 'COMPUTER' || type === 'PASS_N_PLAY') {
    const needed = maxP - 1;
    for (let i = 0; i < needed; i++) {
      const nextColor = assignNextPlayerColor(created);
      const botInfo = BOT_PROFILES[i % BOT_PROFILES.length];
      const customName = opts.passNPlayNames?.[i + 1]?.trim();
      created.players.push({
        id: type === 'COMPUTER' ? `bot_${i + 1}_${code}` : `local_${i + 2}_${code}`,
        name:
          type === 'COMPUTER'
            ? `Computer ${i + 1}`
            : customName || `Player ${i + 2}`,
        avatar: botInfo.avatar,
        color: nextColor,
        isBot: type === 'COMPUTER',
        isConnected: true,
        coins: botInfo.coins,
        diamonds: botInfo.diamonds,
        tokens: getInitialTokensForMode(opts.subMode),
        kills: 0,
        autoPlay: false,
        missedTurns: 0,
      });
    }
    created.status = 'PLAYING';
    created.turnDeadline = Date.now() + TURN_DURATION_MS;
  }

  return created;
}

export async function joinRoomInFirestore(
  code: string,
  user: UserProfile,
  preferredColor?: PlayerColor
): Promise<{ ok: boolean; room?: GameRoom; error?: string }> {
  const cleanCode = (code || '').trim();
  const room = await getRoomFromFirestore(cleanCode);
  if (!room) {
    return { ok: false, error: 'Invalid private room code!' };
  }

  const existing = room.players.find((p) => p.id === user.id);
  if (existing) {
    existing.isConnected = true;
    await saveRoomToFirestore(room);
    return { ok: true, room };
  }

  if (room.players.length >= room.maxPlayers || room.status === 'FINISHED') {
    return { ok: false, error: 'Room is already full or finished!' };
  }

  const assignedColor: PlayerColor =
    room.players.length === 1
      ? getOppositeColor(room.players[0].color)
      : preferredColor && !room.players.some((p) => p.color === preferredColor)
      ? preferredColor
      : assignNextPlayerColor(room);

  room.players.push({
    id: user.id,
    name: user.name,
    avatar: user.avatar,
    color: assignedColor,
    isBot: false,
    isConnected: true,
    coins: Math.max(0, user.coins - room.entryAmount),
    diamonds: user.diamonds,
    tokens: getInitialTokensForMode(room.gameMode),
    kills: 0,
    autoPlay: false,
    missedTurns: 0,
  });

  await saveRoomToFirestore(room);
  return { ok: true, room };
}

export async function startRoomInFirestore(code: string): Promise<GameRoom | null> {
  const room = await getRoomFromFirestore(code);
  if (!room) return null;
  room.status = 'PLAYING';
  room.turnDeadline = Date.now() + TURN_DURATION_MS;
  await saveRoomToFirestore(room);
  return room;
}

const activeRollTimeouts = new Map<string, ReturnType<typeof setTimeout>>();
const activePostRollTimeouts = new Map<string, ReturnType<typeof setTimeout>>();

export async function rollDiceInFirestore(
  roomSnapshot: GameRoom,
  playerId: string,
  forcedValue?: number,
  onLocalUpdate?: (room: GameRoom) => void
): Promise<void> {
  const room: GameRoom = JSON.parse(JSON.stringify(roomSnapshot));
  if (room.status !== 'PLAYING') return;
  const currentPlayer = room.players[room.turnIndex];
  if (!currentPlayer || currentPlayer.id !== playerId) return;
  if (room.hasRolled || room.isRolling || room.isMoving) return;

  const prevRollTimer = activeRollTimeouts.get(room.code);
  if (prevRollTimer) {
    clearTimeout(prevRollTimer);
    activeRollTimeouts.delete(room.code);
  }
  const prevPostTimer = activePostRollTimeouts.get(room.code);
  if (prevPostTimer) {
    clearTimeout(prevPostTimer);
    activePostRollTimeouts.delete(room.code);
  }

  let rolled = forcedValue;
  if (!rolled || rolled < 1 || rolled > 6) {
    if (room.forcedNextDice && room.forcedNextDice[playerId]) {
      rolled = room.forcedNextDice[playerId];
      delete room.forcedNextDice[playerId];
    } else {
      const allInBase = currentPlayer.tokens.every((t) => t === -1);
      rolled =
        allInBase && Math.random() < 0.38 ? 6 : Math.floor(Math.random() * 6) + 1;
    }
  } else if (room.forcedNextDice && room.forcedNextDice[playerId]) {
    delete room.forcedNextDice[playerId];
  }

  room.isRolling = true;
  room.diceValue = rolled;
  commitRoomUpdate(room, onLocalUpdate);

  const rollTimer = setTimeout(() => {
    activeRollTimeouts.delete(room.code);
    if (rolled === 6) {
      room.consecutiveSixes += 1;
      if (room.consecutiveSixes >= 3) {
        room.isRolling = false;
        room.diceValue = 6;
        room.hasRolled = true;
        room.lastEvent = {
          type: 'ROLL',
          playerId,
          diceValue: 6,
          details: 'Three 6s! Turn skipped',
          timestamp: Date.now(),
        };
        commitRoomUpdate(room, onLocalUpdate);
        const postTimer = setTimeout(() => {
          activePostRollTimeouts.delete(room.code);
          room.turnIndex = (room.turnIndex + 1) % room.players.length;
          room.consecutiveSixes = 0;
          room.diceValue = null;
          room.hasRolled = false;
          room.isRolling = false;
          room.isMoving = false;
          room.turnDeadline = Date.now() + TURN_DURATION_MS;
          commitRoomUpdate(room, onLocalUpdate);
        }, 700);
        activePostRollTimeouts.set(room.code, postTimer);
        return;
      }
    } else {
      room.consecutiveSixes = 0;
    }

    room.isRolling = false;
    room.diceValue = rolled;
    room.hasRolled = true;
    room.turnDeadline = Date.now() + TURN_DURATION_MS;
    room.lastEvent = {
      type: 'ROLL',
      playerId,
      diceValue: rolled,
      timestamp: Date.now(),
    };

    const movable = getMovableTokenIndices(currentPlayer, rolled);
    const uniqueMovablePositions = new Set(movable.map((idx) => currentPlayer.tokens[idx]));
    const isSingleAutoMove =
      movable.length === 1 ||
      (movable.length > 1 && uniqueMovablePositions.size === 1 && !uniqueMovablePositions.has(-1));

    commitRoomUpdate(room, onLocalUpdate);

    if (movable.length === 0) {
      const postTimer = setTimeout(() => {
        activePostRollTimeouts.delete(room.code);
        room.turnIndex = (room.turnIndex + 1) % room.players.length;
        room.consecutiveSixes = 0;
        room.diceValue = null;
        room.hasRolled = false;
        room.isRolling = false;
        room.isMoving = false;
        room.turnDeadline = Date.now() + TURN_DURATION_MS;
        commitRoomUpdate(room, onLocalUpdate);
      }, 720);
      activePostRollTimeouts.set(room.code, postTimer);
    } else if (isSingleAutoMove) {
      const postTimer = setTimeout(() => {
        activePostRollTimeouts.delete(room.code);
        void moveTokenInFirestore(room, playerId, movable[0], onLocalUpdate);
      }, 360);
      activePostRollTimeouts.set(room.code, postTimer);
    } else if (currentPlayer.isBot || currentPlayer.autoPlay) {
      const chosen = chooseSmartTokenMove(room, currentPlayer, rolled);
      if (chosen !== null) {
        const postTimer = setTimeout(() => {
          activePostRollTimeouts.delete(room.code);
          void moveTokenInFirestore(room, playerId, chosen, onLocalUpdate);
        }, 420);
        activePostRollTimeouts.set(room.code, postTimer);
      }
    }
  }, 340);
  activeRollTimeouts.set(room.code, rollTimer);
}

export async function moveTokenInFirestore(
  roomSnapshot: GameRoom,
  playerId: string,
  tokenIndex: number,
  onLocalUpdate?: (room: GameRoom) => void
): Promise<void> {
  const room: GameRoom = JSON.parse(JSON.stringify(roomSnapshot));
  if (room.status !== 'PLAYING') return;
  const currentPlayer = room.players[room.turnIndex];
  if (!currentPlayer || currentPlayer.id !== playerId) return;
  if (!room.hasRolled || room.diceValue === null || room.isRolling || room.isMoving) return;

  const dice = room.diceValue;
  const movable = getMovableTokenIndices(currentPlayer, dice);
  if (!movable.includes(tokenIndex)) return;

  const startPos = currentPlayer.tokens[tokenIndex];
  if (startPos === -1 && dice !== 6) return;

  const targetPos = startPos === -1 ? 0 : startPos + dice;
  if (targetPos > 56) return;
  const totalSteps = startPos === -1 ? 1 : dice;

  room.hasRolled = false;
  room.isMoving = true;

  // Step-by-step hop animation without blocking on mobile network roundtrips
  for (let step = 1; step <= totalSteps; step++) {
    const nextStepPos = startPos === -1 ? 0 : startPos + step;
    currentPlayer.tokens[tokenIndex] = nextStepPos;

    if (step < totalSteps) {
      room.lastEvent = {
        type: 'MOVE',
        playerId: currentPlayer.id,
        tokenIndex,
        diceValue: 1,
        timestamp: Date.now(),
      };
      commitRoomUpdate(room, onLocalUpdate);
      await new Promise((r) => setTimeout(r, 155));
    }
  }

  room.isMoving = false;
  const nextPos = targetPos;
  let capturedSomeone = false;
  const reachedHome = nextPos === 56;
  let landedOnSafeStar = false;

  if (nextPos >= 0 && nextPos <= 50) {
    const targetGlobal = getGlobalTrackIndex(currentPlayer.color, nextPos);
    if (startPos >= 0 && targetGlobal !== null && SAFE_TRACK_INDICES.has(targetGlobal)) {
      landedOnSafeStar = true;
    }
    if (targetGlobal !== null && !SAFE_TRACK_INDICES.has(targetGlobal)) {
      for (const other of room.players) {
        if (other.id === currentPlayer.id) continue;
        const matchingIndices: number[] = [];
        other.tokens.forEach((tPos, tIdx) => {
          if (getGlobalTrackIndex(other.color, tPos) === targetGlobal) {
            matchingIndices.push(tIdx);
          }
        });
        if (matchingIndices.length === 1) {
          other.tokens[matchingIndices[0]] = -1;
          capturedSomeone = true;
          currentPlayer.kills += 1;
        }
      }
    }
  }

  if (checkPlayerWon(currentPlayer, room.gameMode)) {
    room.status = 'FINISHED';
    room.winnerId = currentPlayer.id;
    room.lastEvent = {
      type: 'WIN',
      playerId: currentPlayer.id,
      tokenIndex,
      diceValue: dice,
      timestamp: Date.now(),
    };
    commitRoomUpdate(room, onLocalUpdate);
    return;
  }

  room.lastEvent = {
    type: capturedSomeone
      ? 'CAPTURE'
      : reachedHome
      ? 'HOME'
      : landedOnSafeStar
      ? 'SAFE_STAR'
      : 'MOVE',
    playerId: currentPlayer.id,
    tokenIndex,
    diceValue: dice,
    timestamp: Date.now(),
  };

  const extraTurn = dice === 6 || capturedSomeone || reachedHome;
  commitRoomUpdate(room, onLocalUpdate);

  setTimeout(() => {
    if (!extraTurn) {
      room.turnIndex = (room.turnIndex + 1) % room.players.length;
      room.consecutiveSixes = 0;
    }
    room.diceValue = null;
    room.hasRolled = false;
    room.isRolling = false;
    room.isMoving = false;
    room.turnDeadline = Date.now() + TURN_DURATION_MS;
    commitRoomUpdate(room, onLocalUpdate);
  }, 280);
}
