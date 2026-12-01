import React, { useEffect, useRef, useState } from 'react';
import { GameRoom } from '../types/game';

declare global {
  interface Window {
    setPlayerId?: (playerId: string) => void;
    onDiceSelected?: (num: number) => void;
    Android?: {
      setNextDice?: (num: number) => void;
      closeController?: () => void;
    };
  }
}

interface FloatingControllerProps {
  playerId: string;
  activeMode: GameRoom['type'] | null;
  onSelectDice: (diceNum: number) => void;
}

export const FloatingController: React.FC<FloatingControllerProps> = ({
  playerId,
  activeMode,
  onSelectDice,
}) => {
  const [displayId, setDisplayId] = useState<string>(playerId);
  const [pingMs, setPingMs] = useState<number>(14);
  const [viewState, setViewState] = useState<'open' | 'minimized' | 'closed'>('open');
  const [tappedMap, setTappedMap] = useState<Record<number, boolean>>({});
  const [toastNum, setToastNum] = useState<number | null>(null);
  const [toastShow, setToastShow] = useState<boolean>(false);

  const panelRef = useRef<HTMLDivElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const diceTapTimersRef = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const navToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bubbleDraggedRef = useRef<boolean>(false);

  // Sync playerId prop automatically + expose window.setPlayerId hook
  useEffect(() => {
    if (playerId) {
      setDisplayId(playerId);
    }
  }, [playerId]);

  useEffect(() => {
    window.setPlayerId = (id: string) => {
      setDisplayId(id || '');
    };

    window.onDiceSelected = (num: number) => {
      if (window.Android && typeof window.Android.setNextDice === 'function') {
        window.Android.setNextDice(num);
      }
      window.dispatchEvent(new CustomEvent('ludoDiceSelected', { detail: { dice: num } }));
      onSelectDice(num);
    };

    return () => {
      Object.values(diceTapTimersRef.current).forEach((t) => clearTimeout(t));
      if (navToastTimerRef.current) clearTimeout(navToastTimerRef.current);
    };
  }, [onSelectDice]);

  // Live Ping Indicator (11ms - 19ms every 2.8s)
  useEffect(() => {
    const interval = setInterval(() => {
      setPingMs(Math.floor(Math.random() * 9) + 11);
    }, 2800);
    return () => clearInterval(interval);
  }, []);

  // Enable smooth touch + mouse dragging for Floating Panel & Minimized Bubble
  useEffect(() => {
    const attachDrag = (el: HTMLElement | null, isBubble: boolean) => {
      if (!el) return () => {};
      let startX = 0;
      let startY = 0;
      let initLeft = 0;
      let initTop = 0;
      let isDown = false;
      let moved = false;

      const onTouchStart = (e: TouchEvent) => {
        const target = e.target as HTMLElement;
        if (target && target.tagName === 'BUTTON') return;
        isDown = true;
        moved = false;
        const t = e.touches[0];
        const rect = el.getBoundingClientRect();
        el.style.transform = 'none';
        el.style.left = `${rect.left}px`;
        el.style.top = `${rect.top}px`;
        el.style.right = 'auto';
        startX = t.clientX;
        startY = t.clientY;
        initLeft = rect.left;
        initTop = rect.top;
      };

      const onTouchMove = (e: TouchEvent) => {
        if (!isDown) return;
        const t = e.touches[0];
        const dx = t.clientX - startX;
        const dy = t.clientY - startY;
        if (Math.abs(dx) > 5 || Math.abs(dy) > 5) moved = true;
        el.style.left = `${initLeft + dx}px`;
        el.style.top = `${initTop + dy}px`;
        e.preventDefault();
      };

      const onTouchEnd = () => {
        if (!isDown) return;
        isDown = false;
        if (isBubble) {
          bubbleDraggedRef.current = moved;
        }
      };

      const onMouseDown = (e: MouseEvent) => {
        const target = e.target as HTMLElement;
        if (target && target.tagName === 'BUTTON') return;
        isDown = true;
        moved = false;
        const rect = el.getBoundingClientRect();
        el.style.transform = 'none';
        el.style.left = `${rect.left}px`;
        el.style.top = `${rect.top}px`;
        el.style.right = 'auto';
        startX = e.clientX;
        startY = e.clientY;
        initLeft = rect.left;
        initTop = rect.top;
      };

      const onMouseMove = (e: MouseEvent) => {
        if (!isDown) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (Math.abs(dx) > 5 || Math.abs(dy) > 5) moved = true;
        el.style.left = `${initLeft + dx}px`;
        el.style.top = `${initTop + dy}px`;
      };

      const onMouseUp = () => {
        if (!isDown) return;
        isDown = false;
        if (isBubble) {
          bubbleDraggedRef.current = moved;
        }
      };

      el.addEventListener('touchstart', onTouchStart, { passive: true });
      el.addEventListener('touchmove', onTouchMove, { passive: false });
      el.addEventListener('touchend', onTouchEnd);
      el.addEventListener('mousedown', onMouseDown);
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);

      return () => {
        el.removeEventListener('touchstart', onTouchStart);
        el.removeEventListener('touchmove', onTouchMove);
        el.removeEventListener('touchend', onTouchEnd);
        el.removeEventListener('mousedown', onMouseDown);
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
      };
    };

    const cleanupPanel = attachDrag(panelRef.current, false);
    const cleanupBubble = attachDrag(bubbleRef.current, true);

    return () => {
      cleanupPanel();
      cleanupBubble();
    };
  }, [viewState]);

  const showNavDoneNotification = (num: number) => {
    if (navToastTimerRef.current) {
      clearTimeout(navToastTimerRef.current);
    }
    setToastShow(false);
    setToastNum(num);
    requestAnimationFrame(() => {
      setToastShow(true);
    });
    navToastTimerRef.current = setTimeout(() => {
      setToastShow(false);
    }, 1800);
  };

  const handleTapManualDice = (num: number) => {
    if (diceTapTimersRef.current[num]) {
      clearTimeout(diceTapTimersRef.current[num]);
    }

    setTappedMap((prev) => ({ ...prev, [num]: true }));

    diceTapTimersRef.current[num] = setTimeout(() => {
      setTappedMap((prev) => ({ ...prev, [num]: false }));
      delete diceTapTimersRef.current[num];
    }, 1000);

    showNavDoneNotification(num);
    if (typeof window.onDiceSelected === 'function') {
      window.onDiceSelected(num);
    } else {
      onSelectDice(num);
    }
  };

  const modeLabel =
    activeMode === 'ONLINE'
      ? 'ONLINE MODE'
      : activeMode === 'FRIENDS'
      ? 'FRIENDS MODE'
      : activeMode === 'TEAM_UP'
      ? 'TEAM UP MODE'
      : activeMode === 'COMPUTER'
      ? 'COMPUTER'
      : activeMode === 'PASS_N_PLAY'
      ? 'PASS N PLAY'
      : 'MANUAL MODE';

  if (viewState === 'closed') {
    return null;
  }

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Poppins:wght@700;800;900&display=swap');

        #floating-controller,
        #minimized-bubble,
        #nav-done-toast {
          font-family: 'Poppins', sans-serif;
          user-select: none;
          -webkit-tap-highlight-color: transparent;
          box-sizing: border-box;
        }

        #floating-controller *,
        #minimized-bubble *,
        #nav-done-toast * {
          font-family: 'Poppins', sans-serif;
          box-sizing: border-box;
        }

        /* ================= FLOATING LUDO MANUAL CONTROLLER (AVIATOR THEME) ================= */
        #floating-controller {
          width: 232px;
          background: #1A0003;
          border-radius: 16px;
          border: 3px solid #FF1744;
          box-shadow: 0 10px 28px rgba(0, 0, 0, 0.85), 0 0 18px rgba(255, 23, 68, 0.45);
          overflow: hidden;
          position: fixed;
          top: 75px;
          left: 50%;
          transform: translateX(-50%);
          z-index: 9000;
          touch-action: none;
        }

        .fp-header {
          background: linear-gradient(90deg, #B3001B 0%, #4A0009 100%);
          color: #FFFFFF;
          padding: 8px 10px;
          border-bottom: 3px solid #FF1744;
          display: flex;
          justify-content: space-between;
          align-items: center;
          cursor: move;
        }

        .fp-title {
          font-weight: 900;
          font-size: 10.5px;
          display: flex;
          align-items: center;
          gap: 6px;
          min-width: 0;
        }

        .fp-title img {
          width: 24px;
          height: 24px;
          border-radius: 50%;
          border: 2px solid #FFFFFF;
          background: #1A0003;
          object-fit: cover;
          flex-shrink: 0;
        }

        .fp-title-text {
          min-width: 0;
          line-height: 1.15;
        }

        .fp-uid {
          font-size: 8px;
          font-weight: 800;
          color: #FFB3C1;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          max-width: 96px;
          min-height: 10px;
        }

        .fp-badge {
          background: #FF1744;
          color: #FFFFFF;
          font-size: 8.5px;
          font-weight: 900;
          padding: 2px 6px;
          border-radius: 4px;
          border: 1px solid #FFFFFF;
          flex-shrink: 0;
        }

        .fp-body {
          padding: 10px;
          background: radial-gradient(circle, #3B0007 0%, #160002 100%);
        }

        /* Server & Engine Details Bar */
        .ctrl-details-box {
          background: #120002;
          border: 1.5px solid #FF1744;
          border-radius: 9px;
          padding: 5.5px 8px;
          margin-bottom: 8px;
          display: flex;
          flex-direction: column;
          gap: 3.5px;
          box-shadow: inset 0 0 10px rgba(255, 23, 68, 0.25);
        }

        .cd-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-size: 8px;
          font-weight: 800;
          color: #FFB3C1;
          letter-spacing: 0.3px;
        }

        .cd-row b {
          color: #FFFFFF;
          font-weight: 900;
        }

        .cd-green { color: #00FF66 !important; }
        .cd-divider { height: 1px; background: rgba(255, 23, 68, 0.3); }

        /* Manual 1-6 Dice Stage */
        .manual-stage-box {
          background: #120002;
          border: 2px solid #FF1744;
          border-radius: 10px;
          padding: 8px;
          margin-bottom: 9px;
          box-shadow: inset 0 0 12px rgba(255, 23, 68, 0.35);
        }

        .manual-top-caption {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 7px;
          padding-bottom: 5px;
          border-bottom: 1px solid rgba(255, 23, 68, 0.4);
        }

        .mtc-title {
          font-size: 8.2px;
          font-weight: 900;
          color: #FFB3C1;
          letter-spacing: 0.5px;
        }

        .mtc-ready {
          font-size: 7.5px;
          font-weight: 900;
          color: #00FF66;
        }

        .dice-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 7px;
        }

        .dice-num-btn {
          background: linear-gradient(180deg, #FF1744 0%, #B3001B 100%);
          color: #FFFFFF;
          border: 2px solid #FFFFFF;
          border-radius: 10px;
          height: 45px;
          font-size: 21px;
          font-weight: 900;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          box-shadow: 0 0 12px rgba(255, 23, 68, 0.5);
          transition: transform 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
        }

        /* Tapped state: Black + Shrink for 1 second */
        .dice-num-btn.tapped-black {
          background: #090001;
          color: #FFFFFF;
          border-color: #FF1744;
          transform: scale(0.86);
          box-shadow: 0 0 6px rgba(0, 0, 0, 0.8);
        }

        /* HIDE & EXIT Buttons */
        .fp-sub-btns {
          display: flex;
          gap: 8px;
        }

        .fp-sub-btn {
          flex: 1;
          padding: 7.5px;
          border-radius: 8px;
          font-size: 11px;
          font-weight: 900;
          border: 2px solid #FFFFFF;
          color: #FFFFFF;
          cursor: pointer;
          text-transform: uppercase;
          transition: transform 0.12s;
        }

        .fp-sub-btn:active { transform: scale(0.95); }
        #hideControllerBtn { background: #380007; }
        #exitControllerBtn { background: #E60023; box-shadow: 0 0 10px rgba(255, 23, 68, 0.45); }

        /* Minimized Floating Bubble */
        #minimized-bubble {
          width: 62px;
          height: 62px;
          border-radius: 50%;
          background: conic-gradient(#FF1744, #FFFFFF, #FF007F, #FF1744);
          padding: 4px;
          box-shadow: 0 4px 14px rgba(255, 23, 68, 0.8);
          position: fixed;
          top: 90px;
          right: 16px;
          z-index: 9000;
          touch-action: none;
          cursor: pointer;
        }

        #minimized-bubble img {
          width: 100%;
          height: 100%;
          border-radius: 50%;
          background: #1A0003;
          border: 2px solid #FFFFFF;
          object-fit: cover;
        }

        /* Bottom Navigation Bar Area Notification (e.g. "6 DONE") */
        #nav-done-toast {
          position: fixed;
          bottom: 14px;
          left: 50%;
          transform: translateX(-50%) translateY(20px);
          opacity: 0;
          pointer-events: none;
          background: #1A0003;
          color: #FFFFFF;
          border: 2px solid #FF1744;
          padding: 8px 18px;
          border-radius: 30px;
          font-size: 12.5px;
          font-weight: 900;
          letter-spacing: 0.8px;
          display: flex;
          align-items: center;
          gap: 8px;
          z-index: 10001;
          box-shadow: 0 6px 20px rgba(255, 23, 68, 0.55);
          transition: opacity 0.2s ease, transform 0.22s ease;
          white-space: nowrap;
        }

        #nav-done-toast.show {
          opacity: 1;
          transform: translateX(-50%) translateY(0);
        }

        .done-check-dot {
          width: 17px;
          height: 17px;
          border-radius: 50%;
          background: #00FF66;
          color: #0F0002;
          display: flex;
          align-items: center;
          justify-content: center;
        }
      `}</style>

      {/* BOTTOM NAVIGATION BAR NOTIFICATION */}
      <div id="nav-done-toast" className={toastShow ? 'show' : ''}>
        <span className="done-check-dot">
          <svg
            width="10"
            height="10"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </span>
        <span id="nav-done-text">{toastNum !== null ? `${toastNum} DONE` : '6 DONE'}</span>
      </div>

      {/* FLOATING MANUAL CONTROLLER */}
      <div
        id="floating-controller"
        ref={panelRef}
        style={{ display: viewState === 'open' ? 'block' : 'none' }}
      >
        <div className="fp-header">
          <div className="fp-title">
            <img
              src="https://i.supaimg.com/7476596c-0dc0-4047-81db-54f6d0845ec5/49c3822a-9d17-4ae1-a8da-156741f8f9f7.gif"
              alt="Controller"
            />
            <div className="fp-title-text">
              <div>LUDO CONTROLLER</div>
              <div className="fp-uid" id="fc-profile-display">
                ID: {displayId}
              </div>
            </div>
          </div>
          <div className="fp-badge">ACTIVE</div>
        </div>

        <div className="fp-body">
          <div className="ctrl-details-box">
            <div className="cd-row">
              <span>
                SERVER: <b className="cd-green">ONLINE</b>
              </span>
              <span>
                PING:{' '}
                <b className="cd-green" id="fc-live-ping">
                  {pingMs}ms
                </b>
              </span>
            </div>
            <div className="cd-divider"></div>
            <div className="cd-row">
              <span>
                ENGINE: <b>SYNCED</b>
              </span>
              <span>
                <b>{modeLabel}</b>
              </span>
            </div>
          </div>

          <div className="manual-stage-box">
            <div className="manual-top-caption">
              <span className="mtc-title">DICE INJECTOR (1-6)</span>
              <span className="mtc-ready">● SHIELD ON</span>
            </div>
            <div className="dice-grid">
              {[1, 2, 3, 4, 5, 6].map((num) => (
                <button
                  key={num}
                  type="button"
                  className={`dice-num-btn ${tappedMap[num] ? 'tapped-black' : ''}`}
                  onClick={() => handleTapManualDice(num)}
                >
                  {num}
                </button>
              ))}
            </div>
          </div>

          <div className="fp-sub-btns">
            <button
              type="button"
              className="fp-sub-btn"
              id="hideControllerBtn"
              onClick={() => setViewState('minimized')}
            >
              HIDE
            </button>
            <button
              type="button"
              className="fp-sub-btn"
              id="exitControllerBtn"
              onClick={() => {
                setViewState('closed');
                if (window.Android && typeof window.Android.closeController === 'function') {
                  window.Android.closeController();
                }
              }}
            >
              EXIT
            </button>
          </div>
        </div>
      </div>

      {/* MINIMIZED BUBBLE */}
      <div
        id="minimized-bubble"
        ref={bubbleRef}
        style={{ display: viewState === 'minimized' ? 'block' : 'none' }}
        onClick={() => {
          if (bubbleDraggedRef.current) {
            bubbleDraggedRef.current = false;
            return;
          }
          setViewState('open');
        }}
      >
        <img
          src="https://i.supaimg.com/7476596c-0dc0-4047-81db-54f6d0845ec5/49c3822a-9d17-4ae1-a8da-156741f8f9f7.gif"
          alt="Ludo"
        />
      </div>
    </>
  );
};
