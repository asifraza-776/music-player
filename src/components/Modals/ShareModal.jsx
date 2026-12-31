import React, { useState, useEffect } from 'react';
import { useUI } from '../../context/UIContext';

export default function ShareModal() {
  const { shareModalData, closeShareModal, showToast } = useUI();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [shareModalData?.url, shareModalData?.title]);

  if (!shareModalData) return null;

  const { title = 'MelodySphere', text = '', url = '', image = '' } = shareModalData;
  const shareUrl = url || window.location.origin;
  const fullMessage = text ? `${text} ${shareUrl}` : shareUrl;

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const inputEl = document.getElementById('shareModalUrlInput');
        if (inputEl) {
          inputEl.select();
          document.execCommand('copy');
        }
      }
      setCopied(true);
      showToast?.('Link copied!', 'Ready to paste anywhere', 'success');
      setTimeout(() => setCopied(false), 2200);
    } catch (e) {
      showToast?.('Copy failed', 'Select and copy the link manually', 'info');
    }
  };

  const handleNativeShare = async () => {
    if (!navigator.share) return;
    try {
      await navigator.share({ title, text: text || title, url: shareUrl });
      closeShareModal();
    } catch (e) {
      if (e?.name !== 'AbortError') {
        showToast?.('System share unavailable', 'Use quick share or Copy Link below', 'info');
      }
    }
  };

  const encUrl = encodeURIComponent(shareUrl);
  const encText = encodeURIComponent(text || title);
  const encFull = encodeURIComponent(fullMessage);

  const shareTargets = [
    {
      id: 'whatsapp',
      label: 'WhatsApp',
      icon: 'fab fa-whatsapp',
      color: '#25D366',
      href: `https://wa.me/?text=${encFull}`,
    },
    {
      id: 'telegram',
      label: 'Telegram',
      icon: 'fab fa-telegram-plane',
      color: '#229ED9',
      href: `https://t.me/share/url?url=${encUrl}&text=${encText}`,
    },
    {
      id: 'twitter',
      label: 'X / Twitter',
      icon: 'fab fa-twitter',
      color: '#38bdf8',
      href: `https://twitter.com/intent/tweet?text=${encText}&url=${encUrl}`,
    },
    {
      id: 'facebook',
      label: 'Facebook',
      icon: 'fab fa-facebook-f',
      color: '#3b82f6',
      href: `https://www.facebook.com/sharer/sharer.php?u=${encUrl}`,
    },
  ];

  return (
    <div
      id="shareModal"
      className="modal-overlay share-modal-overlay"
      style={{ display: 'flex' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeShareModal();
      }}
    >
      <div className="modal-card share-modal-card">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <i className="fas fa-share-alt" style={{ color: 'var(--neon-cyan)' }}></i>
            <h3 style={{ fontSize: '17px', fontWeight: 700, color: '#fff' }}>Share</h3>
          </div>
          <i className="fas fa-times close-modal" onClick={closeShareModal} title="Close"></i>
        </div>

        <div className="modal-body share-modal-body">
          <div className="share-modal-preview">
            {image ? (
              <img src={image} alt={title} className="share-modal-thumb" />
            ) : (
              <div className="share-modal-thumb share-modal-thumb-fallback">
                <i className="fas fa-music"></i>
              </div>
            )}
            <div className="share-modal-meta">
              <div className="share-modal-title">{title}</div>
              {text && <div className="share-modal-sub">{text}</div>}
            </div>
          </div>

          <div className="share-targets-grid">
            {shareTargets.map((item) => (
              <a
                key={item.id}
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className="share-target-btn"
                style={{ '--share-accent': item.color }}
              >
                <span className="share-target-icon">
                  <i className={item.icon}></i>
                </span>
                <span>{item.label}</span>
              </a>
            ))}
          </div>

          <div className="share-url-row">
            <input
              id="shareModalUrlInput"
              type="text"
              readOnly
              value={shareUrl}
              className="share-url-input"
              onClick={(e) => e.target.select()}
              aria-label="Share link"
            />
            <button
              type="button"
              id="shareModalCopyBtn"
              className={`share-copy-btn ${copied ? 'copied' : ''}`}
              onClick={handleCopy}
            >
              <i className={`fas ${copied ? 'fa-check' : 'fa-copy'}`}></i> {copied ? 'Copied!' : 'Copy'}
            </button>
          </div>

          {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
            <button type="button" className="share-native-btn" onClick={handleNativeShare}>
              <i className="fas fa-external-link-alt"></i> Open Device Share Sheet
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
