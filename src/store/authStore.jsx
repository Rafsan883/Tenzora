import { useState, useEffect } from "react";
import { AuthContext } from "../context/AuthContext";
import { getMe } from "../services/authService";
import { getWatchlist } from "../services/watchlistService";
import { getProgress } from "../services/progressService";
import { getSettings } from "../services/settingsService";
import { getNotifications } from "../services/notificationService";
import { getCurrentProfileAppearance } from "../utils/profileCustomization";

const mergeSavedAppearance = (userData) => {
  if (!userData) return userData;
  const appearance = getCurrentProfileAppearance(userData);
  return {
    ...userData,
    avatar: appearance.avatar,
    userFrame: appearance.frame,
    userTitle: appearance.title,
  };
};

// Temporary UI-only auth bypass. It is limited to Vite development mode on
// localhost so deployed builds always use the normal authentication flow.
const LOCAL_AUTH_BYPASS = import.meta.env.DEV
  && import.meta.env.VITE_NO_LOCAL_AUTH_BYPASS !== "true"
  && typeof window !== "undefined"
  && ["localhost", "127.0.0.1"].includes(window.location.hostname);

const LOCAL_MOCK_USER = {
  id: "local-ui-user",
  _id: "local-ui-user",
  username: "rafsan883",
  profileId: "rafsan883",
  email: "hossainrafsan046@gmail.com",
  displayName: "Rafsan",
  avatar: "",
  role: "user",
  createdAt: "2025-01-01T00:00:00.000Z",
  mana: 0,
  sideCharacterProgress: 0,
};

export const AuthProvider = ({ children }) => {
  // FIX 3: Instantly restore cached user from localStorage (no flicker on reload)
  const [user, setUser] = useState(() => {
    if (LOCAL_AUTH_BYPASS) {
      try {
        const cached = localStorage.getItem("cached_user");
        return cached ? mergeSavedAppearance(JSON.parse(cached)) : mergeSavedAppearance({ ...LOCAL_MOCK_USER });
      } catch {
        return mergeSavedAppearance({ ...LOCAL_MOCK_USER });
      }
    }

    try {
      const cached = localStorage.getItem("cached_user");
      return cached ? mergeSavedAppearance(JSON.parse(cached)) : null;
    } catch { return null; }
  });
  const [globalWatchlist, setGlobalWatchlist] = useState([]);
  const [globalProgress, setGlobalProgress] = useState(() => {
    try {
      const cached = localStorage.getItem("guest_watch_history");
      return cached ? JSON.parse(cached) : [];
    } catch { return []; }
  });
  const [globalSettings, setGlobalSettings] = useState(() => {
    try {
      const cached = localStorage.getItem("cached_settings");
      return cached ? JSON.parse(cached) : null;
    } catch { return null; }
  });
  const [globalNotifications, setGlobalNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [authToast, setAuthToast] = useState(null);

  // Apply custom theme color if present
  useEffect(() => {
    if (globalSettings?.themeColor) {
      document.documentElement.style.setProperty('--discord-600', globalSettings.themeColor);
      document.documentElement.style.setProperty('--discord-500', globalSettings.themeColor);
      document.documentElement.style.setProperty('--discord-700', globalSettings.themeColor);
      document.documentElement.style.setProperty('--discord-400', globalSettings.themeColor);
      document.documentElement.style.setProperty('--discord-800', globalSettings.themeColor);
      document.documentElement.style.setProperty('--discord-900', globalSettings.themeColor);
      localStorage.setItem("tenzora_theme_color", globalSettings.themeColor);
    } else {
      document.documentElement.style.removeProperty('--discord-600');
      document.documentElement.style.removeProperty('--discord-500');
      document.documentElement.style.removeProperty('--discord-700');
      document.documentElement.style.removeProperty('--discord-400');
      document.documentElement.style.removeProperty('--discord-800');
      document.documentElement.style.removeProperty('--discord-900');
      localStorage.removeItem("tenzora_theme_color");
    }
  }, [globalSettings?.themeColor]);

  const triggerAuthToast = (msg) => {
    setAuthToast(msg);
    setTimeout(() => setAuthToast(null), 4000);
  };

  const fetchNotifications = async () => {
    try {
      const notifRes = await getNotifications();
      if (notifRes?.success) setGlobalNotifications(notifRes.notifications);
    } catch (e) { console.warn("Notifications fetch failed:", e.message); }
  };

  useEffect(() => {
    const initAuth = async () => {
      if (LOCAL_AUTH_BYPASS) {
        // Keep the account pages renderable without contacting the configured
        // remote auth endpoint during local UI development.
        let baseUser = { ...LOCAL_MOCK_USER };
        try {
          const cached = localStorage.getItem("cached_user");
          if (cached) baseUser = { ...baseUser, ...JSON.parse(cached) };
        } catch { /* use default */ }
        setUser(mergeSavedAppearance(baseUser));
        setGlobalWatchlist([]);
        setGlobalProgress([]);
        setGlobalSettings(null);
        setGlobalNotifications([]);
        setLoading(false);
        return;
      }

      const token = localStorage.getItem("token");
      if (!token) {
        setUser(null);
        setLoading(false);
        return;
      }

      // Step 1: Verify token with backend
      try {
        const res = await getMe();
        if (res.success) {
          setUser(mergeSavedAppearance(res.user));
          // Cache user data for instant restore on next visit
          localStorage.setItem("cached_user", JSON.stringify(mergeSavedAppearance(res.user)));
        } else {
          // Backend explicitly said token is bad → clear everything
          localStorage.removeItem("token");
          localStorage.removeItem("cached_user");
          setUser(null);
          setLoading(false);
          return; // Don't fetch secondary data with a bad token
        }
      } catch (error) {
        // FIX 1: Only delete token if backend EXPLICITLY returns 401 (token invalid)
        // Network errors, timeouts, cold starts should NOT log the user out
        const status = error?.response?.status;
        if (status === 401 || status === 403) {
          console.warn("Token invalid (401/403), logging out.");
          localStorage.removeItem("token");
          localStorage.removeItem("cached_user");
          setUser(null);
          setLoading(false);
          return; // Don't fetch secondary data with an invalid token
        } else {
          // Network error / timeout / cold start — keep user logged in with cached data
          console.warn("Auth check failed (network/timeout), keeping cached session.", error.message);
        }
      }

      // FIX 2: Secondary data fetches in separate try-catch blocks
      // Only runs if user is still authenticated (token was valid or network error kept cache)
      try {
        const wlRes = await getWatchlist();
        if (wlRes?.success) setGlobalWatchlist(wlRes.watchlist);
      } catch (e) { console.warn("Watchlist fetch failed on init:", e.message); }

      try {
        const progRes = await getProgress();
        if (progRes?.success) setGlobalProgress(progRes.continueWatching);
      } catch (e) { console.warn("Progress fetch failed on init:", e.message); }

      try {
        const settRes = await getSettings();
        if (settRes?.success) {
          setGlobalSettings(settRes.settings);
          localStorage.setItem("cached_settings", JSON.stringify(settRes.settings));
        }
      } catch (e) { console.warn("Settings fetch failed on init:", e.message); }

      await fetchNotifications();

      setLoading(false);
    };

    initAuth();
  }, []);

  // Listen for user changes to update progress source
  useEffect(() => {
    if (LOCAL_AUTH_BYPASS) return;

    if (user) {
      // User logged in: load from backend
      getProgress().then(progRes => {
        if (progRes?.success) setGlobalProgress(progRes.continueWatching);
      }).catch(e => console.warn("Progress fetch on user change failed:", e));
    } else {
      // User logged out: fallback to localStorage guest history
      try {
        const cached = localStorage.getItem("guest_watch_history");
        queueMicrotask(() => setGlobalProgress(cached ? JSON.parse(cached) : []));
      } catch {
        queueMicrotask(() => setGlobalProgress([]));
      }
    }
  }, [user]);

  // Sync guest progress to localStorage automatically
  useEffect(() => {
    // We only want to save to localStorage if the user is a guest.
    // If the user is logged in, their progress is managed by the backend API.
    if (!user && globalProgress) {
      try {
        localStorage.setItem("guest_watch_history", JSON.stringify(globalProgress));
      } catch (e) { console.warn("Failed to save guest watch history:", e); }
    }
  }, [globalProgress, user]);

  // Set up smart polling for notifications every 60 seconds (only when tab is visible)
  useEffect(() => {
    if (!user || LOCAL_AUTH_BYPASS) return;
    const fetchIfVisible = () => {
      if (document.visibilityState === 'visible') {
        fetchNotifications();
      }
    };
    const interval = setInterval(fetchIfVisible, 60000);
    return () => clearInterval(interval);
  }, [user]);

  const loginAuth = async (userData, token) => {
    if (LOCAL_AUTH_BYPASS) {
      setUser(mergeSavedAppearance(userData || { ...LOCAL_MOCK_USER }));
      setLoading(false);
      return;
    }

    localStorage.setItem("token", token);
    const mergedUser = mergeSavedAppearance(userData);
    localStorage.setItem("cached_user", JSON.stringify(mergedUser));
    setUser(mergedUser);
    triggerAuthToast("Welcome back!");
    
    // Fetch data immediately after manual login (each in its own try-catch)
    try {
      const wlRes = await getWatchlist();
      if (wlRes?.success) setGlobalWatchlist(wlRes.watchlist);
    } catch (e) { console.warn("Watchlist fetch failed on login:", e.message); }

    try {
      const progRes = await getProgress();
      if (progRes?.success) setGlobalProgress(progRes.continueWatching);
    } catch (e) { console.warn("Progress fetch failed on login:", e.message); }

    try {
      const settRes = await getSettings();
      if (settRes?.success) setGlobalSettings(settRes.settings);
    } catch (e) { console.warn("Settings fetch failed on login:", e.message); }

    await fetchNotifications();
  };

  const logoutAuth = () => {
    if (LOCAL_AUTH_BYPASS) {
      // The local preview remains authenticated so account pages stay
      // available while they are being styled.
      setUser(mergeSavedAppearance({ ...LOCAL_MOCK_USER }));
      return;
    }

    localStorage.removeItem("token");
    localStorage.removeItem("cached_user");
    localStorage.removeItem("tenzora_theme_color");
    setUser(null);
    setGlobalWatchlist([]);
    setGlobalProgress([]);
    setGlobalSettings(null);
    setGlobalNotifications([]);
  };

  const updateUser = (userData) => {
    const mergedUser = mergeSavedAppearance(userData);
    localStorage.setItem("cached_user", JSON.stringify(mergedUser));
    setUser(mergedUser);
  };

  const isAuthenticated = LOCAL_AUTH_BYPASS || Boolean(user);

  return (
    <AuthContext.Provider value={{ user, isAuthenticated, loginAuth, logoutAuth, updateUser, loading, globalWatchlist, setGlobalWatchlist, globalProgress, setGlobalProgress, globalSettings, setGlobalSettings, globalNotifications, setGlobalNotifications, fetchNotifications, authToast, triggerAuthToast }}>
      {children}
    </AuthContext.Provider>
  );
};
