import React, { useState, useEffect, useRef, useCallback } from 'react';
import { UserProfile, GameRoom, GameSubMode, PlayerColor } from './types/game';
import { soundManager } from './utils/soundManager';
import {
  getInitialTokensForMode,
  getOppositeColor,
} from './utils/ludoEngine';
import {
  saveUserToFirestore,
  getUserFromFirestore,
  saveRoomToFirestore,
  joinRoomInFirestore,
  subscribeToFirestoreRoom,
  rollDiceInFirestore,
  moveTokenInFirestore,
  createRoomClientSide,
  assignNextPlayerColor,
  nextMonotonicTimestamp,
} from './utils/firebaseMultiplayer';
import { FloatingController } from './components/FloatingController';
import { RegistrationModal } from './components/RegistrationModal';
import {
  TopBarOverlay,
  ProfileModal,
  StoreModal,
  SettingsModal,
  ExclusiveSaleModal,
  DiamondSpinModal,
  SeasonOfLightsModal,
  EventTabView,
  AddaModal,
  InventoryTabView,
  SocialTabView,
} from './components/ModalsAndTabs';
import {
  OnlineSetupModal,
  FriendsSetupModal,
  TeamUpSetupModal,
  ComputerSetupModal,
  PassNPlaySetupModal,
  RedRoomLobbyScreen,
} from './components/GameModeModals';
import { LudoBoardView } from './components/LudoBoardView';

type BootStage = 'gametion' | 'ludoking' | 'ready';
type BottomTab = 'home' | 'event' | 'adda' | 'inventory' | 'social';
type ActiveModal =
  | null
  | 'profile'
  | 'store_coins'
  | 'store_diamonds'
  | 'settings'
  | 'exclusive_sale'
  | 'diamond_spin'
  | 'season_lights'
  | 'adda_popup'
  | 'online_setup'
  | 'friends_setup'
  | 'teamup_setup'
  | 'computer_setup'
  | 'passnplay_setup';

const PRELOAD_IMAGES = [
  '/assets/ludo/screens/home_screen.jpg',
  '/assets/ludo/screens/game_board_clean.jpg',
  '/assets/ludo/screens/settings_modal.jpg',
  '/assets/ludo/screens/statistics_modal.jpg',
  '/assets/ludo/screens/edit_profile_modal.jpg',
  '/assets/ludo/screens/online_step1.jpg',
  '/assets/ludo/screens/online_step2.jpg',
  '/assets/ludo/screens/online_searching.jpg',
  '/assets/ludo/screens/friends_create_step1.jpg',
  '/assets/ludo/screens/friends_create_step2.jpg',
  '/assets/ludo/screens/friends_join_tab.jpg',
  '/assets/ludo/screens/friends_room_lobby.jpg',
  '/assets/ludo/screens/computer_setup.jpg',
  '/assets/ludo/screens/passnplay_setup.jpg',
  '/assets/ludo/screens/teamup_setup.jpg',
  '/assets/ludo/screens/store_coins.jpg',
  '/assets/ludo/screens/store_diamonds.jpg',
  '/assets/ludo/screens/event_tab.jpg',
  '/assets/ludo/screens/inventory_tab.jpg',
  '/assets/ludo/screens/social_friends.jpg',
];

function persistLocalUserProfile(profile: UserProfile): void {
  try {
    localStorage.setItem('ludo_king_guest_id', profile.id);
    if (profile.isRegistered) {
      localStorage.setItem('ludo_king_registered_v1', 'true');
    }
    localStorage.setItem('ludo_king_user_profile', JSON.stringify(profile));
  } catch {
    // ignore storage quota errors
  }
}

function getOrCreateLocalFallbackUser(): UserProfile {
  let savedId = localStorage.getItem('ludo_king_guest_id');
  if (!savedId || savedId.length !== 24) {
    const randHex = Array.from({ length: 20 }, () =>
      Math.floor(Math.random() * 16).toString(16)
    ).join('');
    savedId = '69b8' + randHex;
    localStorage.setItem('ludo_king_guest_id', savedId);
  }

  const isReg = localStorage.getItem('ludo_king_registered_v1') === 'true';
  const baseUser: UserProfile = {
    id: savedId,
    name: 'Hammer',
    isRegistered: isReg,
    avatar: '/assets/ludo/avatar_hammer.png',
    country: 'India',
    statusMessage: 'Ready, Set, Ludo!',
    bio: 'Ready, Set, Ludo!',
    gender: 'male',
    level: 1,
    xp: 105,
    maxXp: 180,
    coins: 3740,
    diamonds: 150,
    isGuestSignedIn: true,
    kingPassUnlocked: false,
    stats: {
      gamesWon: 2,
      gamesLost: 1,
      winStreak: 0,
      tokensCaptured: 3,
      tokensKilled: 0,
      performanceRating: 0,
      tournamentsWon: 0,
    },
    unlockedDice: ['DEFAULT'],
    selectedDice: 'DEFAULT',
    unlockedTokens: ['DEFAULT'],
    selectedToken: 'DEFAULT',
    unlockedThemes: ['DEFAULT'],
    selectedTheme: 'DEFAULT',
    buddies: [],
    gameHistory: [],
    createdAt: Date.now(),
  };

  try {
    const rawProfile = localStorage.getItem('ludo_king_user_profile');
    if (rawProfile) {
      const parsed = JSON.parse(rawProfile);
      return {
        ...baseUser,
        ...parsed,
        id: savedId,
        name: parsed.name || baseUser.name,
        avatar: parsed.avatar || baseUser.avatar,
        bio: parsed.bio || parsed.statusMessage || baseUser.bio,
        statusMessage: parsed.statusMessage || parsed.bio || baseUser.statusMessage,
        coins: typeof parsed.coins === 'number' ? parsed.coins : baseUser.coins,
        diamonds: typeof parsed.diamonds === 'number' ? parsed.diamonds : baseUser.diamonds,
        isRegistered: Boolean(isReg || parsed.isRegistered),
        stats: {
          ...baseUser.stats,
          ...(parsed.stats || {}),
        },
      };
    }
  } catch {
    // ignore parse error
  }
  return baseUser;
}

export default function App() {
  const [bootStage, setBootStage] = useState<BootStage>('gametion');
  const [loadProgress, setLoadProgress] = useState(25);
  const [user, setUser] = useState<UserProfile>(() => getOrCreateLocalFallbackUser());
  const [isRegistered, setIsRegistered] = useState<boolean>(
    () => localStorage.getItem('ludo_king_registered_v1') === 'true'
  );
  const [activeTab, setActiveTab] = useState<BottomTab>('home');
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Active multiplayer / local room state
  const [activeRoom, setActiveRoom] = useState<GameRoom | null>(null);
  const [inWaitingLobby, setInWaitingLobby] = useState(false);
  const forcedNextDiceRef = useRef<number | null>(null);
  const rewardedRoomCodeRef = useRef<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 2200);
  }, []);

  // Sync persistent 24-char hex Profile with localStorage & Firebase Firestore (Zero /api/* wait for Vercel & APK!)
  const loginAsGuest = useCallback(async (existingId?: string | null) => {
    try {
      const targetId = existingId || localStorage.getItem('ludo_king_guest_id');
      if (!targetId) return null;

      const fsUser = await getUserFromFirestore(targetId);
      if (fsUser) {
        setUser((prev) => {
          const merged: UserProfile = {
            ...prev,
            ...fsUser,
            id: targetId,
            name: prev.name !== 'Hammer' ? prev.name : fsUser.name || prev.name,
            avatar:
              prev.avatar !== '/assets/ludo/avatar_hammer.png'
                ? prev.avatar
                : fsUser.avatar || prev.avatar,
            coins: Math.max(prev.coins, fsUser.coins || 0),
            diamonds: Math.max(prev.diamonds, fsUser.diamonds || 0),
            isRegistered: Boolean(prev.isRegistered || fsUser.isRegistered),
          };
          persistLocalUserProfile(merged);
          if (merged.isRegistered) {
            setIsRegistered(true);
          }
          return merged;
        });
        return fsUser;
      }
    } catch (e) {
      console.error('Firestore profile sync error:', e);
    }
    return null;
  }, []);

  // Complete First-Time Player Registration (saves Name, Mobile Number, Age & Profile ID to localStorage + Firebase Firestore)
  const handleCompleteRegistration = async (details: {
    name: string;
    phone: string;
    age: number;
  }) => {
    const updatedProfile: UserProfile = {
      ...user,
      name: details.name,
      phone: details.phone,
      age: details.age,
      isRegistered: true,
    };

    persistLocalUserProfile(updatedProfile);
    setUser(updatedProfile);
    setIsRegistered(true);

    // Save registered player profile to Firebase Firestore /users/{id} in background
    void saveUserToFirestore(updatedProfile);

    showToast(`Welcome ${details.name}! Profile ID: ${updatedProfile.id.slice(0, 10)}...`);
  };

  // Handle Manual Dice Selection from Floating Ludo Controller (1 - 6)
  const handleSelectForcedDice = useCallback((diceNum: number) => {
    if (diceNum < 1 || diceNum > 6) return;
    forcedNextDiceRef.current = diceNum;
  }, []);

  // Preload core screens & run fast boot splash sequence -> opens directly onto Home Screen
  useEffect(() => {
    PRELOAD_IMAGES.forEach((src) => {
      const img = new Image();
      img.src = src;
    });

    const savedId = localStorage.getItem('ludo_king_guest_id');
    void loginAsGuest(savedId);

    const t1 = setTimeout(() => {
      setBootStage((prev) => (prev === 'gametion' ? 'ludoking' : prev));
    }, 750);

    const interval = setInterval(() => {
      setLoadProgress((p) => (p < 100 ? Math.min(100, p + 25) : 100));
    }, 180);

    const t2 = setTimeout(() => {
      clearInterval(interval);
      setBootStage('ready');
    }, 1600);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearInterval(interval);
    };
  }, [loginAsGuest]);

  // Strictly mute BGM during active gameplay on the board & play board start fanfare once at board open (00:02 of Original Video); resume BGM on Home/Lobby
  const isPlayingOnBoard = Boolean(activeRoom && !inWaitingLobby);
  useEffect(() => {
    soundManager.setGameplayMode(isPlayingOnBoard);
    if (isPlayingOnBoard) {
      soundManager.playGameStart();
    }
  }, [isPlayingOnBoard]);

  // Unlock audio on first user interaction (NEVER plays BGM during gameplay)
  const handleGlobalInteract = useCallback(() => {
    if (!isPlayingOnBoard) {
      soundManager.startBgm();
    }
  }, [isPlayingOnBoard]);

  // Award match winnings & update stats automatically when a match finishes
  useEffect(() => {
    if (!activeRoom || activeRoom.status !== 'FINISHED' || !activeRoom.winnerId) return;
    if (rewardedRoomCodeRef.current === activeRoom.code) return;
    rewardedRoomCodeRef.current = activeRoom.code;

    const didWin = activeRoom.winnerId === user.id;
    setUser((prev) => {
      const nextUser: UserProfile = {
        ...prev,
        coins: didWin ? prev.coins + (activeRoom.winAmount || 0) : prev.coins,
        stats: {
          ...prev.stats,
          gamesWon: didWin ? prev.stats.gamesWon + 1 : prev.stats.gamesWon,
          gamesLost: didWin ? prev.stats.gamesLost : prev.stats.gamesLost + 1,
          winStreak: didWin ? prev.stats.winStreak + 1 : 0,
        },
      };
      persistLocalUserProfile(nextUser);
      void saveUserToFirestore(nextUser);
      return nextUser;
    });
  }, [activeRoom?.status, activeRoom?.winnerId, activeRoom?.code, activeRoom?.winAmount, user.id]);

  // Subscribe to Firebase Firestore real-time room document for 2-phone Play with Friends / Team Up multiplayer
  useEffect(() => {
    if (!activeRoom?.code || !user) return;
    if (activeRoom.type !== 'FRIENDS' && activeRoom.type !== 'TEAM_UP') return;

    const unsub = subscribeToFirestoreRoom(activeRoom.code, (remoteRoom) => {
      setActiveRoom((prev) => {
        if (!prev || prev.code !== remoteRoom.code) return prev;
        // Ignore stale out-of-order Firestore snapshots so an older isRolling: true packet NEVER overwrites hasRolled: true!
        if (
          prev.updatedAt &&
          remoteRoom.updatedAt &&
          remoteRoom.updatedAt < prev.updatedAt
        ) {
          return prev;
        }
        if (
          prev.status === 'WAITING' &&
          remoteRoom.players.length > prev.players.length
        ) {
          soundManager.playPlayerJoin();
        }
        if (prev.status === 'WAITING' && remoteRoom.status === 'PLAYING') {
          soundManager.stopBgm();
        }
        return remoteRoom;
      });

      if (remoteRoom.status === 'PLAYING') {
        setInWaitingLobby(false);
      }
    });

    return () => {
      unsub();
    };
  }, [activeRoom?.code, activeRoom?.type, user?.id]);

  // Stuck-state Watchdog: if a brief mobile network drop ever leaves isRolling or isMoving stuck true, auto-recover cleanly
  useEffect(() => {
    if (!activeRoom || activeRoom.status !== 'PLAYING') return;

    if (activeRoom.isRolling) {
      const rollWatchdog = setTimeout(() => {
        setActiveRoom((prev) => {
          if (!prev || !prev.isRolling) return prev;
          const recovered: GameRoom = {
            ...prev,
            isRolling: false,
            hasRolled: prev.diceValue !== null,
            updatedAt: nextMonotonicTimestamp(),
          };
          if (recovered.type === 'FRIENDS' || recovered.type === 'TEAM_UP') {
            void saveRoomToFirestore(recovered);
          }
          return recovered;
        });
      }, 850);
      return () => clearTimeout(rollWatchdog);
    }

    if (activeRoom.isMoving) {
      const moveWatchdog = setTimeout(() => {
        setActiveRoom((prev) => {
          if (!prev || !prev.isMoving) return prev;
          const recovered: GameRoom = {
            ...prev,
            isMoving: false,
            updatedAt: nextMonotonicTimestamp(),
          };
          if (recovered.type === 'FRIENDS' || recovered.type === 'TEAM_UP') {
            void saveRoomToFirestore(recovered);
          }
          return recovered;
        });
      }, 2400);
      return () => clearTimeout(moveWatchdog);
    }
  }, [activeRoom?.isRolling, activeRoom?.isMoving, activeRoom?.status]);

  // Universal Turn Timer & Bot/AutoPlay Watcher across ALL game modes (Clock-Skew-Free!)
  useEffect(() => {
    if (!activeRoom || activeRoom.status !== 'PLAYING') {
      return;
    }

    const currentPlayer = activeRoom.players[activeRoom.turnIndex];
    if (!currentPlayer) return;

    const isLocalMode =
      activeRoom.type === 'ONLINE' ||
      activeRoom.type === 'COMPUTER' ||
      activeRoom.type === 'PASS_N_PLAY';

    const shouldDriveBotOrAuto =
      isLocalMode ||
      currentPlayer.id === user.id ||
      (currentPlayer.isBot && activeRoom.hostId === user.id);

    // 1. If current player is a Bot (Online / Computer / Simulated Friend) or has AutoPlay enabled, roll automatically
    if (
      (currentPlayer.isBot || currentPlayer.autoPlay) &&
      !activeRoom.hasRolled &&
      !activeRoom.isRolling &&
      !activeRoom.isMoving &&
      shouldDriveBotOrAuto
    ) {
      const autoTimer = setTimeout(() => {
        const isUserControlledTurn =
          currentPlayer.id === user.id ||
          (activeRoom.type === 'PASS_N_PLAY' && !currentPlayer.isBot);
        const forcedVal =
          isUserControlledTurn && forcedNextDiceRef.current
            ? forcedNextDiceRef.current
            : undefined;
        if (isUserControlledTurn) {
          forcedNextDiceRef.current = null;
        }
        void rollDiceInFirestore(activeRoom, currentPlayer.id, forcedVal, setActiveRoom);
      }, 680);
      return () => clearTimeout(autoTimer);
    }

    // 2. 14-Second Turn Expiration Timer using local elapsed time (immune to clock skew between two Android phones!)
    const shouldDriveTimeout =
      isLocalMode ||
      currentPlayer.id === user.id ||
      (currentPlayer.isBot && activeRoom.hostId === user.id);

    if (!shouldDriveTimeout || activeRoom.isRolling || activeRoom.isMoving) {
      return;
    }

    const timeoutTimer = setTimeout(() => {
      setActiveRoom((prev) => {
        if (
          !prev ||
          prev.status !== 'PLAYING' ||
          prev.isRolling ||
          prev.isMoving ||
          prev.turnIndex !== activeRoom.turnIndex ||
          prev.hasRolled !== activeRoom.hasRolled
        ) {
          return prev;
        }
        const nextRoom: GameRoom = JSON.parse(JSON.stringify(prev));
        const cp = nextRoom.players[nextRoom.turnIndex];
        if (cp) {
          cp.missedTurns = Math.min(5, (cp.missedTurns || 0) + 1);
          nextRoom.lastEvent = {
            type: 'TIMEOUT',
            playerId: cp.id,
            details: 'Turn missed!',
            timestamp: Date.now(),
          };
        }
        nextRoom.turnIndex = (nextRoom.turnIndex + 1) % nextRoom.players.length;
        nextRoom.consecutiveSixes = 0;
        nextRoom.diceValue = null;
        nextRoom.hasRolled = false;
        nextRoom.isRolling = false;
        nextRoom.isMoving = false;
        nextRoom.turnDeadline = Date.now() + 14000;
        nextRoom.updatedAt = nextMonotonicTimestamp();
        if (nextRoom.type === 'FRIENDS' || nextRoom.type === 'TEAM_UP') {
          void saveRoomToFirestore(nextRoom);
        }
        return nextRoom;
      });
    }, 14250);

    return () => clearTimeout(timeoutTimer);
  }, [
    activeRoom?.code,
    activeRoom?.status,
    activeRoom?.turnIndex,
    activeRoom?.hasRolled,
    activeRoom?.isRolling,
    activeRoom?.isMoving,
    activeRoom?.consecutiveSixes,
    user.id,
  ]);

  // Update user profile helper (0ms instant local + localStorage + background Firestore sync, zero /api/* lag!)
  const handleUpdateUser = (patch: Partial<UserProfile>) => {
    if (!user) return;
    setUser((prev) => {
      const nextUser: UserProfile = {
        ...prev,
        ...patch,
        bio: patch.bio ?? patch.statusMessage ?? prev.bio,
        statusMessage: patch.statusMessage ?? patch.bio ?? prev.statusMessage,
      };
      persistLocalUserProfile(nextUser);
      void saveUserToFirestore(nextUser);
      return nextUser;
    });
  };

  // Free unlock / free coins / free diamonds helper (0ms instant UI update + localStorage + Firestore persistence!)
  const handleFreeUnlock = (payload: {
    addCoins?: number;
    addDiamonds?: number;
    diceId?: number;
    tokenId?: string;
    themeId?: string;
    kingPass?: boolean;
    label?: string;
  }) => {
    if (!user) return;
    soundManager.playCoinCollect();

    setUser((prev) => {
      const dId = payload.diceId ? String(payload.diceId) : undefined;
      const unlockedDice =
        dId && !prev.unlockedDice.includes(dId)
          ? [...prev.unlockedDice, dId]
          : prev.unlockedDice;
      const unlockedTokens =
        payload.tokenId && !prev.unlockedTokens.includes(payload.tokenId)
          ? [...prev.unlockedTokens, payload.tokenId]
          : prev.unlockedTokens;
      const unlockedThemes =
        payload.themeId && !prev.unlockedThemes.includes(payload.themeId)
          ? [...prev.unlockedThemes, payload.themeId]
          : prev.unlockedThemes;

      const nextUser: UserProfile = {
        ...prev,
        coins: prev.coins + (payload.addCoins || 0),
        diamonds: prev.diamonds + (payload.addDiamonds || 0),
        kingPassUnlocked: payload.kingPass ? true : prev.kingPassUnlocked,
        unlockedDice,
        selectedDice: dId || prev.selectedDice,
        unlockedTokens,
        selectedToken: payload.tokenId || prev.selectedToken,
        unlockedThemes,
        selectedTheme: payload.themeId || prev.selectedTheme,
      };
      persistLocalUserProfile(nextUser);
      void saveUserToFirestore(nextUser);
      return nextUser;
    });

    if (payload.label) {
      showToast(payload.label);
    }
  };

  // Create Room (Online, Friends, Team Up, Computer, Pass N Play - 100% Instant Client + Firestore!)
  const handleCreateRoom = async (opts: {
    mode: 'online' | 'friends' | 'computer' | 'passnplay' | 'teamup';
    subMode: GameSubMode;
    maxPlayers: 2 | 3 | 4 | 5 | 6;
    entryAmount: number;
    hostColor: PlayerColor;
    passNPlayNames?: string[];
  }) => {
    if (!user) return;
    soundManager.playClick();

    // Deduct entry coins locally if applicable
    if (opts.entryAmount > 0 && user.coins >= opts.entryAmount) {
      setUser((prev) => {
        const nextUser: UserProfile = {
          ...prev,
          coins: Math.max(0, prev.coins - opts.entryAmount),
        };
        persistLocalUserProfile(nextUser);
        void saveUserToFirestore(nextUser);
        return nextUser;
      });
    }

    const created = createRoomClientSide(user, opts);

    setActiveModal(null);
    setActiveRoom(created);
    const shouldWait = created.status === 'WAITING' || created.status === 'MATCHMAKING';
    setInWaitingLobby(shouldWait);
    if (!shouldWait) {
      soundManager.stopBgm();
    }

    if (created.type === 'FRIENDS' || created.type === 'TEAM_UP') {
      await saveRoomToFirestore(created);
    }
  };

  // Join Private Room by Code (Friends -> Join: connects across 2 different Android phones via Firebase Firestore!)
  const handleJoinRoomByCode = async (
    code: string,
    preferredColor: PlayerColor
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!user) return { ok: false, error: 'User not loaded' };
    const cleanCode = code.trim();

    const fsJoin = await joinRoomInFirestore(cleanCode, user, preferredColor);
    if (fsJoin.ok && fsJoin.room) {
      if (fsJoin.room.entryAmount > 0 && user.coins >= fsJoin.room.entryAmount) {
        setUser((prev) => {
          const nextUser: UserProfile = {
            ...prev,
            coins: Math.max(0, prev.coins - fsJoin.room!.entryAmount),
          };
          persistLocalUserProfile(nextUser);
          void saveUserToFirestore(nextUser);
          return nextUser;
        });
      }
      soundManager.playPlayerJoin();
      setActiveModal(null);
      setActiveRoom(fsJoin.room);
      setInWaitingLobby(
        fsJoin.room.status === 'WAITING' || fsJoin.room.status === 'MATCHMAKING'
      );
      return { ok: true };
    }

    soundManager.playInvalid();
    return { ok: false, error: fsJoin.error || 'Invalid private room code!' };
  };

  // Simulate Friend Joining Friends Room (or Invite Buddy)
  const handleSimulateFriendJoin = async () => {
    if (!activeRoom) return;
    if (activeRoom.players.length >= activeRoom.maxPlayers) return;

    const updated: GameRoom = JSON.parse(JSON.stringify(activeRoom));
    const nextColor = assignNextPlayerColor(updated);
    const friendNames = ['Vinod Kumar', 'Rahul Sharma', 'Amit Patel', 'Rohit Verma'];
    const friendAvatars = [
      '/assets/ludo/avatar_p4.png',
      '/assets/ludo/avatar_p2.png',
      '/assets/ludo/avatar_tyra.png',
      '/assets/ludo/avatar_p5.png',
    ];
    const idx = updated.players.length - 1;
    updated.players.push({
      id: `bot_friend_${updated.players.length}_${updated.code}`,
      name: friendNames[idx % friendNames.length],
      avatar: friendAvatars[idx % friendAvatars.length],
      color: nextColor,
      isBot: true,
      isConnected: true,
      coins: 9200,
      diamonds: 160,
      tokens: getInitialTokensForMode(updated.gameMode),
      kills: 0,
      autoPlay: false,
      missedTurns: 0,
    });
    updated.updatedAt = nextMonotonicTimestamp();

    soundManager.playPlayerJoin();
    setActiveRoom(updated);
    if (updated.type === 'FRIENDS' || updated.type === 'TEAM_UP') {
      await saveRoomToFirestore(updated);
    }
  };

  // Start room from waiting lobby (Online matchmaking matched or Friends Room Host starts)
  const handleStartRoom = async (
    fillWithBots: boolean,
    matchedOpponent?: { name: string; avatar: string; coins: number; diamonds: number }
  ) => {
    if (!activeRoom) return;

    const startedRoom: GameRoom = JSON.parse(JSON.stringify(activeRoom));
    startedRoom.status = 'PLAYING';
    startedRoom.turnDeadline = Date.now() + 14000;

    if (fillWithBots && startedRoom.players.length < startedRoom.maxPlayers) {
      const botPresets = [
        {
          name: matchedOpponent?.name || 'Rahul Sharma',
          avatar: matchedOpponent?.avatar || '/assets/ludo/avatar_p4.png',
          coins: matchedOpponent?.coins || 8450,
          diamonds: matchedOpponent?.diamonds || 150,
        },
        {
          name: 'Priya Verma',
          avatar: '/assets/ludo/avatar_tyra.png',
          coins: 11200,
          diamonds: 180,
        },
        {
          name: 'Vikram Singh',
          avatar: '/assets/ludo/avatar_p2.png',
          coins: 7640,
          diamonds: 120,
        },
      ];
      let bIdx = 0;
      while (startedRoom.players.length < startedRoom.maxPlayers) {
        const nextColor =
          startedRoom.players.length === 1
            ? getOppositeColor(startedRoom.players[0].color)
            : assignNextPlayerColor(startedRoom);
        const preset = botPresets[bIdx % botPresets.length];
        startedRoom.players.push({
          id: `bot_opp_${bIdx + 1}_${startedRoom.code}`,
          name: preset.name,
          avatar: preset.avatar,
          color: nextColor,
          isBot: true,
          isConnected: true,
          coins: preset.coins,
          diamonds: preset.diamonds,
          tokens: getInitialTokensForMode(startedRoom.gameMode),
          kills: 0,
          autoPlay: false,
          missedTurns: 0,
        });
        bIdx++;
      }
    }

    startedRoom.updatedAt = nextMonotonicTimestamp();
    setActiveRoom(startedRoom);
    setInWaitingLobby(false);
    soundManager.stopBgm();

    if (startedRoom.type === 'FRIENDS' || startedRoom.type === 'TEAM_UP') {
      await saveRoomToFirestore(startedRoom);
    }
  };

  // Render Boot Stage 1: Gametion Splash - Tap anywhere to skip immediately
  if (bootStage === 'gametion') {
    return (
      <div
        onClick={() => setBootStage('ludoking')}
        className="fixed inset-0 bg-black flex items-center justify-center select-none overflow-hidden cursor-pointer"
      >
        <div className="relative w-full h-full sm:w-auto sm:h-full sm:aspect-[9/20] max-w-full overflow-hidden">
          <img
            src="/assets/ludo/screens/splash_gametion.jpg"
            alt="Gametion"
            className="w-full h-full object-fill"
            draggable={false}
          />
        </div>
      </div>
    );
  }

  // Render Boot Stage 2: Ludo King Splash - Tap anywhere to skip immediately
  if (bootStage === 'ludoking') {
    return (
      <div
        onClick={() => setBootStage('ready')}
        className="fixed inset-0 bg-black flex items-center justify-center select-none overflow-hidden cursor-pointer"
      >
        <div className="relative w-full h-full sm:w-auto sm:h-full sm:aspect-[9/20] max-w-full overflow-hidden">
          <img
            src="/assets/ludo/screens/splash_ludo.jpg"
            alt="Ludo King Loading"
            className="w-full h-full object-fill"
            draggable={false}
          />
          {/* Animated loading bar overlay matching bottom of splash_ludo.jpg */}
          <div className="absolute left-[18%] right-[18%] bottom-[5.8%] h-[1.4%] rounded-full bg-[#091d42] border border-[#f5c542] overflow-hidden shadow-inner">
            <div
              className="h-full bg-gradient-to-r from-[#26d026] via-[#65ff3b] to-[#1aa81a] transition-all duration-150"
              style={{ width: `${loadProgress}%` }}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 w-full h-[100dvh] bg-[#02091c] flex items-center justify-center select-none overflow-hidden"
      onClick={handleGlobalInteract}
    >
      {/* Full edge-to-edge 100% screen fill on Android/Sketchware WebView phones; 9:20 frame on wide desktop screens */}
      <div className="relative w-full h-full sm:w-auto sm:h-full sm:aspect-[9/20] max-w-full max-h-full overflow-hidden shadow-[0_0_50px_rgba(0,0,0,0.95)] bg-[#061e5c]">
        {/* 1. ACTIVE GAMEPLAY BOARD VIEW */}
        {activeRoom && !inWaitingLobby ? (
          <LudoBoardView
            room={activeRoom}
            user={user}
            onRollDice={() => {
              if (activeRoom.isRolling || activeRoom.isMoving || activeRoom.hasRolled) return;
              const forcedVal = forcedNextDiceRef.current || undefined;
              forcedNextDiceRef.current = null;
              const rollerId =
                activeRoom.type === 'PASS_N_PLAY'
                  ? activeRoom.players[activeRoom.turnIndex]?.id || user.id
                  : user.id;
              void rollDiceInFirestore(activeRoom, rollerId, forcedVal, setActiveRoom);
            }}
            onMoveToken={(tokenIndex) => {
              const moverId =
                activeRoom.type === 'PASS_N_PLAY'
                  ? activeRoom.players[activeRoom.turnIndex]?.id || user.id
                  : user.id;
              void moveTokenInFirestore(activeRoom, moverId, tokenIndex, setActiveRoom);
            }}
            onToggleAuto={() => {
              soundManager.playClick();
              const updated: GameRoom = JSON.parse(JSON.stringify(activeRoom));
              const p = updated.players.find((pl) => pl.id === user.id);
              if (p) {
                p.autoPlay = !p.autoPlay;
                updated.updatedAt = nextMonotonicTimestamp();
                setActiveRoom(updated);
                if (updated.type === 'FRIENDS' || updated.type === 'TEAM_UP') {
                  void saveRoomToFirestore(updated);
                }
              }
            }}
            onSendChat={(text, isVoiceNote, voiceGender) => {
              const updated: GameRoom = JSON.parse(JSON.stringify(activeRoom));
              const p = updated.players.find((pl) => pl.id === user.id) || updated.players[0];
              if (p) {
                p.lastChat = {
                  text: String(text || '').slice(0, 60),
                  timestamp: Date.now(),
                  isVoice: Boolean(isVoiceNote),
                  gender: voiceGender || 'female',
                };
                updated.lastEvent = {
                  type: 'CHAT',
                  playerId: p.id,
                  details: p.lastChat.text,
                  timestamp: Date.now(),
                };
                updated.updatedAt = nextMonotonicTimestamp();
                setActiveRoom(updated);
                if (updated.type === 'FRIENDS' || updated.type === 'TEAM_UP') {
                  void saveRoomToFirestore(updated);
                }
              }
            }}
            onQuitGame={() => {
              soundManager.playClick();
              const quittingPlayingMatch = activeRoom.status === 'PLAYING';
              if (quittingPlayingMatch) {
                setUser((prev) => {
                  const nextUser: UserProfile = {
                    ...prev,
                    stats: {
                      ...prev.stats,
                      gamesLost: prev.stats.gamesLost + 1,
                      winStreak: 0,
                    },
                  };
                  persistLocalUserProfile(nextUser);
                  void saveUserToFirestore(nextUser);
                  return nextUser;
                });
                if (activeRoom.type === 'FRIENDS' || activeRoom.type === 'TEAM_UP') {
                  const other = activeRoom.players.find((pl) => pl.id !== user.id);
                  if (other) {
                    const finishedRoom: GameRoom = {
                      ...activeRoom,
                      status: 'FINISHED',
                      winnerId: other.id,
                      updatedAt: nextMonotonicTimestamp(),
                    };
                    void saveRoomToFirestore(finishedRoom);
                  }
                }
              }
              setActiveRoom(null);
              setInWaitingLobby(false);
              soundManager.startBgm();
            }}
            onOpenStore={(tab) => {
              setActiveModal(tab === 'diamonds' ? 'store_diamonds' : 'store_coins');
            }}
            onFreeUnlock={handleFreeUnlock}
          />
        ) : activeRoom && inWaitingLobby ? (
          /* 2. RED ROOM CODE / ONLINE MATCHMAKING LOBBY */
          <RedRoomLobbyScreen
            room={activeRoom}
            user={user}
            onStartMatch={handleStartRoom}
            onSimulateFriendJoin={handleSimulateFriendJoin}
            onCancelRoom={() => {
              soundManager.playClick();
              setActiveRoom(null);
              setInWaitingLobby(false);
            }}
            onShowToast={showToast}
          />
        ) : (
          /* 3. MAIN LOBBY & BOTTOM TABS — Full edge-to-edge crop removing the top 5.1% status bar gap and bottom 1.5% nav gap so Coins/Diamonds Top Bar sits flush at the very top of the mobile screen! */
          <div
            style={{ top: '-5.35%', height: '106.95%' }}
            className="absolute inset-x-0 w-full overflow-hidden"
          >
            {activeTab === 'home' && (
              <div className="relative w-full h-full">
                {/* 100% Authentic Ludo King Home Screen with ALL Live Micro-Animations (261KB ultra-light loop from user video 00:14-00:20) */}
                <video
                  src="/assets/ludo/screens/home_loop.mp4"
                  poster="/assets/ludo/screens/home_screen.jpg"
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="w-full h-full object-fill pointer-events-none"
                />

                {/* LIVE TOP BAR OVERLAYS AT EXACT PIXEL COORDINATES (top: 6.0%) */}
                <TopBarOverlay
                  user={user}
                  onOpenProfile={() => setActiveModal('profile')}
                  onOpenSettings={() => setActiveModal('settings')}
                  onOpenStore={(t) =>
                    setActiveModal(t === 'diamonds' ? 'store_diamonds' : 'store_coins')
                  }
                />

                {/* Mail Hitbox (top: 5.5%) */}
                <button
                  onClick={() => {
                    soundManager.playClick();
                    showToast('No new system messages!');
                  }}
                  style={{ left: '22.0%', top: '5.5%', width: '7.5%', height: '3.4%' }}
                  className="absolute cursor-pointer bg-transparent z-20"
                  title="Messages"
                />

                {/* LEFT & RIGHT SIDEBAR PROMO HITBOXES */}
                {/* ₹25 Only Sale */}
                <button
                  onClick={() => {
                    soundManager.playClick();
                    setActiveModal('exclusive_sale');
                  }}
                  style={{ left: '0.5%', top: '11.2%', width: '11.5%', height: '5.0%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-90 transition-transform"
                />
                {/* King Pass (Left) */}
                <button
                  onClick={() => {
                    soundManager.playClick();
                    setActiveModal('store_coins');
                  }}
                  style={{ left: '0.5%', top: '17.0%', width: '11.5%', height: '5.5%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-90 transition-transform"
                />
                {/* Ludo Live */}
                <button
                  onClick={() => {
                    soundManager.playClick();
                    setActiveModal('online_setup');
                  }}
                  style={{ left: '0.5%', top: '23.2%', width: '11.5%', height: '5.5%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-90 transition-transform"
                />

                {/* Right Side: King Pass / Free Chest / Daily Target / 3D Dice Mascot / Help */}
                <button
                  onClick={() => {
                    soundManager.playClick();
                    setActiveModal('store_diamonds');
                  }}
                  style={{ left: '87.0%', top: '9.5%', width: '12.5%', height: '5.0%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-90 transition-transform"
                />
                <button
                  onClick={() => {
                    handleFreeUnlock({
                      addCoins: 5000,
                      addDiamonds: 50,
                      label: '+5,000 FREE Coins & +50 Diamonds Claimed!',
                    });
                  }}
                  style={{ left: '87.0%', top: '14.6%', width: '12.5%', height: '5.2%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-90 transition-transform"
                />
                <button
                  onClick={() => {
                    soundManager.playClick();
                    setActiveTab('event');
                  }}
                  style={{ left: '87.0%', top: '20.2%', width: '12.5%', height: '5.0%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-90 transition-transform"
                />
                <button
                  onClick={() => {
                    soundManager.playClick();
                    setActiveTab('inventory');
                  }}
                  style={{ left: '83.5%', top: '26.0%', width: '16.0%', height: '6.8%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-90 transition-transform"
                />
                <button
                  onClick={() => {
                    soundManager.playClick();
                    setActiveModal('settings');
                  }}
                  style={{ left: '87.5%', top: '34.2%', width: '11.5%', height: '4.5%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-90 transition-transform"
                />

                {/* MAIN 5 GAME MODE BUTTON HITBOXES */}
                {/* ONLINE */}
                <button
                  onClick={() => {
                    soundManager.playClick();
                    setActiveModal('online_setup');
                  }}
                  style={{ left: '8.5%', top: '42.0%', width: '26.8%', height: '10.2%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-95 transition-transform"
                  title="Play Online Multiplayer"
                />

                {/* TEAM UP */}
                <button
                  onClick={() => {
                    soundManager.playClick();
                    setActiveModal('teamup_setup');
                  }}
                  style={{ left: '36.6%', top: '42.0%', width: '26.8%', height: '10.2%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-95 transition-transform"
                  title="Team Up"
                />

                {/* FRIENDS (Create Room / Join Room via Code) */}
                <button
                  onClick={() => {
                    soundManager.playClick();
                    setActiveModal('friends_setup');
                  }}
                  style={{ left: '64.8%', top: '42.0%', width: '26.8%', height: '10.2%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-95 transition-transform"
                  title="Play with Friends"
                />

                {/* COMPUTER */}
                <button
                  onClick={() => {
                    soundManager.playClick();
                    setActiveModal('computer_setup');
                  }}
                  style={{ left: '20.4%', top: '54.6%', width: '27.2%', height: '10.2%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-95 transition-transform"
                  title="Play vs Computer"
                />

                {/* PASS N PLAY */}
                <button
                  onClick={() => {
                    soundManager.playClick();
                    setActiveModal('passnplay_setup');
                  }}
                  style={{ left: '52.4%', top: '54.6%', width: '27.2%', height: '10.2%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-95 transition-transform"
                  title="Pass N Play"
                />

                {/* SECONDARY GAME MODES & SEASON PASS */}
                {/* 7 Up Down */}
                <button
                  onClick={() => {
                    handleFreeUnlock({
                      addCoins: 2500,
                      label: 'Lucky 7 Bonus: +2,500 Coins Won!',
                    });
                  }}
                  style={{ left: '12.5%', top: '69.5%', width: '14.5%', height: '6.4%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-90 transition-transform"
                />

                {/* TOURNAMENT */}
                <button
                  onClick={() => {
                    soundManager.playClick();
                    setActiveModal('online_setup');
                  }}
                  style={{ left: '36.0%', top: '68.0%', width: '28.0%', height: '7.8%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-95 transition-transform"
                />

                {/* Snakes & Ladders */}
                <button
                  onClick={() => {
                    soundManager.playClick();
                    setActiveModal('computer_setup');
                  }}
                  style={{ left: '73.5%', top: '69.5%', width: '14.5%', height: '6.4%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-90 transition-transform"
                />

                {/* SEASON 28 CLAIM */}
                <button
                  onClick={() => {
                    soundManager.playClick();
                    setActiveModal('season_lights');
                  }}
                  style={{ left: '31.0%', top: '77.2%', width: '38.0%', height: '5.6%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-95 transition-transform"
                />

                {/* Bottom-Left FREE Diamonds & Coins Chest */}
                <button
                  onClick={() => {
                    handleFreeUnlock({
                      addDiamonds: 100,
                      addCoins: 5000,
                      label: '+100 FREE Diamonds & +5,000 Coins Added!',
                    });
                  }}
                  style={{ left: '4.0%', top: '81.8%', width: '13.5%', height: '9.8%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-90 transition-transform"
                />

                {/* Bottom-Right SPIN Wheel */}
                <button
                  onClick={() => {
                    soundManager.playClick();
                    setActiveModal('diamond_spin');
                  }}
                  style={{ left: '82.5%', top: '83.5%', width: '13.5%', height: '8.2%' }}
                  className="absolute cursor-pointer bg-transparent active:scale-90 transition-transform"
                />
              </div>
            )}

            {/* EVENT TAB */}
            {activeTab === 'event' && (
              <EventTabView
                user={user}
                onOpenProfile={() => setActiveModal('profile')}
                onOpenSettings={() => setActiveModal('settings')}
                onOpenStore={(t) =>
                  setActiveModal(t === 'diamonds' ? 'store_diamonds' : 'store_coins')
                }
                onFreeUnlock={handleFreeUnlock}
              />
            )}

            {/* INVENTORY TAB */}
            {activeTab === 'inventory' && (
              <InventoryTabView
                user={user}
                onOpenProfile={() => setActiveModal('profile')}
                onOpenSettings={() => setActiveModal('settings')}
                onOpenStore={(t) =>
                  setActiveModal(t === 'diamonds' ? 'store_diamonds' : 'store_coins')
                }
                onFreeUnlock={handleFreeUnlock}
              />
            )}

            {/* SOCIAL TAB */}
            {activeTab === 'social' && (
              <SocialTabView
                user={user}
                onOpenProfile={() => setActiveModal('profile')}
                onOpenSettings={() => setActiveModal('settings')}
                onOpenStore={(t) =>
                  setActiveModal(t === 'diamonds' ? 'store_diamonds' : 'store_coins')
                }
                onShowToast={showToast}
              />
            )}

            {/* BOTTOM 5 NAVIGATION BAR HITBOXES (Always active across tabs) */}
            <div
              style={{ left: '0%', top: '92.8%', width: '100%', height: '7.2%' }}
              className="absolute grid grid-cols-5 z-20"
            >
              <button
                onClick={() => {
                  soundManager.playClick();
                  setActiveTab('home');
                }}
                className="w-full h-full cursor-pointer bg-transparent"
                title="HOME"
              />
              <button
                onClick={() => {
                  soundManager.playClick();
                  setActiveTab('event');
                }}
                className="w-full h-full cursor-pointer bg-transparent"
                title="EVENT"
              />
              <button
                onClick={() => {
                  soundManager.playClick();
                  setActiveModal('adda_popup');
                }}
                className="w-full h-full cursor-pointer bg-transparent"
                title="ADDA"
              />
              <button
                onClick={() => {
                  soundManager.playClick();
                  setActiveTab('inventory');
                }}
                className="w-full h-full cursor-pointer bg-transparent"
                title="INVENTORY"
              />
              <button
                onClick={() => {
                  soundManager.playClick();
                  setActiveTab('social');
                }}
                className="w-full h-full cursor-pointer bg-transparent"
                title="SOCIAL"
              />
            </div>
          </div>
        )}

        {/* MODALS & POPUPS (Matching full edge-to-edge crop so TopBarOverlay sits flush at the very top of mobile screen) */}
        {activeModal && (
          <div
            style={{ top: '-5.35%', height: '106.95%' }}
            className="absolute inset-x-0 w-full z-40 overflow-hidden"
          >
            {activeModal === 'profile' && (
          <ProfileModal
            user={user}
            onClose={() => {
              soundManager.playClick();
              setActiveModal(null);
            }}
            onUpdateUser={handleUpdateUser}
            onFreeUnlock={handleFreeUnlock}
            onShowToast={showToast}
          />
        )}

        {(activeModal === 'store_coins' || activeModal === 'store_diamonds') && (
          <StoreModal
            user={user}
            initialTab={activeModal === 'store_diamonds' ? 'diamonds' : 'coins'}
            onClose={() => {
              soundManager.playClick();
              setActiveModal(null);
            }}
            onFreeUnlock={handleFreeUnlock}
          />
        )}

        {activeModal === 'settings' && (
          <SettingsModal
            onClose={() => {
              soundManager.playClick();
              setActiveModal(null);
            }}
            onShowToast={showToast}
          />
        )}

        {activeModal === 'exclusive_sale' && (
          <ExclusiveSaleModal
            onClose={() => {
              soundManager.playClick();
              setActiveModal(null);
            }}
            onClaimFree={() => {
              handleFreeUnlock({
                addDiamonds: 500,
                label: 'Exclusive Sale: +500 FREE Diamonds Claimed!',
              });
              setActiveModal(null);
            }}
          />
        )}

        {activeModal === 'diamond_spin' && (
          <DiamondSpinModal
            onClose={() => {
              soundManager.playClick();
              setActiveModal(null);
            }}
            onWinReward={(diamonds, coins) => {
              handleFreeUnlock({
                addDiamonds: diamonds,
                addCoins: coins,
                label: `Spin Wheel Won +${diamonds} Diamonds & +${coins.toLocaleString()} Coins!`,
              });
            }}
          />
        )}

        {activeModal === 'season_lights' && (
          <SeasonOfLightsModal
            onClose={() => {
              soundManager.playClick();
              setActiveModal(null);
            }}
            onUnlockSeason={() => {
              handleFreeUnlock({
                addDiamonds: 250,
                addCoins: 25000,
                themeId: 'season_lights',
                label: 'Season 28 Pass Unlocked for FREE!',
              });
              setActiveModal(null);
            }}
          />
        )}

        {activeModal === 'adda_popup' && (
          <AddaModal
            onClose={() => {
              soundManager.playClick();
              setActiveModal(null);
            }}
            onConfirm={() => {
              soundManager.playClick();
              setActiveModal(null);
              showToast('Voice Room Connected!');
            }}
          />
        )}

        {activeModal === 'online_setup' && (
          <OnlineSetupModal
            user={user}
            onClose={() => {
              soundManager.playClick();
              setActiveModal(null);
            }}
            onStartOnline={(subMode, maxPlayers, entryAmount, color) =>
              handleCreateRoom({
                mode: 'online',
                subMode,
                maxPlayers,
                entryAmount,
                hostColor: color,
              })
            }
          />
        )}

        {activeModal === 'friends_setup' && (
          <FriendsSetupModal
            user={user}
            onClose={() => {
              soundManager.playClick();
              setActiveModal(null);
            }}
            onCreateFriendsRoom={(subMode, maxPlayers, entryAmount, color) =>
              handleCreateRoom({
                mode: 'friends',
                subMode,
                maxPlayers,
                entryAmount,
                hostColor: color,
              })
            }
            onJoinFriendsRoom={handleJoinRoomByCode}
          />
        )}

        {activeModal === 'teamup_setup' && (
          <TeamUpSetupModal
            user={user}
            onClose={() => {
              soundManager.playClick();
              setActiveModal(null);
            }}
            onCreateTeamUp={(subMode, entryAmount, color) =>
              handleCreateRoom({
                mode: 'teamup',
                subMode,
                maxPlayers: 4,
                entryAmount,
                hostColor: color,
              })
            }
            onJoinTeamUp={handleJoinRoomByCode}
          />
        )}

        {activeModal === 'computer_setup' && (
          <ComputerSetupModal
            user={user}
            onClose={() => {
              soundManager.playClick();
              setActiveModal(null);
            }}
            onStartComputer={(subMode, maxPlayers, color) =>
              handleCreateRoom({
                mode: 'computer',
                subMode,
                maxPlayers,
                entryAmount: 0,
                hostColor: color,
              })
            }
          />
        )}

        {activeModal === 'passnplay_setup' && (
          <PassNPlaySetupModal
            user={user}
            onClose={() => {
              soundManager.playClick();
              setActiveModal(null);
            }}
            onStartPassNPlay={(subMode, maxPlayers, color, names) =>
              handleCreateRoom({
                mode: 'passnplay',
                subMode,
                maxPlayers,
                entryAmount: 0,
                hostColor: color,
                passNPlayNames: names,
              })
            }
          />
        )}
          </div>
        )}

        {/* FIRST-TIME PLAYER REGISTRATION MODAL (Name, Mobile Number, Age -> Firebase Firestore + Profile ID) */}
        {!isRegistered && (
          <RegistrationModal
            initialName={user.name}
            generatedId={user.id}
            onCompleteRegistration={handleCompleteRegistration}
          />
        )}

        {/* FLOATING LUDO MANUAL CONTROLLER (Auto-detects Profile ID & Mode + 1-6 Dice Injector) */}
        <FloatingController
          playerId={user.id}
          activeMode={activeRoom?.type || null}
          onSelectDice={handleSelectForcedDice}
        />

        {/* IN-GAME TOAST NOTIFICATION */}
        {toastMsg && (
          <div className="absolute top-[11%] inset-x-[10%] z-50 pointer-events-none flex justify-center">
            <div className="bg-gradient-to-b from-[#133b8a] to-[#081d4a] border-2 border-[#f8cc46] text-white font-bold text-xs px-4 py-2 rounded-full shadow-[0_6px_20px_rgba(0,0,0,0.85)] text-center">
              {toastMsg}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
