import React, { useState, useEffect, useRef } from 'react';
import { LobbyType } from '../types/game';

interface FloatingControllerProps {
  playerId: string;
  activeMode: LobbyType | null;
  onSelectDice: (diceNum: number) => void;
}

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

export const FloatingController: React.FC<FloatingControllerProps> = ({
  playerId,
  activeMode,
  onSelectDice,
}) => {
  const [displayId, setDisplayId] = useState<string>(playerId);
  const [pingMs, setPingMs] = useState<number>(14);
  const [tappedDice, setTappedDice] = useState<Record<number, boolean>>({});
  const [toastText, setToastText] = useState<string>('6 DONE');
  const [showToast, setShowToast] = useState<boolean>(false);
  const [minimized, setMinimized] = useState<boolean>(false);
  const [closed, setClosed] = useState<boolean>(false);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const diceTimersRef = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draggedBubbleRef = useRef<boolean>(false);

  // Sync playerId automatically whenever user profile loads or updates
  useEffect(() => {
    setDisplayId(playerId);
  }, [playerId]);

  // Expose exact developer hooks from user's control_71252468.html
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
  }, [onSelectDice]);

  // Live Ping Indicator (11ms - 19ms)
  useEffect(() => {
    const interval = setInterval(() => {
      setPingMs(Math.floor(Math.random() * 9) + 11);
    }, 2800);
    return () => clearInterval(interval);
  }, []);

  // Touch & Mouse Dragging for Floating Panel & Minimized Bubble
  useEffect(() => {
    const attachDrag = (el: HTMLDivElement | null, isBubble: boolean) => {
      if (!el) return () => {};
      let startX = 0;
      let startY = 0;
      let initLeft = 0;
      let initTop = 0;
      let isDown = false;
      let moved = false;

      const onStart = (clientX: number, clientY: number, target: EventTarget | null) => {
        if (target instanceof HTMLElement && target.tagName === 'BUTTON') return;
        const parent = el.offsetParent as HTMLElement | null;
        if (!parent) return;
        isDown = true;
        moved = false;
        const rect = el.getBoundingClientRect();
        const parentRect = parent.getBoundingClientRect();
        const curLeft = rect.left - parentRect.left;
        const curTop = rect.top - parentRect.top;
        el.style.transform = 'none';
        el.style.left = `${curLeft}px`;
        el.style.top = `${curTop}px`;
        el.style.right = 'auto';
        startX = clientX;
        startY = clientY;
        initLeft = curLeft;
        initTop = curTop;
      };

      const onMove = (clientX: number, clientY: number, e?: Event) => {
        if (!isDown) return;
        const parent = el.offsetParent as HTMLElement | null;
        const dx = clientX - startX;
        const dy = clientY - startY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;

        let nextLeft = initLeft + dx;
        let nextTop = initTop + dy;

        if (parent) {
          const pad = 6;
          const maxLeft = Math.max(pad, parent.clientWidth - el.offsetWidth - pad);
          const maxTop = Math.max(pad, parent.clientHeight - el.offsetHeight - pad);
          nextLeft = Math.min(Math.max(pad, nextLeft), maxLeft);
          nextTop = Math.min(Math.max(pad, nextTop), maxTop);
        }

        el.style.left = `${nextLeft}px`;
        el.style.top = `${nextTop}px`;
        if (e && e.cancelable) e.preventDefault();
      };

      const onEnd = () => {
        if (!isDown) return;
        isDown = false;
        if (isBubble) {
          draggedBubbleRef.current = moved;
        }
      };

      const handleTouchStart = (e: TouchEvent) => {
        const t = e.touches[0];
        if (t) onStart(t.clientX, t.clientY, e.target);
      };
      const handleTouchMove = (e: TouchEvent) => {
        const t = e.touches[0];
        if (t) onMove(t.clientX, t.clientY, e);
      };
      const handleTouchEnd = () => onEnd();

      const handleMouseDown = (e: MouseEvent) => {
        onStart(e.clientX, e.clientY, e.target);
      };
      const handleMouseMove = (e: MouseEvent) => {
        onMove(e.clientX, e.clientY, e);
      };
      const handleMouseUp = () => onEnd();

      el.addEventListener('touchstart', handleTouchStart, { passive: true });
      el.addEventListener('touchmove', handleTouchMove, { passive: false });
      el.addEventListener('touchend', handleTouchEnd);
      el.addEventListener('mousedown', handleMouseDown);
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);

      return () => {
        el.removeEventListener('touchstart', handleTouchStart);
        el.removeEventListener('touchmove', handleTouchMove);
        el.removeEventListener('touchend', handleTouchEnd);
        el.removeEventListener('mousedown', handleMouseDown);
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);
      };
    };

    const cleanPanel = attachDrag(panelRef.current, false);
    const cleanBubble = attachDrag(bubbleRef.current, true);
    return () => {
      cleanPanel();
      cleanBubble();
    };
  }, [minimized, closed]);

  const triggerNavDoneNotification = (num: number) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setShowToast(false);
    setTimeout(() => {
      setToastText(`${num} DONE`);
      setShowToast(true);
      toastTimerRef.current = setTimeout(() => {
        setShowToast(false);
      }, 1800);
    }, 15);
  };

  const handleTapManualDice = (num: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (diceTimersRef.current[num]) {
      clearTimeout(diceTimersRef.current[num]);
    }
    setTappedDice((prev) => ({ ...prev, [num]: true }));
    diceTimersRef.current[num] = setTimeout(() => {
      setTappedDice((prev) => ({ ...prev, [num]: false }));
      delete diceTimersRef.current[num];
    }, 1000);

    triggerNavDoneNotification(num);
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
      : activeMode === 'COMPUTER'
      ? 'COMPUTER'
      : activeMode === 'PASS_N_PLAY'
      ? 'PASS N PLAY'
      : activeMode === 'TEAM_UP'
      ? 'TEAM UP'
      : 'MANUAL MODE';

  if (closed) return null;

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Montserrat:wght@700;800;900&family=Sora:wght@600;700;800&display=swap');

        .ludo-ctrl-root {
          --red-glow: #FF1744;
          --red-deep: #C8002A;
          --pink-rose: #FF2A7A;
          --green-pro: #00D26A;
          --green-dark: #009E4F;
          --green-soft: #E6FBF0;
          --pure-white: #FFFFFF;
          --ink-black: #0C0E14;
          --ink-muted: #5A6475;
          font-family: 'Sora', sans-serif;
          user-select: none;
          -webkit-tap-highlight-color: transparent;
          -webkit-font-smoothing: antialiased;
        }

        .ludo-ctrl-root .running-border-box {
          padding: 2.5px;
          border-radius: 19px;
          background: linear-gradient(120deg, var(--red-glow), var(--pink-rose), var(--green-pro), var(--red-glow));
          background-size: 300% 300%;
          animation: ctrlBorderCornerRun 3s linear infinite;
          box-shadow: 0 14px 36px rgba(200, 0, 42, 0.32), 0 4px 12px rgba(0, 0, 0, 0.16);
        }

        .ludo-ctrl-root #floating-controller {
          width: 226px;
          max-width: calc(100% - 12px);
          position: absolute;
          top: 64px;
          left: 50%;
          transform: translateX(-50%);
          z-index: 9000;
          touch-action: none;
        }

        .ludo-ctrl-root .ctrl-inner {
          background: linear-gradient(180deg, #FFFFFF 0%, #FFF4F7 100%);
          border-radius: 17px;
          padding: 8px;
          color: var(--ink-black);
          overflow: hidden;
        }

        .ludo-ctrl-root .ctrl-top-bar {
          background: linear-gradient(135deg, #FF1744 0%, #E00B3C 55%, #FF2A7A 100%);
          border-radius: 11px;
          padding: 6px 8px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 6px;
          cursor: move;
          box-shadow: 0 4px 12px rgba(224, 11, 60, 0.28);
        }

        .ludo-ctrl-root .ctrl-brand {
          display: flex;
          align-items: center;
          gap: 6px;
          min-width: 0;
        }

        .ludo-ctrl-root .ctrl-avatar {
          width: 25px;
          height: 25px;
          border-radius: 50%;
          border: 1.5px solid var(--pure-white);
          overflow: hidden;
          flex-shrink: 0;
          background: var(--pure-white);
        }

        .ludo-ctrl-root .ctrl-avatar img {
          width: 100%;
          height: 100%;
          object-fit: cover;
        }

        .ludo-ctrl-root .ctrl-id-wrap {
          min-width: 0;
        }

        .ludo-ctrl-root .ctrl-title {
          font-family: 'Montserrat', sans-serif;
          font-size: 8.8px;
          font-weight: 900;
          color: var(--pure-white);
          letter-spacing: 0.6px;
          line-height: 1.15;
        }

        .ludo-ctrl-root .ctrl-uid {
          font-family: 'Montserrat', sans-serif;
          font-size: 7.8px;
          font-weight: 700;
          color: rgba(255, 255, 255, 0.92);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          max-width: 92px;
          min-height: 10px;
        }

        .ludo-ctrl-root .status-pill {
          border-radius: 20px;
          padding: 2.5px 7px;
          display: flex;
          align-items: center;
          gap: 4px;
          font-family: 'Montserrat', sans-serif;
          font-size: 7.2px;
          font-weight: 900;
          background: var(--green-pro);
          color: var(--pure-white);
          box-shadow: 0 0 10px rgba(0, 210, 106, 0.6);
          flex-shrink: 0;
          letter-spacing: 0.5px;
        }

        .ludo-ctrl-root .status-dot {
          width: 5px;
          height: 5px;
          border-radius: 50%;
          background: var(--pure-white);
          animation: ctrlPulseDot 0.9s infinite alternate;
        }

        .ludo-ctrl-root .ctrl-details-box {
          background: var(--pure-white);
          border: 1.5px solid rgba(255, 23, 68, 0.2);
          border-radius: 10px;
          padding: 5.5px 7px;
          margin-bottom: 7px;
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .ludo-ctrl-root .cd-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-family: 'Montserrat', sans-serif;
          font-size: 7.8px;
          font-weight: 800;
          color: var(--ink-muted);
          letter-spacing: 0.3px;
        }

        .ludo-ctrl-root .cd-row b {
          color: var(--ink-black);
          font-weight: 900;
        }

        .ludo-ctrl-root .cd-green { color: var(--green-dark) !important; }
        .ludo-ctrl-root .cd-red { color: var(--red-deep) !important; }

        .ludo-ctrl-root .cd-divider {
          height: 1px;
          background: rgba(255, 23, 68, 0.12);
        }

        .ludo-ctrl-root .manual-stage-box {
          background: var(--pure-white);
          border: 1.5px solid rgba(255, 23, 68, 0.2);
          border-radius: 12px;
          padding: 8px;
          margin-bottom: 7px;
        }

        .ludo-ctrl-root .manual-top-caption {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 7px;
          padding-bottom: 5px;
          border-bottom: 1px dashed rgba(255, 23, 68, 0.2);
        }

        .ludo-ctrl-root .mtc-title {
          font-family: 'Montserrat', sans-serif;
          font-size: 8.2px;
          font-weight: 900;
          color: var(--red-deep);
          letter-spacing: 0.5px;
        }

        .ludo-ctrl-root .mtc-ready {
          font-family: 'Montserrat', sans-serif;
          font-size: 7.5px;
          font-weight: 900;
          color: var(--green-dark);
          background: var(--green-soft);
          padding: 2px 6px;
          border-radius: 10px;
        }

        .ludo-ctrl-root .dice-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 7px;
        }

        .ludo-ctrl-root .dice-num-btn {
          background: linear-gradient(145deg, #FF244C 0%, #E0002D 60%, #FF1E56 100%);
          color: var(--pure-white);
          border: none;
          border-radius: 11px;
          height: 46px;
          font-family: 'Montserrat', sans-serif;
          font-size: 21px;
          font-weight: 900;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          box-shadow: 0 5px 14px rgba(255, 23, 68, 0.36);
          transition: transform 0.16s cubic-bezier(0.22, 1, 0.36, 1), background 0.15s ease, box-shadow 0.16s ease;
        }

        .ludo-ctrl-root .dice-num-btn.tapped-black {
          background: linear-gradient(145deg, #18181B 0%, #050507 100%);
          color: var(--pure-white);
          transform: scale(0.86);
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);
        }

        .ludo-ctrl-root .ctrl-bottom-actions {
          display: flex;
          gap: 6px;
        }

        .ludo-ctrl-root .btn-ctrl-hide {
          flex: 1;
          padding: 8.5px 6px;
          border-radius: 9px;
          border: none;
          background: linear-gradient(135deg, #00D26A 0%, #00A854 100%);
          color: var(--pure-white);
          font-family: 'Montserrat', sans-serif;
          font-size: 9px;
          font-weight: 900;
          text-transform: uppercase;
          letter-spacing: 0.6px;
          cursor: pointer;
          box-shadow: 0 4px 10px rgba(0, 210, 106, 0.3);
        }

        .ludo-ctrl-root .btn-ctrl-exit {
          flex: 1;
          padding: 8.5px 6px;
          border-radius: 9px;
          border: none;
          background: var(--ink-black);
          color: var(--pure-white);
          font-family: 'Montserrat', sans-serif;
          font-size: 9px;
          font-weight: 900;
          text-transform: uppercase;
          letter-spacing: 0.6px;
          cursor: pointer;
          box-shadow: 0 4px 10px rgba(12, 14, 20, 0.24);
        }

        .ludo-ctrl-root .btn-ctrl-hide:active,
        .ludo-ctrl-root .btn-ctrl-exit:active {
          transform: scale(0.95);
        }

        .ludo-ctrl-root #controller-bubble {
          width: 50px;
          height: 50px;
          border-radius: 50%;
          padding: 2.5px;
          position: absolute;
          top: 95px;
          right: 10px;
          z-index: 9500;
          cursor: pointer;
          touch-action: none;
          background: linear-gradient(135deg, var(--red-glow), var(--pink-rose), var(--green-pro));
          box-shadow: 0 8px 22px rgba(255, 23, 68, 0.45);
        }

        .ludo-ctrl-root #controller-bubble img {
          width: 100%;
          height: 100%;
          border-radius: 50%;
          object-fit: cover;
          border: 2px solid var(--pure-white);
        }

        .ludo-ctrl-root .bubble-tag {
          position: absolute;
          bottom: -5px;
          left: 50%;
          transform: translateX(-50%);
          background: var(--red-deep);
          border: 1px solid var(--pure-white);
          color: var(--pure-white);
          font-family: 'Montserrat', sans-serif;
          font-size: 6.5px;
          font-weight: 900;
          padding: 1px 6px;
          border-radius: 6px;
          white-space: nowrap;
        }

        .ludo-ctrl-root #nav-done-toast {
          position: absolute;
          bottom: 14px;
          left: 50%;
          transform: translateX(-50%) translateY(20px);
          opacity: 0;
          pointer-events: none;
          background: rgba(12, 14, 20, 0.95);
          backdrop-filter: blur(8px);
          color: var(--pure-white);
          border: 1.5px solid rgba(0, 210, 106, 0.8);
          padding: 8.5px 18px;
          border-radius: 30px;
          font-family: 'Montserrat', sans-serif;
          font-size: 12.5px;
          font-weight: 900;
          letter-spacing: 0.9px;
          display: flex;
          align-items: center;
          gap: 8px;
          z-index: 10001;
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35), 0 0 14px rgba(0, 210, 106, 0.25);
          transition: opacity 0.2s ease, transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
          white-space: nowrap;
        }

        .ludo-ctrl-root #nav-done-toast.show {
          opacity: 1;
          transform: translateX(-50%) translateY(0);
        }

        .ludo-ctrl-root .done-check-dot {
          width: 17px;
          height: 17px;
          border-radius: 50%;
          background: var(--green-pro);
          display: flex;
          align-items: center;
          justify-content: center;
          color: var(--pure-white);
        }

        @keyframes ctrlBorderCornerRun {
          0% { background-position: 0% 50%; }
          50% { background-position: 100% 50%; }
          100% { background-position: 0% 50%; }
        }

        @keyframes ctrlPulseDot {
          0% { opacity: 0.45; }
          100% { opacity: 1; }
        }
      `}</style>

      <div className="ludo-ctrl-root" onClick={(e) => e.stopPropagation()}>
        {/* BOTTOM NAVIGATION BAR NOTIFICATION (e.g. 6 DONE) */}
        <div id="nav-done-toast" className={showToast ? 'show' : ''}>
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
          <span id="nav-done-text">{toastText}</span>
        </div>

        {/* FLOATING MANUAL CONTROLLER */}
        <div
          id="floating-controller"
          ref={panelRef}
          className="running-border-box"
          style={{ display: minimized ? 'none' : 'block' }}
        >
          <div className="ctrl-inner">
            <div className="ctrl-top-bar">
              <div className="ctrl-brand">
                <div className="ctrl-avatar">
                  <img
                    src="https://i.supaimg.com/7476596c-0dc0-4047-81db-54f6d0845ec5/49c3822a-9d17-4ae1-a8da-156741f8f9f7.gif"
                    alt="Controller"
                  />
                </div>
                <div className="ctrl-id-wrap">
                  <div className="ctrl-title">LUDO CONTROLLER</div>
                  <div className="ctrl-uid" id="fc-profile-display" title={displayId}>
                    ID: {displayId}
                  </div>
                </div>
              </div>
              <div className="status-pill">
                <span className="status-dot"></span>
                <span>ACTIVE</span>
              </div>
            </div>

            <div className="ctrl-details-box">
              <div className="cd-row">
                <span>
                  SERVER: <b className="cd-green">ONLINE</b>
                </span>
                <span>
                  PING: <b className="cd-green" id="fc-live-ping">{pingMs}ms</b>
                </span>
              </div>
              <div className="cd-divider"></div>
              <div className="cd-row">
                <span>
                  ENGINE: <b className="cd-red">SYNCED</b>
                </span>
                <span>
                  <b>{modeLabel}</b>
                </span>
              </div>
            </div>

            <div className="manual-stage-box">
              <div className="manual-top-caption">
                <span className="mtc-title">DICE INJECTOR (1-6)</span>
                <span className="mtc-ready">SHIELD ON</span>
              </div>
              <div className="dice-grid">
                {[1, 2, 3, 4, 5, 6].map((num) => (
                  <button
                    key={num}
                    type="button"
                    className={`dice-num-btn ${tappedDice[num] ? 'tapped-black' : ''}`}
                    onClick={(e) => handleTapManualDice(num, e)}
                  >
                    {num}
                  </button>
                ))}
              </div>
            </div>

            <div className="ctrl-bottom-actions">
              <button
                type="button"
                className="btn-ctrl-hide"
                id="hideControllerBtn"
                onClick={(e) => {
                  e.stopPropagation();
                  setMinimized(true);
                }}
              >
                HIDE
              </button>
              <button
                type="button"
                className="btn-ctrl-exit"
                id="exitControllerBtn"
                onClick={(e) => {
                  e.stopPropagation();
                  setClosed(true);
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

        {/* MINIMIZED FLOATING BUBBLE */}
        <div
          id="controller-bubble"
          ref={bubbleRef}
          style={{ display: minimized ? 'block' : 'none' }}
          onClick={(e) => {
            e.stopPropagation();
            if (draggedBubbleRef.current) {
              draggedBubbleRef.current = false;
              return;
            }
            setMinimized(false);
          }}
        >
          <img
            src="https://i.supaimg.com/7476596c-0dc0-4047-81db-54f6d0845ec5/49c3822a-9d17-4ae1-a8da-156741f8f9f7.gif"
            alt="Ludo"
          />
          <span className="bubble-tag">LUDO</span>
        </div>
      </div>
    </>
  );
};
