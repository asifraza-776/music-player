import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useUI } from '../context/UIContext';
import { usePlayer } from '../context/PlayerContext';

const SEEN_STORAGE_KEY = 'melodysphere_notif_seen_ids';
const TOASTED_STORAGE_KEY = 'melodysphere_notif_toasted_id';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function formatRelativeTime(iso) {
  if (!iso) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  return days === 1 ? '1d ago' : `${days}d ago`;
}

function getKindMeta(kind) {
  switch (kind) {
    case 'album':
      return { label: 'ALBUM', icon: 'fa-compact-disc', color: 'var(--neon-cyan)' };
    case 'playlist':
      return { label: 'PLAYLIST', icon: 'fa-list-ul', color: 'var(--neon-pink)' };
    case 'song':
      return { label: 'NEW SONG', icon: 'fa-music', color: '#38bdf8' };
    default:
      return { label: 'ALERT', icon: 'fa-bullhorn', color: '#fbbf24' };
  }
}

export default function NotificationBell() {
  const { openModal, showToast } = useUI();
  const { playMusic } = usePlayer();

  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(false);
  const [pushSupported, setPushSupported] = useState(false);
  const [pushConfigured, setPushConfigured] = useState(false);
  const [pushPermission, setPushPermission] = useState('default');
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);

  const [seenIds, setSeenIds] = useState(() => {
    try {
      const raw = localStorage.getItem(SEEN_STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  });

  // Owner Broadcast panel (protected by ADMIN_NOTIFY_KEY on backend)
  const [showAdminForm, setShowAdminForm] = useState(false);
  const [adminKey, setAdminKey] = useState(() => {
    try {
      return sessionStorage.getItem('ms_admin_notify_key') || '';
    } catch (e) {
      return '';
    }
  });
  const [bcKind, setBcKind] = useState('album');
  const [bcTitle, setBcTitle] = useState('');
  const [bcBody, setBcBody] = useState('');
  const [bcTargetId, setBcTargetId] = useState('');
  const [bcTargetTitle, setBcTargetTitle] = useState('');
  const [bcImage, setBcImage] = useState('');
  const [bcSending, setBcSending] = useState(false);

  const wrapRef = useRef(null);

  const markAllSeen = useCallback((items) => {
    const ids = (items || []).map((n) => n.id).filter(Boolean).slice(0, 60);
    if (ids.length === 0) return;
    setSeenIds((prev) => {
      const merged = Array.from(new Set([...ids, ...prev])).slice(0, 80);
      try {
        localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(merged));
      } catch (e) {}
      return merged;
    });
  }, []);

  const fetchNotifications = useCallback(
    async (refresh = false, isInitialLoad = false) => {
      setLoading(true);
      try {
        const res = await fetch(`/api/notifications${refresh ? '?refresh=1' : ''}`, {
          cache: 'no-store',
        });
        const data = await res.json();
        if (data.success && Array.isArray(data.notifications)) {
          setNotifications(data.notifications);
          setPushConfigured(Boolean(data.pushConfigured));

          if (isInitialLoad && data.notifications.length > 0) {
            const top = data.notifications[0];
            try {
              const lastToasted = localStorage.getItem(TOASTED_STORAGE_KEY);
              const rawSeen = localStorage.getItem(SEEN_STORAGE_KEY);
              const seenArr = rawSeen ? JSON.parse(rawSeen) : [];
              if (top?.id && !seenArr.includes(top.id) && lastToasted !== top.id) {
                localStorage.setItem(TOASTED_STORAGE_KEY, top.id);
                showToast('New Release', top.title, 'info');
              }
            } catch (e) {}
          }
        }
      } catch (e) {
        // Silent fallback when offline
      } finally {
        setLoading(false);
      }
    },
    [showToast]
  );

  // Check push support & existing subscription + load initial notifications
  useEffect(() => {
    fetchNotifications(false, true);

    const intervalId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchNotifications(false, false);
      }
    }, 10 * 60 * 1000);

    const supported =
      typeof window !== 'undefined' &&
      'Notification' in window &&
      'serviceWorker' in navigator &&
      'PushManager' in window;
    setPushSupported(supported);

    if (supported) {
      setPushPermission(Notification.permission);
      navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => {
          setIsSubscribed(Boolean(sub));
        })
        .catch(() => {});
    }

    return () => clearInterval(intervalId);
  }, [fetchNotifications]);

  // Close popover on outside click
  useEffect(() => {
    if (!open) return;
    const onOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);

  const handleToggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      markAllSeen(notifications);
    }
  };

  const handleEnablePush = async () => {
    if (!pushSupported || pushBusy) return;
    setPushBusy(true);
    try {
      const perm = await Notification.requestPermission();
      setPushPermission(perm);
      if (perm !== 'granted') {
        showToast('Permission Blocked', 'Enable notifications in browser settings to get release alerts.', 'warning');
        return;
      }

      const keyRes = await fetch('/api/push/public-key', { cache: 'no-store' });
      const keyData = await keyRes.json();
      if (!keyData.success || !keyData.publicKey) {
        showToast('Push Unavailable', 'Server VAPID keys are not configured yet.', 'warning');
        return;
      }

      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
        });
      }

      const subRes = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON ? sub.toJSON() : sub }),
      });
      const subData = await subRes.json();
      if (subData.success) {
        setIsSubscribed(true);
        showToast('Push Alerts Active!', 'You will get alerts for new songs & albums.', 'success');
      } else {
        showToast('Subscribe Failed', subData.error || 'Could not save subscription', 'warning');
      }
    } catch (err) {
      showToast('Push Error', err.message || 'Could not enable push alerts', 'warning');
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    if (!pushSupported || pushBusy) return;
    setPushBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        await fetch('/api/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint }),
        });
      }
      setIsSubscribed(false);
      showToast('Push Alerts Off', 'In-App Bell alerts will still show here.', 'info');
    } catch (err) {
      showToast('Error', err.message || 'Failed to disable push alerts', 'warning');
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestSelfPush = async () => {
    if (!pushSupported || pushBusy) return;
    setPushBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (!sub) {
        showToast('Not Subscribed', 'Enable Push Alerts first.', 'warning');
        return;
      }
      const res = await fetch('/api/notifications/test-self', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON ? sub.toJSON() : sub }),
      });
      const data = await res.json();
      if (data.success) {
        showToast('Test Alert Sent', 'Check your device notification bar!', 'success');
      } else {
        showToast('Test Failed', data.error || 'Could not send test push', 'warning');
      }
    } catch (err) {
      showToast('Test Failed', err.message || 'Error sending test notification', 'warning');
    } finally {
      setPushBusy(false);
    }
  };

  const handleNotificationClick = (item) => {
    markAllSeen([item]);
    setOpen(false);
    const tType = item.target_type || 'none';
    const img = item.image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=500&auto=format&fit=crop&q=60';

    if (tType === 'album' || tType === 'playlist') {
      openModal('collection', {
        type: tType,
        id: item.target_id || '',
        title: item.target_title || item.title,
        artist: item.target_artist || (tType === 'album' ? 'Various Artists' : 'Curated Playlist'),
        image: img,
      });
    } else if (tType === 'song') {
      const trackTitle = item.target_title || item.title.replace(/^New Song:\s*/i, '');
      const trackArtist = item.target_artist || 'Trending Artist';
      playMusic(
        trackTitle,
        trackArtist,
        img,
        [{ id: item.target_id || '', track: trackTitle, artist: trackArtist, image: img }],
        0
      );
    }
  };

  const handleSendBroadcast = async (e) => {
    e.preventDefault();
    if (!adminKey.trim() || !bcTitle.trim() || bcSending) return;
    setBcSending(true);
    try {
      try {
        sessionStorage.setItem('ms_admin_notify_key', adminKey.trim());
      } catch (err) {}

      const res = await fetch('/api/notifications/broadcast', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-key': adminKey.trim(),
        },
        body: JSON.stringify({
          kind: bcKind,
          title: bcTitle.trim(),
          body: bcBody.trim(),
          targetType: bcKind === 'announcement' ? 'none' : bcKind,
          targetId: bcTargetId.trim(),
          targetTitle: bcTargetTitle.trim() || bcTitle.trim(),
          image: bcImage.trim(),
        }),
      });
      const data = await res.json();
      if (data.success && data.notification) {
        setNotifications((prev) => [data.notification, ...prev]);
        markAllSeen([data.notification]);
        setBcTitle('');
        setBcBody('');
        setBcTargetId('');
        setBcTargetTitle('');
        setBcImage('');
        setShowAdminForm(false);
        const sentCount = data.pushResult?.sent || 0;
        showToast('Broadcast Sent!', `In-App Bell updated • ${sentCount} push alert(s) delivered`, 'success');
      } else {
        showToast('Broadcast Failed', data.error || 'Check Admin Key', 'warning');
      }
    } catch (err) {
      showToast('Broadcast Error', err.message || 'Network error', 'warning');
    } finally {
      setBcSending(false);
    }
  };

  const unreadCount = notifications.filter((n) => n?.id && !seenIds.includes(n.id)).length;

  return (
    <div className="notify-picker-wrap" ref={wrapRef}>
      <button
        id="headerNotifyBtn"
        type="button"
        className={`pwa-header-btn header-notify-btn ${unreadCount > 0 ? 'has-unread' : ''}`}
        onClick={handleToggleOpen}
        title="New Releases & Notifications"
        aria-label="Notifications"
      >
        <i className="fas fa-bell"></i>
        {unreadCount > 0 && (
          <span className="notify-unread-badge" id="notifyUnreadBadge">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="notify-popover" id="notifyPopover">
          <div className="notify-popover-header">
            <div className="notify-popover-title">
              <i className="fas fa-bell" style={{ color: 'var(--neon-cyan)' }}></i>
              <span>New Releases &amp; Alerts</span>
            </div>
            <div className="notify-popover-controls">
              <button
                type="button"
                className="notify-icon-btn"
                title="Refresh New Releases"
                onClick={() => fetchNotifications(true, false)}
                disabled={loading}
              >
                <i className={`fas fa-sync-alt ${loading ? 'fa-spin' : ''}`}></i>
              </button>
              <button
                type="button"
                className={`notify-icon-btn ${showAdminForm ? 'active' : ''}`}
                title="Owner Broadcast"
                onClick={() => setShowAdminForm((p) => !p)}
              >
                <i className="fas fa-bullhorn"></i>
              </button>
            </div>
          </div>

          {pushSupported && pushConfigured && (
            <div className="notify-push-bar">
              {isSubscribed ? (
                <>
                  <span className="notify-push-status on">
                    <i className="fas fa-check-circle"></i> Push Alerts ON
                  </span>
                  <div className="notify-push-btns">
                    <button
                      type="button"
                      className="notify-mini-btn"
                      onClick={handleTestSelfPush}
                      disabled={pushBusy}
                    >
                      Test
                    </button>
                    <button
                      type="button"
                      className="notify-mini-btn muted"
                      onClick={handleDisablePush}
                      disabled={pushBusy}
                    >
                      Off
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <span className="notify-push-status">
                    <i className="fas fa-paper-plane"></i>{' '}
                    {pushPermission === 'denied' ? 'Browser notifications blocked' : 'Get new song & album alerts'}
                  </span>
                  {pushPermission !== 'denied' && (
                    <button
                      type="button"
                      id="enablePushAlertsBtn"
                      className="notify-mini-btn primary"
                      onClick={handleEnablePush}
                      disabled={pushBusy}
                    >
                      {pushBusy ? 'Enabling...' : 'Enable'}
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {showAdminForm && (
            <form className="notify-admin-form" onSubmit={handleSendBroadcast}>
              <div className="notify-admin-heading">Owner Broadcast (All Users)</div>
              <input
                type="password"
                placeholder="Admin Notify Key"
                value={adminKey}
                onChange={(e) => setAdminKey(e.target.value)}
                required
              />
              <div className="notify-admin-row">
                <select value={bcKind} onChange={(e) => setBcKind(e.target.value)}>
                  <option value="album">Album</option>
                  <option value="playlist">Playlist</option>
                  <option value="song">Song</option>
                  <option value="announcement">Announcement</option>
                </select>
                <input
                  type="text"
                  placeholder="Optional Saavn ID (e.g. 85451087)"
                  value={bcTargetId}
                  onChange={(e) => setBcTargetId(e.target.value)}
                />
              </div>
              <input
                type="text"
                placeholder="Alert Title (e.g. New Album: KING)"
                value={bcTitle}
                onChange={(e) => setBcTitle(e.target.value)}
                required
              />
              <input
                type="text"
                placeholder="Short Message (e.g. All 9 tracks streaming ad-free)"
                value={bcBody}
                onChange={(e) => setBcBody(e.target.value)}
              />
              <input
                type="text"
                placeholder="Target Name & Cover URL optional"
                value={bcTargetTitle}
                onChange={(e) => setBcTargetTitle(e.target.value)}
              />
              <input
                type="url"
                placeholder="Cover Image URL (optional)"
                value={bcImage}
                onChange={(e) => setBcImage(e.target.value)}
              />
              <button type="submit" className="notify-send-btn" disabled={bcSending}>
                {bcSending ? 'Sending...' : 'Send to All Users'}
              </button>
            </form>
          )}

          <div className="notify-list">
            {loading && notifications.length === 0 ? (
              <div className="notify-empty">
                <i className="fas fa-spinner fa-spin"></i> Loading latest releases...
              </div>
            ) : notifications.length === 0 ? (
              <div className="notify-empty">
                <i className="fas fa-music"></i> No alerts yet. Tap refresh to check new drops!
              </div>
            ) : (
              notifications.map((item) => {
                const meta = getKindMeta(item.kind);
                const isClickable = item.target_type && item.target_type !== 'none';
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`notify-item ${isClickable ? 'clickable' : ''}`}
                    onClick={() => handleNotificationClick(item)}
                  >
                    <img
                      src={item.image || '/icon-192.png'}
                      alt={item.title}
                      className="notify-item-thumb"
                      onError={(e) => {
                        e.target.onerror = null;
                        e.target.src = '/icon-192.png';
                      }}
                    />
                    <div className="notify-item-content">
                      <div className="notify-item-meta">
                        <span className="notify-kind-pill" style={{ color: meta.color }}>
                          <i className={`fas ${meta.icon}`}></i> {meta.label}
                        </span>
                        <span className="notify-item-time">{formatRelativeTime(item.created_at)}</span>
                      </div>
                      <div className="notify-item-title">{item.title}</div>
                      {item.body && <div className="notify-item-body">{item.body}</div>}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
