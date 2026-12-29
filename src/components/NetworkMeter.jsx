import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useUI } from '../context/UIContext';

function readConnectionInfo() {
  if (typeof navigator === 'undefined') return { online: true, downlink: null, effectiveType: '' };
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  return {
    online: navigator.onLine !== false,
    downlink: typeof conn?.downlink === 'number' && conn.downlink > 0 ? conn.downlink : null,
    effectiveType: String(conn?.effectiveType || '').toLowerCase(),
  };
}

function classifyNetwork({ online, downlink, effectiveType, pingMs, isBufferingSlow }) {
  if (!online || pingMs === -1) return 'offline';
  if (isBufferingSlow) return 'slow';
  if (typeof pingMs === 'number' && pingMs > 600) return 'slow';
  // Only flag navigator.connection slow estimate when ping isn't clearly fast (< 150ms)
  const pingNotFast = pingMs === null || pingMs > 150;
  if (pingNotFast && (effectiveType === 'slow-2g' || effectiveType === '2g')) return 'slow';
  if (pingNotFast && effectiveType === '3g' && (downlink === null || downlink < 1.5)) return 'slow';
  if (pingNotFast && typeof downlink === 'number' && downlink < 1.2) return 'slow';
  return 'good';
}

export default function NetworkMeter() {
  const { showToast } = useUI();
  const [netState, setNetState] = useState(() => {
    const info = readConnectionInfo();
    return { ...info, pingMs: null, isBufferingSlow: false };
  });
  const lastSlowToastRef = useRef(0);

  const measurePing = useCallback(async (manual = false) => {
    const info = readConnectionInfo();
    if (!info.online) {
      setNetState((prev) => ({ ...prev, ...info, pingMs: -1 }));
      if (manual) {
        showToast?.('No Internet Connection', 'Only offline-saved songs can play right now', 'error');
      }
      return;
    }

    const t0 = performance.now();
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = ctrl ? setTimeout(() => ctrl.abort(), 4500) : null;
    try {
      const res = await fetch(`/api/ping?_t=${Date.now()}`, {
        cache: 'no-store',
        signal: ctrl?.signal,
      });
      if (timeoutId) clearTimeout(timeoutId);
      const ms = Math.max(1, Math.round(performance.now() - t0));
      const nextInfo = readConnectionInfo();
      const nextPing = res.ok ? ms : -1;
      setNetState((prev) => ({ ...prev, ...nextInfo, pingMs: nextPing, isBufferingSlow: false }));

      if (manual) {
        const status = classifyNetwork({ ...nextInfo, pingMs: nextPing, isBufferingSlow: false });
        const speedStr = nextInfo.downlink ? `${nextInfo.downlink.toFixed(1)} Mbps` : `${ms}ms ping`;
        const typeStr = nextInfo.effectiveType ? `${nextInfo.effectiveType.toUpperCase()} • ` : '';
        if (status === 'offline') {
          showToast?.('Network Offline', 'Check your Wi-Fi or mobile data', 'error');
        } else if (status === 'slow') {
          showToast?.('Slow Network Detected', `${typeStr}${speedStr} (${ms}ms) — audio may buffer`, 'warning');
        } else {
          showToast?.('Internet Speed Good', `${typeStr}${speedStr} (${ms}ms)`, 'success');
        }
      }
    } catch (e) {
      if (timeoutId) clearTimeout(timeoutId);
      const nextInfo = readConnectionInfo();
      setNetState((prev) => ({ ...prev, ...nextInfo, pingMs: nextInfo.online ? 999 : -1 }));
      if (manual) {
        showToast?.('Network Issue', 'Could not reach server — slow or unstable connection', 'warning');
      }
    }
  }, [showToast]);

  useEffect(() => {
    measurePing(false);

    const handleConnChange = () => {
      const info = readConnectionInfo();
      setNetState((prev) => ({ ...prev, ...info }));
      measurePing(false);
    };

    const handleOffline = () => {
      setNetState((prev) => ({ ...prev, online: false, pingMs: -1 }));
      showToast?.('Internet Disconnected', 'You are offline — saved songs will still play', 'error');
    };

    const handleOnline = () => {
      showToast?.('Back Online', 'Checking connection speed...', 'info');
      measurePing(false);
    };

    const handleBufferStall = () => {
      const info = readConnectionInfo();
      setNetState((prev) => ({ ...prev, ...info, isBufferingSlow: true }));
      measurePing(false);
      const now = Date.now();
      if (now - lastSlowToastRef.current > 45000) {
        lastSlowToastRef.current = now;
        const label = !info.online
          ? 'No internet connection'
          : info.downlink
          ? `Slow network (${info.downlink.toFixed(1)} Mbps)`
          : 'Slow or unstable internet';
        showToast?.(label, 'Song buffering due to weak network', 'warning');
      }
    };

    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    conn?.addEventListener?.('change', handleConnChange);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    window.addEventListener('melodysphere-network-stall', handleBufferStall);

    const intervalId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        measurePing(false);
      }
    }, 20000);

    return () => {
      conn?.removeEventListener?.('change', handleConnChange);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('melodysphere-network-stall', handleBufferStall);
      clearInterval(intervalId);
    };
  }, [measurePing, showToast]);

  const status = classifyNetwork(netState);
  const { downlink, effectiveType, pingMs } = netState;

  let desktopLabel = 'Checking...';
  let mobileLabel = '...';
  if (status === 'offline') {
    desktopLabel = 'Offline';
    mobileLabel = 'Off';
  } else if (downlink !== null && !(status === 'good' && downlink < 1.2)) {
    const cleanMbps = downlink >= 10 ? Math.round(downlink) : Number(downlink.toFixed(1));
    const prefix = status === 'slow' ? 'Slow • ' : effectiveType ? `${effectiveType.toUpperCase()} • ` : '';
    desktopLabel = `${prefix}${cleanMbps} Mbps`;
    mobileLabel = status === 'slow' ? `${cleanMbps}M!` : `${cleanMbps}M`;
  } else if (typeof pingMs === 'number' && pingMs > 0) {
    desktopLabel = status === 'slow' ? `Slow • ${pingMs}ms` : `Fast • ${pingMs}ms`;
    mobileLabel = status === 'slow' ? 'Slow' : `${pingMs}ms`;
  }

  const tooltipText =
    status === 'offline'
      ? 'No Internet Connection (Tap to retry)'
      : `Network: ${status === 'slow' ? 'Slow' : 'Good'}${effectiveType ? ` (${effectiveType.toUpperCase()})` : ''}${downlink ? ` • ${downlink.toFixed(1)} Mbps` : ''}${typeof pingMs === 'number' && pingMs > 0 ? ` • Ping ${pingMs}ms` : ''} — Tap to test`;

  return (
    <button
      id="headerNetworkMeter"
      type="button"
      className={`pwa-header-btn net-speed-pill net-${status}`}
      onClick={() => measurePing(true)}
      title={tooltipText}
      aria-label={tooltipText}
    >
      <span className="net-speed-dot" aria-hidden="true"></span>
      <span className="net-speed-text-desktop">{desktopLabel}</span>
      <span className="net-speed-text-mobile">{mobileLabel}</span>
    </button>
  );
}
