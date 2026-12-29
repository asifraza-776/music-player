import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useUI } from '../context/UIContext';

function classifyNetwork({ online, kbps, pingMs, isBufferingSlow }) {
  if (!online || pingMs === -1) return 'offline';
  if (isBufferingSlow) return 'slow';
  if (typeof kbps === 'number' && kbps < 120) return 'slow';
  if (typeof pingMs === 'number' && pingMs > 700) return 'slow';
  return 'good';
}

function formatKbpsDesktop(kbps) {
  if (typeof kbps !== 'number' || kbps <= 0) return 'Checking...';
  if (kbps >= 1000) {
    const mbps = Math.max(1.0, kbps / 1024);
    return `${mbps >= 100 ? Math.round(mbps) : mbps.toFixed(1)} MB/s`;
  }
  return `${kbps} KB/s`;
}

function formatKbpsMobile(kbps) {
  if (typeof kbps !== 'number' || kbps <= 0) return '...';
  if (kbps >= 1000) {
    const mbps = Math.max(1.0, kbps / 1024);
    return `${mbps >= 100 ? Math.round(mbps) : mbps.toFixed(1)}MB`;
  }
  return `${kbps}KB`;
}

export default function NetworkMeter() {
  const { showToast } = useUI();
  const [netState, setNetState] = useState(() => ({
    online: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
    kbps: null,
    pingMs: null,
    isBufferingSlow: false,
  }));
  const lastSlowToastRef = useRef(0);
  const inFlightRef = useRef(false);

  const measureRealSpeed = useCallback(async (manual = false) => {
    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
    if (!isOnline) {
      setNetState((prev) => ({ ...prev, online: false, kbps: 0, pingMs: -1 }));
      if (manual) {
        showToast?.('No Internet Connection', 'Only offline-saved songs can play right now', 'error');
      }
      return;
    }
    if (inFlightRef.current && !manual) return;
    inFlightRef.current = true;

    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
    try {
      // 1. Measure real server ping latency
      const tPing0 = performance.now();
      const pingRes = await fetch(`/api/ping?_t=${Date.now()}`, {
        cache: 'no-store',
        signal: ctrl?.signal,
      });
      const pingMs = pingRes.ok ? Math.max(1, Math.round(performance.now() - tPing0)) : -1;

      // 2. Measure real 48 KB uncompressible download throughput in KB/s
      const tDl0 = performance.now();
      const dlRes = await fetch(`/api/speedtest?_t=${Date.now()}`, {
        cache: 'no-store',
        signal: ctrl?.signal,
      });
      const buf = await dlRes.arrayBuffer();
      if (timeoutId) clearTimeout(timeoutId);

      const dlSec = Math.max(0.004, (performance.now() - tDl0) / 1000);
      const bytes = buf.byteLength || 49152;
      const kbps = Math.max(1, Math.round(bytes / 1024 / dlSec));

      setNetState({
        online: true,
        kbps,
        pingMs,
        isBufferingSlow: false,
      });

      if (manual) {
        const status = classifyNetwork({ online: true, kbps, pingMs, isBufferingSlow: false });
        const speedText = formatKbpsDesktop(kbps);
        if (status === 'slow') {
          showToast?.('Slow Internet Speed', `Real Speed: ${speedText} (Ping ${pingMs}ms) — audio may buffer`, 'warning');
        } else {
          showToast?.('Real Internet Speed', `${speedText} • Ping ${pingMs}ms`, 'success');
        }
      }
    } catch (e) {
      if (timeoutId) clearTimeout(timeoutId);
      const stillOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
      setNetState((prev) => ({
        ...prev,
        online: stillOnline,
        kbps: stillOnline ? 0 : 0,
        pingMs: stillOnline ? 999 : -1,
      }));
      if (manual) {
        showToast?.('Network Issue', 'Could not measure speed — slow or unstable connection', 'warning');
      }
    } finally {
      inFlightRef.current = false;
    }
  }, [showToast]);

  useEffect(() => {
    measureRealSpeed(false);

    const handleOffline = () => {
      setNetState({ online: false, kbps: 0, pingMs: -1, isBufferingSlow: false });
      showToast?.('Internet Disconnected', 'You are offline — saved songs will still play', 'error');
    };

    const handleOnline = () => {
      showToast?.('Back Online', 'Measuring live speed...', 'info');
      measureRealSpeed(false);
    };

    const handleBufferStall = () => {
      setNetState((prev) => ({ ...prev, isBufferingSlow: true }));
      measureRealSpeed(false);
      const now = Date.now();
      if (now - lastSlowToastRef.current > 45000) {
        lastSlowToastRef.current = now;
        showToast?.('Slow Internet Detected', 'Song buffering due to weak network speed', 'warning');
      }
    };

    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    const handleConnChange = () => measureRealSpeed(false);
    conn?.addEventListener?.('change', handleConnChange);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    window.addEventListener('melodysphere-network-stall', handleBufferStall);

    const intervalId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        measureRealSpeed(false);
      }
    }, 25000);

    return () => {
      conn?.removeEventListener?.('change', handleConnChange);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('melodysphere-network-stall', handleBufferStall);
      clearInterval(intervalId);
    };
  }, [measureRealSpeed, showToast]);

  const status = classifyNetwork(netState);
  const { kbps, pingMs } = netState;

  let desktopLabel = 'Checking...';
  let mobileLabel = '...';
  if (status === 'offline') {
    desktopLabel = 'Offline';
    mobileLabel = 'Off';
  } else if (typeof kbps === 'number' && kbps > 0) {
    desktopLabel = status === 'slow' ? `Slow • ${formatKbpsDesktop(kbps)}` : formatKbpsDesktop(kbps);
    mobileLabel = formatKbpsMobile(kbps);
  }

  const tooltipText =
    status === 'offline'
      ? 'No Internet Connection (Tap to retry)'
      : `Real Download Speed: ${formatKbpsDesktop(kbps)}${typeof pingMs === 'number' && pingMs > 0 ? ` • Ping ${pingMs}ms` : ''} — Tap to re-test`;

  return (
    <button
      id="headerNetworkMeter"
      type="button"
      className={`pwa-header-btn net-speed-pill net-${status}`}
      onClick={() => measureRealSpeed(true)}
      title={tooltipText}
      aria-label={tooltipText}
    >
      <span className="net-speed-dot" aria-hidden="true"></span>
      <span className="net-speed-text-desktop">{desktopLabel}</span>
      <span className="net-speed-text-mobile">{mobileLabel}</span>
    </button>
  );
}
