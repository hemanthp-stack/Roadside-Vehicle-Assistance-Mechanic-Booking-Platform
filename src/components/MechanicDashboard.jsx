import React, { useEffect, useState, useCallback } from 'react';
import {
  CheckCircle2,
  Clock,
  DollarSign,
  Navigation,
  Settings,
  ShieldCheck,
  Sliders,
  Star,
  Truck,
  Wrench,
} from 'lucide-react';
import { apiFetch, formatCurrency, STATUS_COLORS, STATUS_LABELS } from '../api';
import LiveRadarMap from './LiveRadarMap';

export default function MechanicDashboard({ liveEvent, sseConnected }) {
  const [tab, setTab] = useState('dispatch');
  const [profile, setProfile] = useState(null);
  const [offerings, setOfferings] = useState([]);
  const [earnings, setEarnings] = useState({ completed_jobs: 0, total_earnings: 0, active_jobs: 0 });
  const [requests, setRequests] = useState([]);
  const [banner, setBanner] = useState(null);
  const [profileForm, setProfileForm] = useState({});
  const profileIdRef = React.useRef(null);
  profileIdRef.current = profile?.id ?? null;

  const loadData = useCallback(async () => {
    const [pRes, rRes] = await Promise.all([apiFetch('/mechanic/profile'), apiFetch('/requests')]);
    setProfile(pRes.profile);
    setOfferings(pRes.services);
    setEarnings(pRes.earnings);
    setRequests(rRes.requests);
    setProfileForm({
      business_name: pRes.profile.business_name,
      partner_type: pRes.profile.partner_type,
      bio: pRes.profile.bio,
      service_radius_km: pRes.profile.service_radius_km,
      is_available: Boolean(pRes.profile.is_available),
      vehicle_unit: pRes.profile.vehicle_unit,
      license_number: pRes.profile.license_number,
      address: pRes.profile.address || '',
      lat: pRes.profile.lat || 12.9716,
      lng: pRes.profile.lng || 77.5946,
    });
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Patch live request updates directly in memory from SSE
  useEffect(() => {
    if (!liveEvent) return;
    if (liveEvent.type === 'partner_verified') {
      loadData();
      return;
    }
    const reqPayload = liveEvent.payload?.request;
    if (!reqPayload) return;

    if (
      liveEvent.type === 'request_created' ||
      liveEvent.type === 'request_updated' ||
      liveEvent.type === 'location_updated'
    ) {
      if (reqPayload.status === 'completed') {
        loadData();
        return;
      }
      setRequests((prev) => {
        const idx = prev.findIndex((r) => r.id === reqPayload.id);
        if (idx === -1) {
          if (reqPayload.status === 'requested' && (!reqPayload.mechanic_id || reqPayload.mechanic_id === profileIdRef.current)) {
            return [reqPayload, ...prev];
          }
          return prev;
        }
        const next = [...prev];
        next[idx] = reqPayload;
        return next;
      });
    }
  }, [liveEvent, loadData]);

  const toggleAvailability = async () => {
    if (!profile) return;
    await apiFetch('/mechanic/profile', {
      method: 'PUT',
      body: { ...profileForm, is_available: !profile.is_available },
    });
    await loadData();
  };

  const handleAccept = async (id) => {
    try {
      const res = await apiFetch(`/requests/${id}/accept`, {
        method: 'POST',
        body: { autoStartRoute: true },
      });
      setBanner({ type: 'success', text: 'Job accepted! Partner unit is now en route on the live map.' });
      await loadData();

      if (res.mode === 'client-driven') {
        const driveLoop = async () => {
          try {
            const stepRes = await apiFetch(`/requests/${id}/simulate-step`, { method: 'POST' });
            const updatedReq = stepRes.request;
            setRequests((prev) => prev.map((r) => (r.id === updatedReq.id ? updatedReq : r)));
            if (['accepted', 'en_route'].includes(updatedReq.status)) {
              setTimeout(driveLoop, 1300);
            }
          } catch {
            // Stop loop once arrived
          }
        };
        setTimeout(driveLoop, 1100);
      }
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleDecline = async (id) => {
    try {
      await apiFetch(`/requests/${id}/decline`, { method: 'POST' });
      await loadData();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleStatusUpdate = async (id, status) => {
    try {
      await apiFetch(`/requests/${id}/status`, { method: 'PATCH', body: { status } });
      await loadData();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleSimulateDrive = async (id) => {
    await apiFetch(`/requests/${id}/simulate-step`, { method: 'POST' });
    await loadData();
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/mechanic/profile', { method: 'PUT', body: profileForm });
      setBanner({ type: 'success', text: 'Partner profile & base location updated.' });
      await loadData();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleSaveOfferings = async () => {
    try {
      await apiFetch('/mechanic/services', {
        method: 'PUT',
        body: {
          offerings: offerings.map((o) => ({
            service_id: o.service_id,
            custom_base_price: Number(o.custom_base_price),
            custom_per_km_rate: Number(o.custom_per_km_rate),
            is_offered: Boolean(o.is_offered),
          })),
        },
      });
      setBanner({ type: 'success', text: 'Service offerings and transparent pricing saved.' });
      await loadData();
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  if (!profile) {
    return <div className="p-8 text-center text-sm text-slate-500">Loading partner console...</div>;
  }

  const incomingRequests = requests.filter((r) => r.status === 'requested');
  const activeJobs = requests.filter((r) => ['accepted', 'en_route', 'arrived', 'in_progress'].includes(r.status));
  const completedJobs = requests.filter((r) => ['completed', 'cancelled'].includes(r.status));
  const primaryActive = activeJobs[0];
  const hasActiveJob = Boolean(primaryActive);

  useEffect(() => {
    if (!hasActiveJob || sseConnected) return undefined;
    const timer = setInterval(() => {
      apiFetch('/requests')
        .then((res) => setRequests(res.requests))
        .catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [hasActiveJob, sseConnected]);

  return (
    <div className="space-y-6">
      {/* Top Partner Status & Metrics */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900">{profile.business_name}</h2>
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                profile.verification_status === 'verified'
                  ? 'bg-emerald-100 text-emerald-800'
                  : profile.verification_status === 'pending'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-red-100 text-red-800'
              }`}
            >
              {profile.verification_status === 'verified'
                ? 'Verified Partner'
                : profile.verification_status === 'pending'
                  ? 'Pending Admin Verification'
                  : 'Verification Rejected'}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            {profile.vehicle_unit} · Radius: {profile.service_radius_km} km · License: {profile.license_number || 'N/A'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-4 text-xs">
            <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 block">Earnings</span>
              <span className="font-bold text-slate-900 text-sm tabular-nums">
                {formatCurrency(earnings.total_earnings)}
              </span>
            </div>
            <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 block">Completed</span>
              <span className="font-bold text-slate-900 text-sm tabular-nums">{earnings.completed_jobs} jobs</span>
            </div>
            <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-slate-500 block">Rating</span>
              <span className="font-bold text-amber-600 text-sm inline-flex items-center gap-1">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" /> {profile.rating_avg}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleAvailability}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition ${
              profile.is_available
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                : 'bg-slate-200 hover:bg-slate-300 text-slate-700'
            }`}
          >
            {profile.is_available ? '● Online & Accepting' : '○ Offline'}
          </button>
        </div>
      </div>

      {profile.verification_status !== 'verified' && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium">
          Your partner account is currently <strong>{profile.verification_status}</strong>. An administrator must verify your credentials before you can accept live breakdown requests.
        </div>
      )}

      {banner && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between ${
            banner.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-700'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 bg-white p-2 rounded-2xl border border-slate-200">
        {[
          { id: 'dispatch', label: `Dispatch Queue (${incomingRequests.length + activeJobs.length})`, icon: Navigation },
          { id: 'services', label: 'Services & Pricing', icon: Sliders },
          { id: 'profile', label: 'Unit Profile & Zone', icon: Settings },
          { id: 'history', label: `Job History (${completedJobs.length})`, icon: DollarSign },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition ${
                tab === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: DISPATCH QUEUE */}
      {tab === 'dispatch' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Active Navigation Job */}
          <div className="lg:col-span-7 space-y-4">
            {primaryActive ? (
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-base font-bold text-slate-900">Active Job: {primaryActive.request_code}</span>
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${STATUS_COLORS[primaryActive.status]}`}>
                        {STATUS_LABELS[primaryActive.status]}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      {primaryActive.owner_name} ({primaryActive.owner_phone}) · {primaryActive.vehicle_make} {primaryActive.vehicle_model}
                    </p>
                  </div>
                  <span className="text-base font-bold text-orange-600 tabular-nums">
                    {formatCurrency(primaryActive.quoted_price)}
                  </span>
                </div>

                <LiveRadarMap
                  pickupLat={primaryActive.pickup_lat}
                  pickupLng={primaryActive.pickup_lng}
                  pickupLabel={primaryActive.owner_name}
                  activeMechanicLat={primaryActive.mechanic_lat}
                  activeMechanicLng={primaryActive.mechanic_lng}
                  activeMechanicLabel="Your Unit"
                  requestStatus={primaryActive.status}
                  heightClass="h-72"
                />

                {/* Status Milestone Stepper */}
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {['requested', 'accepted', 'en_route', 'arrived', 'in_progress', 'completed'].map((step, idx, arr) => {
                    const currentIdx = arr.indexOf(primaryActive.status);
                    const isCurrent = idx === currentIdx;
                    const reached = idx < currentIdx;
                    return (
                      <div
                        key={step}
                        className={`p-2 rounded-xl border text-center text-[11px] font-semibold ${
                          isCurrent
                            ? 'bg-orange-50 border-orange-400 text-orange-800 ring-2 ring-orange-400/50'
                            : reached
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                              : 'bg-slate-50 border-slate-200 text-slate-400'
                        }`}
                      >
                        {STATUS_LABELS[step]}
                      </div>
                    );
                  })}
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <p>
                    <span className="font-semibold">Service:</span> {primaryActive.service_name}
                  </p>
                  <p>
                    <span className="font-semibold">Location:</span> {primaryActive.pickup_address}
                  </p>
                  {primaryActive.issue_notes && (
                    <p>
                      <span className="font-semibold">Issue Notes:</span> {primaryActive.issue_notes}
                    </p>
                  )}
                  <p className="tabular-nums text-sky-700 font-semibold">
                    Distance: {primaryActive.distance_km} km · ETA: {primaryActive.eta_minutes} mins
                  </p>
                </div>

                {/* Partner Workflow Actions */}
                <div className="flex flex-wrap gap-2">
                  {['accepted', 'en_route'].includes(primaryActive.status) && (
                    <button
                      type="button"
                      onClick={() => handleSimulateDrive(primaryActive.id)}
                      className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
                    >
                      Simulate GPS Progress
                    </button>
                  )}
                  {primaryActive.status === 'accepted' && (
                    <button
                      type="button"
                      onClick={() => handleStatusUpdate(primaryActive.id, 'en_route')}
                      className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                    >
                      Mark En Route
                    </button>
                  )}
                  {['accepted', 'en_route'].includes(primaryActive.status) && (
                    <button
                      type="button"
                      onClick={() => handleStatusUpdate(primaryActive.id, 'arrived')}
                      className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold"
                    >
                      Mark Arrived
                    </button>
                  )}
                  {primaryActive.status === 'arrived' && (
                    <button
                      type="button"
                      onClick={() => handleStatusUpdate(primaryActive.id, 'in_progress')}
                      className="px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold"
                    >
                      Start Repair / Tow
                    </button>
                  )}
                  {['arrived', 'in_progress'].includes(primaryActive.status) && (
                    <button
                      type="button"
                      onClick={() => handleStatusUpdate(primaryActive.id, 'completed')}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                    >
                      Complete Job & Settle Offline
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center space-y-2">
                <Truck className="w-10 h-10 text-slate-300 mx-auto" />
                <h3 className="text-sm font-bold text-slate-900">No Active Dispatches</h3>
                <p className="text-xs text-slate-500">
                  Accept an incoming request from the right panel to start live navigation and status updates.
                </p>
              </div>
            )}
          </div>

          {/* Incoming Requests Feed */}
          <div className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <h3 className="text-sm font-bold text-slate-900">
              Incoming Service Requests ({incomingRequests.length})
            </h3>
            {incomingRequests.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">No pending roadside requests right now.</p>
            ) : (
              <div className="space-y-3">
                {incomingRequests.map((r) => (
                  <div key={r.id} className="p-4 rounded-xl border border-amber-200 bg-amber-50/40 space-y-2.5">
                    <div className="flex items-start justify-between">
                      <div>
                        <span className="text-xs font-bold text-slate-900">{r.request_code} · {r.service_name}</span>
                        <p className="text-xs text-slate-600 mt-0.5">
                          {r.vehicle_year} {r.vehicle_make} {r.vehicle_model} ({r.vehicle_plate})
                        </p>
                      </div>
                      <span className="text-sm font-bold text-orange-600 tabular-nums">
                        {formatCurrency(r.quoted_price)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">{r.pickup_address}</p>
                    {r.issue_notes && <p className="text-xs italic text-slate-500">“{r.issue_notes}”</p>}
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" /> {r.distance_km} km · ~{r.eta_minutes}m
                      </span>
                      <div className="flex gap-2">
                        {r.mechanic_id === profile.id && (
                          <button
                            type="button"
                            onClick={() => handleDecline(r.id)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-white"
                          >
                            Decline
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleAccept(r.id)}
                          className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                        >
                          Accept Job
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: SERVICES & PRICING */}
      {tab === 'services' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">Service Offerings & Transparent Pricing</h3>
              <p className="text-xs text-slate-500">Customize your base rates and per-km dispatch charges shown to vehicle owners</p>
            </div>
            <button
              type="button"
              onClick={handleSaveOfferings}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
            >
              Save Pricing Matrix
            </button>
          </div>

          <div className="space-y-3">
            {offerings.map((o, idx) => (
              <div key={o.service_id} className="p-4 rounded-xl border border-slate-200 grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                <div className="md:col-span-5 flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={Boolean(o.is_offered)}
                    onChange={(e) => {
                      const next = [...offerings];
                      next[idx] = { ...o, is_offered: e.target.checked ? 1 : 0 };
                      setOfferings(next);
                    }}
                    className="w-4 h-4 accent-orange-600"
                  />
                  <div>
                    <p className="text-sm font-bold text-slate-900">{o.name}</p>
                    <p className="text-xs text-slate-500">{o.description}</p>
                  </div>
                </div>
                <div className="md:col-span-3">
                  <label className="block text-[11px] text-slate-500 mb-1">Base Price (₹)</label>
                  <input
                    type="number"
                    value={o.custom_base_price}
                    onChange={(e) => {
                      const next = [...offerings];
                      next[idx] = { ...o, custom_base_price: e.target.value };
                      setOfferings(next);
                    }}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm tabular-nums"
                  />
                </div>
                <div className="md:col-span-4">
                  <label className="block text-[11px] text-slate-500 mb-1">Per-km Dispatch Rate (₹)</label>
                  <input
                    type="number"
                    value={o.custom_per_km_rate}
                    onChange={(e) => {
                      const next = [...offerings];
                      next[idx] = { ...o, custom_per_km_rate: e.target.value };
                      setOfferings(next);
                    }}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm tabular-nums"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: PROFILE & BASE ZONE */}
      {tab === 'profile' && (
        <form onSubmit={handleSaveProfile} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <h3 className="text-base font-bold text-slate-900">Service Unit Profile & Coverage Radius</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Business / Unit Name</label>
              <input
                type="text"
                value={profileForm.business_name || ''}
                onChange={(e) => setProfileForm({ ...profileForm, business_name: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Partner Capability</label>
              <select
                value={profileForm.partner_type || 'both'}
                onChange={(e) => setProfileForm({ ...profileForm, partner_type: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="mechanic">Mobile Mechanic</option>
                <option value="towing">Towing Fleet</option>
                <option value="both">Both Mechanic & Towing</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Vehicle / Unit Identifier</label>
              <input
                type="text"
                value={profileForm.vehicle_unit || ''}
                onChange={(e) => setProfileForm({ ...profileForm, vehicle_unit: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Service Radius (km)</label>
              <input
                type="number"
                value={profileForm.service_radius_km || 25}
                onChange={(e) => setProfileForm({ ...profileForm, service_radius_km: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Base Hub Address</label>
              <input
                type="text"
                value={profileForm.address || ''}
                onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Bio & Equipment</label>
              <textarea
                rows={2}
                value={profileForm.bio || ''}
                onChange={(e) => setProfileForm({ ...profileForm, bio: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>
          <button type="submit" className="px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold">
            Save Partner Profile
          </button>
        </form>
      )}

      {/* TAB 4: JOB HISTORY */}
      {tab === 'history' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-3">
          <h3 className="text-base font-bold text-slate-900">Completed Jobs & Earnings Ledger</h3>
          {completedJobs.length === 0 ? (
            <p className="text-xs text-slate-500">No completed jobs yet.</p>
          ) : (
            completedJobs.map((r) => (
              <div key={r.id} className="p-4 rounded-xl border border-slate-200 flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold text-slate-900">{r.request_code} · {r.service_name}</span>
                  <p className="text-slate-500">{r.owner_name} · {r.pickup_address}</p>
                </div>
                <div className="text-right">
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${STATUS_COLORS[r.status]}`}>
                    {STATUS_LABELS[r.status]}
                  </span>
                  <p className="font-bold text-slate-900 mt-1 tabular-nums">{formatCurrency(r.final_price)}</p>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
