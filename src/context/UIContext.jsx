import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';

const UIContext = createContext();

export const APP_THEMES = [
  { id: 'cyber', label: 'Neon Cyber', swatch: '#00f2fe', secondary: '#ff0844' },
  { id: 'emerald', label: 'Spotify Emerald', swatch: '#1db954', secondary: '#1ed760' },
  { id: 'amoled', label: 'AMOLED Black', swatch: '#38bdf8', secondary: '#000000' },
  { id: 'gold', label: 'Sunset Gold', swatch: '#f59e0b', secondary: '#ec4899' },
];

export function UIProvider({ children }) {
  const [currentView, setCurrentView] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('q')) return 'search';
    const hash = window.location.hash.replace('#', '');
    if (['explore', 'search', 'charts', 'library'].includes(hash)) {
      return hash;
    }
    return 'explore';
  });
  const [activeModal, setActiveModal] = useState(null); // 'collection' | 'lyrics' | 'sleep' | 'createPl' | 'addToPl'
  const [modalData, setModalData] = useState(null);
  const [shareModalData, setShareModalData] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [deferredPwaPrompt, setDeferredPwaPrompt] = useState(null);
  const [canInstallPWA, setCanInstallPWA] = useState(false);
  const [isInstalledDetected, setIsInstalledDetected] = useState(false);
  const [isInstallDismissed, setIsInstallDismissed] = useState(() => {
    try {
      return localStorage.getItem('melodysphere_install_hidden') === '1';
    } catch (e) {
      return false;
    }
  });
  const [pendingArtistSearch, setPendingArtistSearch] = useState('');
  const [theme, setThemeState] = useState(() => {
    try {
      const saved = localStorage.getItem('melodysphere_theme');
      return APP_THEMES.some((t) => t.id === saved) ? saved : 'cyber';
    } catch (e) {
      return 'cyber';
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('melodysphere_theme', theme);
    } catch (e) {}
  }, [theme]);

  const setTheme = useCallback((nextTheme) => {
    if (APP_THEMES.some((t) => t.id === nextTheme)) {
      setThemeState(nextTheme);
    }
  }, []);

  const activeModalRef = useRef(activeModal);
  const currentViewRef = useRef(currentView);

  useEffect(() => {
    activeModalRef.current = activeModal;
  }, [activeModal]);

  // Lock background page scroll whenever any modal (Album, Playlist, Lyrics, Now Playing, Share, etc.) is open
  const hasActiveModal = Boolean(activeModal || shareModalData);
  useEffect(() => {
    if (!hasActiveModal) return;

    const htmlEl = document.documentElement;
    const bodyEl = document.body;
    const savedScrollY = window.scrollY || window.pageYOffset || 0;
    const scrollbarWidth = Math.max(0, window.innerWidth - htmlEl.clientWidth);

    const prevHtmlOverflow = htmlEl.style.overflow;
    const prevHtmlOverscroll = htmlEl.style.overscrollBehavior;
    const prevBodyOverflow = bodyEl.style.overflow;
    const prevBodyOverscroll = bodyEl.style.overscrollBehavior;
    const prevBodyPosition = bodyEl.style.position;
    const prevBodyTop = bodyEl.style.top;
    const prevBodyLeft = bodyEl.style.left;
    const prevBodyRight = bodyEl.style.right;
    const prevBodyWidth = bodyEl.style.width;
    const prevBodyPaddingRight = bodyEl.style.paddingRight;

    htmlEl.classList.add('modal-open');
    bodyEl.classList.add('modal-open');
    htmlEl.style.overflow = 'hidden';
    htmlEl.style.overscrollBehavior = 'none';
    bodyEl.style.overflow = 'hidden';
    bodyEl.style.overscrollBehavior = 'none';
    bodyEl.style.position = 'fixed';
    bodyEl.style.top = `-${savedScrollY}px`;
    bodyEl.style.left = '0';
    bodyEl.style.right = '0';
    bodyEl.style.width = '100%';
    if (scrollbarWidth > 0) {
      bodyEl.style.paddingRight = `${scrollbarWidth}px`;
    }

    return () => {
      htmlEl.classList.remove('modal-open');
      bodyEl.classList.remove('modal-open');
      htmlEl.style.overflow = prevHtmlOverflow;
      htmlEl.style.overscrollBehavior = prevHtmlOverscroll;
      bodyEl.style.overflow = prevBodyOverflow;
      bodyEl.style.overscrollBehavior = prevBodyOverscroll;
      bodyEl.style.position = prevBodyPosition;
      bodyEl.style.top = prevBodyTop;
      bodyEl.style.left = prevBodyLeft;
      bodyEl.style.right = prevBodyRight;
      bodyEl.style.width = prevBodyWidth;
      bodyEl.style.paddingRight = prevBodyPaddingRight;

      try {
        window.scrollTo({ top: savedScrollY, behavior: 'instant' });
      } catch (e) {
        window.scrollTo(0, savedScrollY);
      }
    };
  }, [hasActiveModal]);

  useEffect(() => {
    currentViewRef.current = currentView;
  }, [currentView]);

  // PWA Install Prompt + Installed App Detection
  useEffect(() => {
    const handleBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPwaPrompt(e);
      setCanInstallPWA(true);
    };

    const handleAppInstalled = () => {
      setIsInstalledDetected(true);
      setCanInstallPWA(false);
      setDeferredPwaPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);

    if (typeof navigator !== 'undefined' && typeof navigator.getInstalledRelatedApps === 'function') {
      navigator
        .getInstalledRelatedApps()
        .then((apps) => {
          if (Array.isArray(apps) && apps.length > 0) {
            setIsInstalledDetected(true);
          }
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const installPWA = useCallback(async () => {
    if (!deferredPwaPrompt) return;
    deferredPwaPrompt.prompt();
    const { outcome } = await deferredPwaPrompt.userChoice;
    if (outcome === 'accepted') {
      setCanInstallPWA(false);
      setDeferredPwaPrompt(null);
      setIsInstalledDetected(true);
    }
  }, [deferredPwaPrompt]);

  // Toast Notification Dispatcher
  const showToast = useCallback((title, subtitle = '', type = 'info') => {
    const id = 'toast_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4);
    const newToast = { id, title, subtitle, type, leaving: false };

    setToasts((prev) => [...prev.slice(-3), newToast]); // max 4 toasts

    setTimeout(() => {
      // Mark as leaving for smooth exit animation
      setToasts((prev) =>
        prev.map((t) => (t.id === id ? { ...t, leaving: true } : t))
      );
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 300);
    }, 2800);
  }, []);

  const lastBackPressTimeRef = useRef(0);
  const showToastRef = useRef(showToast);
  const isExitingRef = useRef(false);
  const guardGestureArmedRef = useRef(false);
  const ignoreNextPopStateRef = useRef(false);

  useEffect(() => {
    showToastRef.current = showToast;
  }, [showToast]);

  // Arm history guard with user gesture to bypass mobile browser History Manipulation Intervention
  useEffect(() => {
    const armGuardOnGesture = () => {
      const hasActivation = navigator.userActivation
        ? navigator.userActivation.hasBeenActive
        : true;
      if (!hasActivation) return;
      if (guardGestureArmedRef.current) return;

      if (currentViewRef.current === 'explore' && !activeModalRef.current) {
        guardGestureArmedRef.current = true;
        // Update current history entry during user activation to lift Chromium HMI
        window.history.replaceState(
          { view: 'explore', modal: null, isGuard: true, gestured: true },
          '',
          window.location.hash || '#explore'
        );
      }
    };

    const activationEvents = ['click', 'pointerup', 'touchend', 'mouseup', 'keydown'];
    activationEvents.forEach((evt) => {
      window.addEventListener(evt, armGuardOnGesture, { capture: true, passive: true });
    });

    return () => {
      activationEvents.forEach((evt) => {
        window.removeEventListener(evt, armGuardOnGesture, { capture: true });
      });
    };
  }, []);

  // Smart Browser History (popstate) Listener with Pure Double-Back Exit Protection
  useEffect(() => {
    const initialView = ['explore', 'search', 'charts', 'library'].includes(
      window.location.hash.replace('#', '')
    )
      ? window.location.hash.replace('#', '')
      : 'explore';

    const basePath = window.location.pathname + window.location.search;

    // Check if index.html already initialized guard state
    const currentState = window.history.state;
    if (!currentState || !currentState.isGuard) {
      window.history.replaceState({ view: 'explore', isRoot: true, isBase: true }, '', basePath);
      window.history.pushState({ view: initialView, modal: null, isGuard: true }, '', `#${initialView}`);
    }

    const handlePopState = (e) => {
      if (ignoreNextPopStateRef.current) {
        ignoreNextPopStateRef.current = false;
        return;
      }
      if (isExitingRef.current) {
        return;
      }

      const state = e.state;

      // 1. If any modal (Playlist, Album, Lyrics, Sleep Timer) is open:
      // Pressing back MUST close the modal and keep user on the current page!
      if (activeModalRef.current) {
        activeModalRef.current = null;
        setActiveModal(null);
        setModalData(null);
        if (state?.view && state.view !== currentViewRef.current) {
          currentViewRef.current = state.view;
          setCurrentView(state.view);
        }
        return;
      }

      // 2. If state had a modal (user pressed forward):
      if (state?.modal) {
        activeModalRef.current = state.modal;
        setActiveModal(state.modal);
        if (state.view) {
          currentViewRef.current = state.view;
          setCurrentView(state.view);
        }
        return;
      }

      // 3. If currently on Explore (Root) view:
      // User is ALREADY on Explore and pressed Back -> Trigger double-tap exit protection!
      if (currentViewRef.current === 'explore') {
        const now = Date.now();
        if (now - lastBackPressTimeRef.current < 2000) {
          // Double-tap confirmed within 2s -> Allow real browser exit!
          isExitingRef.current = true;
          lastBackPressTimeRef.current = 0;
          if (showToastRef.current) {
            showToastRef.current('Closing MelodySphere... 👋', '', 'info');
          }
          window.history.back();
          try {
            window.close();
          } catch (err) {}
          setTimeout(() => {
            isExitingRef.current = false;
          }, 1500);
          return;
        }

        // First tap while on Explore: notify user and re-arm the guard
        lastBackPressTimeRef.current = now;
        if (showToastRef.current) {
          showToastRef.current('Press back again to exit 👋', 'Tap back once more to close app', 'warning');
        }
        window.history.pushState({ view: 'explore', modal: null, isGuard: true }, '', '#explore');
        guardGestureArmedRef.current = true;
        return;
      }

      // 4. Tab navigation back/forward (e.g. Search / Charts / Library -> Explore):
      // Returns smoothly to Explore WITHOUT showing any exit toast!
      lastBackPressTimeRef.current = 0; // Reset exit timer
      const targetView = state?.view || 'explore';
      currentViewRef.current = targetView;
      setCurrentView(targetView);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const setCurrentViewHandler = useCallback((view, pushHistory = true) => {
    if (!view || (view === currentViewRef.current && !activeModalRef.current)) return;

    lastBackPressTimeRef.current = 0; // Reset exit timer on tab switch

    if (activeModalRef.current) {
      activeModalRef.current = null;
      setActiveModal(null);
      setModalData(null);
    }

    currentViewRef.current = view;
    setCurrentView(view);
    if (pushHistory) {
      if (view === 'explore') {
        window.history.pushState({ view: 'explore', modal: null, isGuard: true }, '', '#explore');
        guardGestureArmedRef.current = true;
      } else {
        window.history.pushState({ view, modal: null }, '', `#${view}`);
      }
    }
  }, []);

  const openModal = useCallback((type, data = null) => {
    activeModalRef.current = type;
    setActiveModal(type);
    setModalData(data);
    const nextState = { view: currentViewRef.current, modal: type };
    const nextHash = `#${currentViewRef.current || 'explore'}`;
    if (window.history.state?.modal) {
      window.history.replaceState(nextState, '', nextHash);
    } else {
      // Push modal entry into browser history so hardware/browser back closes it!
      window.history.pushState(nextState, '', nextHash);
    }
  }, []);

  const closeModal = useCallback(() => {
    if (!activeModalRef.current) return;
    activeModalRef.current = null;
    setActiveModal(null);
    setModalData(null);
    if (window.history.state?.modal) {
      ignoreNextPopStateRef.current = true;
      window.history.back();
    }
  }, []);

  const openShareModal = useCallback((data) => {
    setShareModalData(data || null);
  }, []);

  const closeShareModal = useCallback(() => {
    setShareModalData(null);
  }, []);

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches ||
      window.navigator?.standalone === true ||
      Boolean(window.Capacitor?.isNativePlatform?.()));

  const isAppInstalled = isStandalone || isInstalledDetected || isInstallDismissed;

  const hideInstallPrompt = useCallback(() => {
    setIsInstallDismissed(true);
    try {
      localStorage.setItem('melodysphere_install_hidden', '1');
    } catch (e) {}
    closeModal();
    showToast('Install button hidden', 'You can still install anytime from browser menu', 'info');
  }, [closeModal, showToast]);

  return (
    <UIContext.Provider
      value={{
        currentView,
        setCurrentView: setCurrentViewHandler,
        pendingArtistSearch,
        setPendingArtistSearch,
        activeModal,
        modalData,
        openModal,
        closeModal,
        shareModalData,
        openShareModal,
        closeShareModal,
        toasts,
        showToast,
        canInstallPWA,
        installPWA,
        isAppInstalled,
        hideInstallPrompt,
        theme,
        setTheme,
      }}
    >
      {children}
    </UIContext.Provider>
  );
}

export function useUI() {
  return useContext(UIContext);
}
