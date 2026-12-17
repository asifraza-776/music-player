import React, { useState, useEffect } from 'react';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../context/AuthContext';
import { usePlayer } from '../../context/PlayerContext';
import { userApiFetch } from '../../context/LibraryContext';

const REPORT_CATEGORIES = [
  'Playback Issue',
  'Wrong Song / Audio',
  'Lyrics Issue',
  'Download Issue',
  'UI / Bug',
  'Other',
];

export default function ReportModal() {
  const { activeModal, closeModal, showToast } = useUI();
  const { user, accessToken } = useAuth();
  const { currentTrack } = usePlayer();

  const [category, setCategory] = useState('Playback Issue');
  const [songTitle, setSongTitle] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (activeModal === 'report') {
      const playing = currentTrack?.track
        ? `${currentTrack.track}${currentTrack.artist ? ` - ${currentTrack.artist}` : ''}`
        : '';
      setSongTitle(playing);
      setEmail(user?.email || '');
      setMessage('');
    }
  }, [activeModal, currentTrack?.track, currentTrack?.artist, user?.email]);

  if (activeModal !== 'report') return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanMsg = message.trim();
    if (cleanMsg.length < 5) {
      showToast('Details required', 'Please describe the issue (at least 5 characters)', 'warning');
      return;
    }

    setSubmitting(true);
    try {
      const res = await userApiFetch(
        '/api/report',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category,
            songTitle: songTitle.trim(),
            email: email.trim(),
            name: user?.user_metadata?.full_name || user?.user_metadata?.name || '',
            message: cleanMsg,
            pageUrl: window.location.href,
          }),
        },
        accessToken
      );
      const data = await res.json();
      if (data.success) {
        showToast('Report Sent!', 'Thank you — your report has been saved for review', 'success');
        setMessage('');
        closeModal();
      } else {
        showToast('Submit failed', data.error || 'Could not submit report', 'error');
      }
    } catch (err) {
      showToast('Submit failed', err.message || 'Network error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      id="reportModal"
      className="modal-overlay"
      style={{ display: 'flex' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
    >
      <div className="modal-card" style={{ maxWidth: '520px' }}>
        <div className="modal-header">
          <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <i className="fas fa-flag" style={{ color: 'var(--neon-pink)' }}></i>
            Report a Problem
          </h3>
          <i className="fas fa-times close-modal" onClick={closeModal} title="Close"></i>
        </div>

        <form className="modal-body" onSubmit={handleSubmit} style={{ maxHeight: '76vh', overflowY: 'auto', padding: '20px' }}>
          <div className="modal-input-group">
            <label className="modal-label">
              <i className="fas fa-tags" style={{ color: 'var(--neon-cyan)' }}></i> Issue Type
            </label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {REPORT_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`audio-eq-chip ${category === cat ? 'active' : ''}`}
                  style={{ fontSize: '12px', padding: '6px 12px' }}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="modal-input-group">
            <label className="modal-label" htmlFor="reportSongInput">
              <i className="fas fa-music" style={{ color: 'var(--neon-cyan)' }}></i> Song / Page (Optional)
            </label>
            <input
              id="reportSongInput"
              type="text"
              className="modal-input"
              placeholder="e.g. Song name or screen where issue happened"
              value={songTitle}
              onChange={(e) => setSongTitle(e.target.value)}
            />
          </div>

          <div className="modal-input-group">
            <label className="modal-label" htmlFor="reportEmailInput">
              <i className="fas fa-envelope" style={{ color: 'var(--neon-cyan)' }}></i> Your Email (Optional)
            </label>
            <input
              id="reportEmailInput"
              type="email"
              className="modal-input"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="modal-input-group">
            <label className="modal-label" htmlFor="reportMessageInput">
              <i className="fas fa-comment-alt" style={{ color: 'var(--neon-pink)' }}></i> Describe the Problem *
            </label>
            <textarea
              id="reportMessageInput"
              className="modal-input"
              rows={4}
              placeholder="Tell us what went wrong so we can fix it fast..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              required
              style={{ resize: 'vertical', minHeight: '96px' }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
            <button
              type="button"
              onClick={closeModal}
              className="queue-mini-btn"
              style={{ padding: '10px 18px', fontSize: '13px' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="search-btn"
              style={{ padding: '10px 22px', fontSize: '13px', borderRadius: '12px', width: 'auto' }}
            >
              {submitting ? (
                <>
                  <i className="fas fa-spinner fa-spin"></i> Sending...
                </>
              ) : (
                <>
                  <i className="fas fa-paper-plane"></i> Submit Report
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
