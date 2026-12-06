import React, { Component, useEffect, useState } from 'react';
import { LogOut, Radio, ShieldAlert } from 'lucide-react';
import { apiFetch, getToken, setToken } from './api';
import AuthView from './components/AuthView';
import OwnerDashboard from './components/OwnerDashboard';
import MechanicDashboard from './components/MechanicDashboard';
import AdminDashboard from './components/AdminDashboard';

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-slate-900 border border-red-500/40 rounded-2xl p-6 space-y-3">
            <h2 className="text-base font-bold text-red-400">Something went wrong rendering the UI</h2>
            <p className="text-xs text-slate-300 font-mono break-words">{this.state.error.message}</p>
            <button
              type="button"
              onClick={() => {
                localStorage.removeItem('roadpulse_token');
                window.location.reload();
              }}
              className="px-4 py-2 rounded-xl bg-orange-600 text-white text-xs font-semibold"
            >
              Reset Session & Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function AppContent() {
  const [user, setUser] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [liveEvent, setLiveEvent] = useState(null);
  const [sseConnected, setSseConnected] = useState(false);
  const [isServerless, setIsServerless] = useState(false);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setCheckingAuth(false);
      return;
    }
    apiFetch('/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => setToken(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    let es = null;
    let cancelled = false;

    apiFetch('/health', { token: null })
      .then((health) => {
        if (cancelled) return;
        if (health?.serverless) {
          setIsServerless(true);
          setSseConnected(true);
          return;
        }
        es = new EventSource('/api/stream');
        es.addEventListener('connected', () => setSseConnected(true));
        let seq = 0;
        const handleEvent = (type) => (ev) => {
          try {
            const payload = JSON.parse(ev.data);
            seq += 1;
            setLiveEvent({ seq, type, payload });
          } catch {
            // Ignore malformed event
          }
        };
        es.addEventListener('request_created', handleEvent('request_created'));
        es.addEventListener('request_updated', handleEvent('request_updated'));
        es.addEventListener('location_updated', handleEvent('location_updated'));
        es.addEventListener('partner_verified', handleEvent('partner_verified'));
        es.addEventListener('dispute_updated', handleEvent('dispute_updated'));
        es.onerror = () => setSseConnected(false);
      })
      .catch(() => setSseConnected(false));

    return () => {
      cancelled = true;
      if (es) es.close();
      setSseConnected(false);
    };
  }, [user]);

  const handleAuthSuccess = (token, authenticatedUser) => {
    setToken(token);
    setUser(authenticatedUser);
  };

  const handleLogout = () => {
    setToken(null);
    setUser(null);
  };

  const handleQuickRoleSwitch = async (email) => {
    try {
      const data = await apiFetch('/auth/login', {
        method: 'POST',
        token: null,
        body: { email, password: 'Demo@123' },
      });
      setToken(data.token);
      setUser(data.user);
    } catch {
      // Ignore if unavailable
    }
  };

  const isDemoAccount = Boolean(user?.email?.endsWith('@roadpulse.demo'));

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center text-sm">
        Initializing RoadPulse Assist...
      </div>
    );
  }

  if (!user) {
    return <AuthView onAuthSuccess={handleAuthSuccess} />;
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Global Header */}
      <header className="bg-slate-950 text-white border-b border-slate-800 sticky top-0 z-40 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-orange-600 flex items-center justify-center shadow">
              <ShieldAlert className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-extrabold tracking-tight leading-none">RoadPulse Assist</h1>
              <p className="text-[11px] text-slate-400 mt-0.5 capitalize">
                {user.role === 'owner'
                  ? 'Vehicle Owner Emergency Portal'
                  : user.role === 'mechanic'
                    ? 'Mechanic & Towing Partner Console'
                    : 'Platform Operations & Admin Console'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {isDemoAccount && (
              <div className="hidden md:flex items-center gap-1 bg-slate-900 border border-slate-700 rounded-xl p-1 text-[11px] font-semibold">
                {[
                  { label: 'Owner', email: 'owner@roadpulse.demo', role: 'owner' },
                  { label: 'Mechanic', email: 'mechanic@roadpulse.demo', role: 'mechanic' },
                  { label: 'Admin', email: 'admin@roadpulse.demo', role: 'admin' },
                ].map((d) => (
                  <button
                    key={d.role}
                    type="button"
                    onClick={() => handleQuickRoleSwitch(d.email)}
                    className={`px-2.5 py-1 rounded-lg transition ${
                      user.role === d.role
                        ? 'bg-orange-600 text-white shadow'
                        : 'text-slate-300 hover:text-white hover:bg-slate-800'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            )}
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                sseConnected ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'
              }`}
            >
              <Radio className="w-3 h-3" />
              {isServerless ? 'Cloud Live Sync' : sseConnected ? 'Live Telemetry' : 'Syncing...'}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </header>

      {/* Active Role Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {user.role === 'owner' && (
          <OwnerDashboard user={user} liveEvent={liveEvent} sseConnected={sseConnected} />
        )}
        {user.role === 'mechanic' && (
          <MechanicDashboard user={user} liveEvent={liveEvent} sseConnected={sseConnected} />
        )}
        {user.role === 'admin' && (
          <AdminDashboard user={user} liveEvent={liveEvent} />
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
