import React, { useEffect, useState, useCallback } from 'react';
import {
  AlertTriangle,
  BatteryCharging,
  Car,
  CheckCircle2,
  Clock,
  Disc,
  FileText,
  Fuel,
  MapPin,
  Navigation,
  Plus,
  Star,
  Trash2,
  Truck,
  Wrench,
  XCircle,
} from 'lucide-react';
import { apiFetch, formatCurrency, STATUS_COLORS, STATUS_LABELS } from '../api';
import LiveRadarMap from './LiveRadarMap';
import InvoiceModal from './InvoiceModal';

const SERVICE_ICONS = {
  breakdown_repair: Wrench,
  towing: Truck,
  battery_jump: BatteryCharging,
  flat_tire: Disc,
  fuel_delivery: Fuel,
};

const LOCATION_PRESETS = [
  { label: 'MG Road / Cubbon Park', lat: 12.9716, lng: 77.5946 },
  { label: 'Outer Ring Road - Bellandur', lat: 12.9304, lng: 77.6784 },
  { label: 'Indiranagar 100ft Road', lat: 12.9784, lng: 77.6408 },
  { label: 'Hosur Highway Elevated Flyover', lat: 12.9141, lng: 77.6288 },
];

const TRACK_STEPS = ['requested', 'accepted', 'en_route', 'arrived', 'in_progress', 'completed'];

export default function OwnerDashboard({ user, liveEvent, sseConnected }) {
  const [tab, setTab] = useState('assist');
  const [vehicles, setVehicles] = useState([]);
  const [services, setServices] = useState([]);
  const [requests, setRequests] = useState([]);
  const [nearbyMechanics, setNearbyMechanics] = useState([]);
  const [loadingNearby, setLoadingNearby] = useState(false);

  // Assistance Wizard State
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [pickupLat, setPickupLat] = useState(12.9716);
  const [pickupLng, setPickupLng] = useState(77.5946);
  const [pickupAddress, setPickupAddress] = useState('MG Road / Cubbon Park, Bengaluru');
  const [dropoffAddress, setDropoffAddress] = useState('');
  const [issueNotes, setIssueNotes] = useState('');
  const [selectedMechanic, setSelectedMechanic] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState(null);

  // Vehicle form state
  const [vehForm, setVehForm] = useState({
    make: '',
    model: '',
    year: 2023,
    license_plate: '',
    fuel_type: 'Petrol',
    color: 'Silver',
  });
  const [showVehForm, setShowVehForm] = useState(false);

  // Invoice, Review & Dispute Modals
  const [invoiceRequest, setInvoiceRequest] = useState(null);
  const [reviewTarget, setReviewTarget] = useState(null);
  const [reviewForm, setReviewForm] = useState({ rating: 5, comment: '' });
  const [disputeTarget, setDisputeTarget] = useState(null);
  const [disputeForm, setDisputeForm] = useState({ reason: 'Pricing / Quote Clarification', description: '' });

  const loadBaseData = useCallback(async () => {
    const [vRes, sRes, rRes] = await Promise.all([
      apiFetch('/vehicles'),
      apiFetch('/services'),
      apiFetch('/requests'),
    ]);
    setVehicles(vRes.vehicles);
    setServices(sRes.services);
    setRequests(rRes.requests);

    setSelectedVehicleId((prev) => prev || (vRes.vehicles[0] ? String(vRes.vehicles[0].id) : ''));
    setSelectedServiceId((prev) => prev || (sRes.services[0] ? String(sRes.services[0].id) : ''));
  }, []);

  useEffect(() => {
    loadBaseData();
  }, [loadBaseData]);

  // Apply real-time SSE updates directly in memory (zero network polling overhead)
  useEffect(() => {
    if (!liveEvent) return;
    const reqPayload = liveEvent.payload?.request;
    if (
      (liveEvent.type === 'request_created' ||
        liveEvent.type === 'request_updated' ||
        liveEvent.type === 'location_updated') &&
      reqPayload &&
      reqPayload.user_id === user.id
    ) {
      setRequests((prev) => {
        const idx = prev.findIndex((r) => r.id === reqPayload.id);
        if (idx === -1) return [reqPayload, ...prev];
        const next = [...prev];
        next[idx] = reqPayload;
        return next;
      });
    }
  }, [liveEvent, user.id]);

  const fetchNearbyMechanics = useCallback(async () => {
    if (!selectedServiceId) return;
    setLoadingNearby(true);
    try {
      const res = await apiFetch(
        `/services/nearby-mechanics?lat=${pickupLat}&lng=${pickupLng}&serviceId=${selectedServiceId}`
      );
      setNearbyMechanics(res.mechanics);
      if (res.mechanics.length > 0) {
        setSelectedMechanic((prev) => res.mechanics.find((m) => m.id === prev?.id) || res.mechanics[0]);
      } else {
        setSelectedMechanic(null);
      }
    } finally {
      setLoadingNearby(false);
    }
  }, [pickupLat, pickupLng, selectedServiceId]);

  useEffect(() => {
    fetchNearbyMechanics();
  }, [fetchNearbyMechanics]);

  const activeRequest = requests.find((r) => !['completed', 'cancelled'].includes(r.status));
  const trackedRequest = activeRequest || (requests.length > 0 ? requests[0] : null);
  const selectedService = services.find((s) => String(s.id) === String(selectedServiceId));
  const hasActiveRequest = Boolean(activeRequest);

  // Fallback light poll ONLY if SSE stream is disconnected while a dispatch is active
  useEffect(() => {
    if (!hasActiveRequest || sseConnected) return undefined;
    const timer = setInterval(() => {
      apiFetch('/requests')
        .then((res) => setRequests(res.requests))
        .catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [hasActiveRequest, sseConnected]);

  const handleUseBrowserGps = () => {
    if (!navigator.geolocation) {
      setFeedbackBanner({ type: 'error', text: 'Geolocation not supported; select a preset or click the map.' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPickupLat(Number(pos.coords.latitude.toFixed(4)));
        setPickupLng(Number(pos.coords.longitude.toFixed(4)));
        setPickupAddress(`GPS Pin (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`);
      },
      () => {
        setFeedbackBanner({ type: 'error', text: 'Location permission denied. Click anywhere on the map instead.' });
      }
    );
  };

  const handleCreateRequest = async (e) => {
    e.preventDefault();
    if (!selectedVehicleId || !selectedServiceId) {
      setFeedbackBanner({ type: 'error', text: 'Please add/select a vehicle and service type.' });
      return;
    }
    setSubmitting(true);
    setFeedbackBanner(null);
    try {
      const res = await apiFetch('/requests', {
        method: 'POST',
        body: {
          vehicle_id: Number(selectedVehicleId),
          service_id: Number(selectedServiceId),
          mechanic_id: selectedMechanic ? selectedMechanic.id : null,
          pickup_lat: pickupLat,
          pickup_lng: pickupLng,
          pickup_address: pickupAddress,
          dropoff_address: dropoffAddress,
          issue_notes: issueNotes,
        },
      });
      setIssueNotes('');
      setDropoffAddress('');
      setFeedbackBanner({
        type: 'success',
        text: `SOS Dispatch ${res.request.request_code} created! Tracking is now live.`,
      });
      await loadBaseData();
      setTab('tracking');
    } catch (err) {
      setFeedbackBanner({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSimulateStep = async (requestId) => {
    await apiFetch(`/requests/${requestId}/simulate-step`, { method: 'POST' });
    await loadBaseData();
  };

  const handleAutoDispatch = async (requestId) => {
    try {
      const res = await apiFetch(`/requests/${requestId}/auto-dispatch`, {
        method: 'POST',
        body: { autoComplete: true },
      });
      setFeedbackBanner({
        type: 'success',
        text: 'Live partner dispatch started! Watch the truck move along the street map.',
      });
      await loadBaseData();

      if (res.mode === 'client-driven') {
        const stepLoop = async () => {
          try {
            const stepRes = await apiFetch(`/requests/${requestId}/simulate-step`, {
              method: 'POST',
              body: { advanceAll: true },
            });
            const updatedReq = stepRes.request;
            setRequests((prev) => prev.map((r) => (r.id === updatedReq.id ? updatedReq : r)));
            if (!['completed', 'cancelled'].includes(updatedReq.status)) {
              setTimeout(stepLoop, 1300);
            }
          } catch {
            // Stop loop if request finished or cancelled
          }
        };
        setTimeout(stepLoop, 1100);
      }
    } catch (err) {
      setFeedbackBanner({ type: 'error', text: err.message });
    }
  };

  const handleCancelRequest = async (requestId) => {
    await apiFetch(`/requests/${requestId}/status`, {
      method: 'PATCH',
      body: { status: 'cancelled', note: 'Cancelled by vehicle owner' },
    });
    await loadBaseData();
  };

  const handleAddVehicle = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/vehicles', { method: 'POST', body: vehForm });
      setVehForm({ make: '', model: '', year: 2023, license_plate: '', fuel_type: 'Petrol', color: 'Silver' });
      setShowVehForm(false);
      setSelectedVehicleId(String(res.vehicle.id));
      await loadBaseData();
    } catch (err) {
      setFeedbackBanner({ type: 'error', text: err.message });
    }
  };

  const handleDeleteVehicle = async (id) => {
    try {
      await apiFetch(`/vehicles/${id}`, { method: 'DELETE' });
      await loadBaseData();
    } catch (err) {
      setFeedbackBanner({ type: 'error', text: err.message });
    }
  };

  const handleSubmitReview = async (e) => {
    e.preventDefault();
    try {
      await apiFetch(`/requests/${reviewTarget.id}/review`, {
        method: 'POST',
        body: reviewForm,
      });
      setReviewTarget(null);
      setReviewForm({ rating: 5, comment: '' });
      await loadBaseData();
    } catch (err) {
      setFeedbackBanner({ type: 'error', text: err.message });
    }
  };

  const handleSubmitDispute = async (e) => {
    e.preventDefault();
    try {
      await apiFetch(`/requests/${disputeTarget.id}/dispute`, {
        method: 'POST',
        body: disputeForm,
      });
      setDisputeTarget(null);
      setDisputeForm({ reason: 'Pricing / Quote Clarification', description: '' });
      setFeedbackBanner({ type: 'success', text: 'Dispute logged for admin review.' });
      await loadBaseData();
    } catch (err) {
      setFeedbackBanner({ type: 'error', text: err.message });
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation & Live Alert */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'assist', label: 'Request Roadside Help', icon: AlertTriangle },
            {
              id: 'tracking',
              label: `Live Tracking${activeRequest ? ' (Active)' : ''}`,
              icon: Navigation,
            },
            { id: 'vehicles', label: `My Vehicles (${vehicles.length})`, icon: Car },
            { id: 'history', label: `History & Invoices (${requests.length})`, icon: FileText },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition ${
                  tab === item.id
                    ? 'bg-slate-900 text-white shadow'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="text-xs text-slate-500 px-2">
          Signed in as <span className="font-semibold text-slate-800">{user.name}</span>
        </div>
      </div>

      {feedbackBanner && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between ${
            feedbackBanner.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-700'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <span>{feedbackBanner.text}</span>
          <button type="button" onClick={() => setFeedbackBanner(null)} className="underline ml-3">
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: REQUEST ROADSIDE HELP */}
      {tab === 'assist' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Form Column */}
          <form onSubmit={handleCreateRequest} className="lg:col-span-6 space-y-5 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
            <div>
              <h2 className="text-lg font-bold text-slate-900">1. Vehicle & Emergency Service</h2>
              <p className="text-xs text-slate-500">Select your stranded vehicle and required roadside service</p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-700">Select Vehicle</label>
                <button
                  type="button"
                  onClick={() => setTab('vehicles')}
                  className="text-xs font-semibold text-orange-600 hover:underline"
                >
                  + Manage Vehicles
                </button>
              </div>
              {vehicles.length === 0 ? (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                  No vehicles added yet. Go to <strong>My Vehicles</strong> to register one first.
                </div>
              ) : (
                <select
                  value={selectedVehicleId}
                  onChange={(e) => setSelectedVehicleId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:ring-2 focus:ring-orange-500 focus:outline-none"
                >
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.year} {v.make} {v.model} · {v.license_plate} ({v.fuel_type})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">Select Service Type</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {services.map((srv) => {
                  const Icon = SERVICE_ICONS[srv.slug] || Wrench;
                  const active = String(srv.id) === String(selectedServiceId);
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => setSelectedServiceId(String(srv.id))}
                      className={`text-left p-3 rounded-xl border transition flex items-start gap-3 ${
                        active
                          ? 'border-orange-500 bg-orange-50 ring-1 ring-orange-500'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className={`p-2 rounded-lg ${active ? 'bg-orange-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900">{srv.name}</p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          From {formatCurrency(srv.base_price)} + {formatCurrency(srv.per_km_rate)}/km
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">2. Breakdown Location</label>
                <button
                  type="button"
                  onClick={handleUseBrowserGps}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:underline"
                >
                  <MapPin className="w-3.5 h-3.5" /> Detect My GPS
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {LOCATION_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setPickupLat(p.lat);
                      setPickupLng(p.lng);
                      setPickupAddress(p.label);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-medium text-slate-700"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                required
                value={pickupAddress}
                onChange={(e) => setPickupAddress(e.target.value)}
                placeholder="Street, highway milestone, or landmark"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              {selectedService?.slug === 'towing' && (
                <input
                  type="text"
                  value={dropoffAddress}
                  onChange={(e) => setDropoffAddress(e.target.value)}
                  placeholder="Optional Towing Drop-off Workshop / Address"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              )}
              <textarea
                rows={2}
                value={issueNotes}
                onChange={(e) => setIssueNotes(e.target.value)}
                placeholder="Describe symptoms (e.g., clicking starter, rear left flat tire, overheating)"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            {/* Transparent Quote Preview */}
            {selectedMechanic && (
              <div className="p-4 rounded-xl bg-slate-900 text-white space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-300 font-semibold">Selected Partner</span>
                  <span className="text-emerald-400 font-semibold">
                    {selectedMechanic.distance_km} km away · ~{selectedMechanic.eta_minutes} min ETA
                  </span>
                </div>
                <p className="text-sm font-bold">{selectedMechanic.business_name}</p>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-700 text-[11px]">
                  <div>
                    <span className="text-slate-400 block">Base</span>
                    <span className="font-semibold tabular-nums">{formatCurrency(selectedMechanic.quote.basePrice)}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Dispatch</span>
                    <span className="font-semibold tabular-nums">{formatCurrency(selectedMechanic.quote.distanceCharge)}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Total Estimate</span>
                    <span className="font-bold text-orange-400 tabular-nums text-sm">
                      {formatCurrency(selectedMechanic.quote.total)}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400">
                  Phase 1 Transparent Pricing: Pay via Cash or UPI on-site after completion.
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || vehicles.length === 0}
              className="w-full py-3 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm shadow-md transition disabled:opacity-50"
            >
              {submitting
                ? 'Dispatching Request...'
                : selectedMechanic
                  ? `Confirm & Dispatch ${selectedMechanic.business_name.split(' ')[0]}`
                  : 'Broadcast SOS to All Nearby Mechanics'}
            </button>
          </form>

          {/* Right Map + Nearby Mechanics List */}
          <div className="lg:col-span-6 space-y-5">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Live Mechanic Discovery Map</h3>
                <span className="text-xs text-slate-500">
                  {loadingNearby ? 'Scanning radius...' : `${nearbyMechanics.length} verified partners nearby`}
                </span>
              </div>
              <LiveRadarMap
                pickupLat={pickupLat}
                pickupLng={pickupLng}
                pickupLabel="Your Breakdown"
                mechanics={nearbyMechanics}
                selectedMechanicId={selectedMechanic?.id}
                onSelectLocation={(lat, lng) => {
                  setPickupLat(lat);
                  setPickupLng(lng);
                  setPickupAddress(`Pinned Location (${lat}, ${lng})`);
                }}
                onSelectMechanic={(m) => setSelectedMechanic(m)}
              />
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">3. Compare Nearby Verified Mechanics</h3>
                {selectedMechanic && (
                  <button
                    type="button"
                    onClick={() => setSelectedMechanic(null)}
                    className="text-xs text-slate-500 hover:text-slate-800 underline"
                  >
                    Broadcast to all instead
                  </button>
                )}
              </div>

              {nearbyMechanics.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-50 text-xs text-slate-600">
                  No verified mechanics currently inside this service radius. You can still broadcast your request to the regional queue.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                  {nearbyMechanics.map((m) => {
                    const isPicked = selectedMechanic?.id === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedMechanic(m)}
                        className={`w-full text-left p-3.5 rounded-xl border transition ${
                          isPicked
                            ? 'border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500'
                            : 'border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sm text-slate-900">{m.business_name}</span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                                Verified
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5">{m.vehicle_unit} · {m.address}</p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-sm font-bold text-slate-900 tabular-nums">
                              {formatCurrency(m.quote.total)}
                            </p>
                            <p className="text-[11px] text-slate-500">Est. Total</p>
                          </div>
                        </div>
                        <div className="mt-2.5 flex flex-wrap items-center gap-4 text-xs text-slate-600">
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-600">
                            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                            {m.rating_avg} ({m.rating_count})
                          </span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <MapPin className="w-3.5 h-3.5 text-slate-400" /> {m.distance_km} km
                          </span>
                          <span className="inline-flex items-center gap-1 font-semibold text-sky-700 tabular-nums">
                            <Clock className="w-3.5 h-3.5" /> ~{m.eta_minutes} mins ETA
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: LIVE TRACKING */}
      {tab === 'tracking' && (
        <div className="space-y-6">
          {!trackedRequest ? (
            <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center space-y-3">
              <Navigation className="w-10 h-10 text-slate-300 mx-auto" />
              <h3 className="text-base font-bold text-slate-900">No Active Roadside Dispatch</h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                When you book a mechanic or towing unit, real-time GPS coordinates, live ETA, and status milestones will appear here.
              </p>
              <button
                type="button"
                onClick={() => setTab('assist')}
                className="px-4 py-2 rounded-xl bg-orange-600 text-white text-xs font-semibold hover:bg-orange-700"
              >
                Request Roadside Assistance
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-bold text-slate-900">{trackedRequest.request_code}</span>
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${STATUS_COLORS[trackedRequest.status]}`}>
                        {STATUS_LABELS[trackedRequest.status]}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {trackedRequest.service_name} · {trackedRequest.vehicle_make} {trackedRequest.vehicle_model} ({trackedRequest.vehicle_plate})
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {trackedRequest.status === 'requested' && (
                      <button
                        type="button"
                        onClick={() => handleAutoDispatch(trackedRequest.id)}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
                      >
                        ▶ Start Live Partner Dispatch
                      </button>
                    )}
                    {['accepted', 'en_route'].includes(trackedRequest.status) && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleAutoDispatch(trackedRequest.id)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                        >
                          ▶ Auto-Drive & Complete
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSimulateStep(trackedRequest.id)}
                          className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
                        >
                          Step GPS
                        </button>
                      </>
                    )}
                    {['requested', 'accepted'].includes(trackedRequest.status) && (
                      <button
                        type="button"
                        onClick={() => handleCancelRequest(trackedRequest.id)}
                        className="px-3 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold"
                      >
                        Cancel
                      </button>
                    )}
                    {trackedRequest.status === 'completed' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setInvoiceRequest(trackedRequest)}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
                        >
                          View Invoice
                        </button>
                        {!trackedRequest.review && (
                          <button
                            type="button"
                            onClick={() => setReviewTarget(trackedRequest)}
                            className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold"
                          >
                            Rate Service
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <LiveRadarMap
                  pickupLat={trackedRequest.pickup_lat}
                  pickupLng={trackedRequest.pickup_lng}
                  pickupLabel="Breakdown Site"
                  activeMechanicLat={trackedRequest.mechanic_lat}
                  activeMechanicLng={trackedRequest.mechanic_lng}
                  activeMechanicLabel={trackedRequest.mechanic_business_name || 'Partner Unit'}
                  requestStatus={trackedRequest.status}
                  heightClass="h-80"
                />

                {/* Status Milestone Stepper */}
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-2">
                  {TRACK_STEPS.map((step, idx) => {
                    const currentIdx = TRACK_STEPS.indexOf(trackedRequest.status);
                    const isCurrent = idx === currentIdx;
                    const reached = idx < currentIdx || (trackedRequest.status === 'completed' && isCurrent);
                    return (
                      <div
                        key={step}
                        className={`p-2 rounded-xl border text-center text-[11px] font-semibold transition ${
                          isCurrent && trackedRequest.status !== 'completed'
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
              </div>

              <div className="lg:col-span-5 space-y-4">
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">Dispatch & Partner Telemetry</h3>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-slate-500 block">Estimated Arrival</span>
                      <span className="text-lg font-bold text-slate-900 tabular-nums">
                        {trackedRequest.eta_minutes} mins
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-slate-500 block">Remaining Distance</span>
                      <span className="text-lg font-bold text-slate-900 tabular-nums">
                        {trackedRequest.distance_km} km
                      </span>
                    </div>
                  </div>
                  <div className="text-xs space-y-1.5 pt-2 border-t border-slate-100">
                    <p>
                      <span className="text-slate-500">Assigned Unit:</span>{' '}
                      <span className="font-semibold text-slate-900">
                        {trackedRequest.mechanic_business_name || 'Awaiting nearby partner acceptance'}
                      </span>
                    </p>
                    {trackedRequest.mechanic_phone && (
                      <p>
                        <span className="text-slate-500">Partner Contact:</span>{' '}
                        <span className="font-semibold text-slate-900">{trackedRequest.mechanic_phone}</span>
                      </p>
                    )}
                    <p>
                      <span className="text-slate-500">Quoted Price:</span>{' '}
                      <span className="font-bold text-orange-600 tabular-nums">
                        {formatCurrency(trackedRequest.quoted_price)}
                      </span>{' '}
                      (Pay on-site)
                    </p>
                    <p>
                      <span className="text-slate-500">Pickup:</span> {trackedRequest.pickup_address}
                    </p>
                  </div>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">Live Status Timeline</h3>
                  <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
                    {(trackedRequest.events || []).map((ev) => (
                      <div key={ev.id} className="flex items-start gap-2.5 text-xs">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold text-slate-900">{ev.note}</p>
                          <p className="text-[11px] text-slate-400">
                            {STATUS_LABELS[ev.status] || ev.status} · {new Date(ev.created_at).toLocaleTimeString()}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: VEHICLES GARAGE */}
      {tab === 'vehicles' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">My Registered Vehicles</h2>
              <p className="text-xs text-slate-500">Manage cars, SUVs, EVs, and two-wheelers for instant SOS dispatch</p>
            </div>
            <button
              type="button"
              onClick={() => setShowVehForm(!showVehForm)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold"
            >
              <Plus className="w-4 h-4" /> Add Vehicle
            </button>
          </div>

          {showVehForm && (
            <form onSubmit={handleAddVehicle} className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                placeholder="Make (e.g., Hyundai)"
                value={vehForm.make}
                onChange={(e) => setVehForm({ ...vehForm, make: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              />
              <input
                type="text"
                required
                placeholder="Model (e.g., i20 Sportz)"
                value={vehForm.model}
                onChange={(e) => setVehForm({ ...vehForm, model: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              />
              <input
                type="number"
                required
                min="1985"
                max="2027"
                placeholder="Year"
                value={vehForm.year}
                onChange={(e) => setVehForm({ ...vehForm, year: Number(e.target.value) })}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              />
              <input
                type="text"
                required
                placeholder="License Plate (e.g., KA-01-AB-1234)"
                value={vehForm.license_plate}
                onChange={(e) => setVehForm({ ...vehForm, license_plate: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white uppercase"
              />
              <select
                value={vehForm.fuel_type}
                onChange={(e) => setVehForm({ ...vehForm, fuel_type: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="Petrol">Petrol</option>
                <option value="Diesel">Diesel</option>
                <option value="Electric">Electric (EV)</option>
                <option value="CNG">CNG / Hybrid</option>
              </select>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Color"
                  value={vehForm.color}
                  onChange={(e) => setVehForm({ ...vehForm, color: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                />
                <button type="submit" className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold shrink-0">
                  Save
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {vehicles.map((v) => (
              <div key={v.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col justify-between gap-3">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="font-bold text-slate-900">
                      {v.year} {v.make} {v.model}
                    </p>
                    <p className="text-xs font-mono text-slate-600 mt-0.5">{v.license_plate}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteVehicle(v.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                    title="Delete vehicle"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="px-2 py-0.5 rounded bg-white border border-slate-200">{v.fuel_type}</span>
                  <span className="px-2 py-0.5 rounded bg-white border border-slate-200">{v.color}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: HISTORY & INVOICES */}
      {tab === 'history' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <h2 className="text-lg font-bold text-slate-900">Service History, Invoices & Feedback</h2>
          <div className="space-y-3">
            {requests.map((r) => (
              <div key={r.id} className="p-4 rounded-xl border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900">{r.request_code}</span>
                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${STATUS_COLORS[r.status]}`}>
                      {STATUS_LABELS[r.status]}
                    </span>
                    <span className="text-xs font-semibold text-slate-700">{r.service_name}</span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {r.vehicle_make} {r.vehicle_model} ({r.vehicle_plate}) · {r.pickup_address}
                  </p>
                  <p className="text-xs text-slate-600">
                    Partner: <span className="font-medium">{r.mechanic_business_name || 'Unassigned'}</span> ·{' '}
                    <span className="font-bold text-slate-900 tabular-nums">{formatCurrency(r.final_price || r.quoted_price)}</span>
                  </p>
                  {r.review && (
                    <p className="text-xs text-amber-700 inline-flex items-center gap-1">
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                      Rated {r.review.rating}/5: “{r.review.comment}”
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setInvoiceRequest(r)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FileText className="w-3.5 h-3.5" /> Invoice
                  </button>
                  {r.status === 'completed' && !r.review && (
                    <button
                      type="button"
                      onClick={() => setReviewTarget(r)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold"
                    >
                      <Star className="w-3.5 h-3.5" /> Rate Service
                    </button>
                  )}
                  {!r.dispute && (
                    <button
                      type="button"
                      onClick={() => setDisputeTarget(r)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Report Issue
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <InvoiceModal request={invoiceRequest} onClose={() => setInvoiceRequest(null)} />

      {/* Review Modal */}
      {reviewTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleSubmitReview} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Rate {reviewTarget.mechanic_business_name}</h3>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Star Rating (1–5)</label>
              <div className="flex gap-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setReviewForm({ ...reviewForm, rating: n })}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-bold ${
                      reviewForm.rating >= n ? 'bg-amber-400 border-amber-500 text-slate-950' : 'border-slate-200 text-slate-400'
                    }`}
                  >
                    {n} ★
                  </button>
                ))}
              </div>
            </div>
            <textarea
              rows={3}
              required
              value={reviewForm.comment}
              onChange={(e) => setReviewForm({ ...reviewForm, comment: e.target.value })}
              placeholder="Share arrival speed, workmanship, and pricing transparency..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReviewTarget(null)} className="px-4 py-2 text-xs font-semibold text-slate-600">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">
                Submit Rating
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Dispute Modal */}
      {disputeTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleSubmitDispute} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Report Dispute ({disputeTarget.request_code})</h3>
            <input
              type="text"
              required
              value={disputeForm.reason}
              onChange={(e) => setDisputeForm({ ...disputeForm, reason: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <textarea
              rows={3}
              required
              value={disputeForm.description}
              onChange={(e) => setDisputeForm({ ...disputeForm, description: e.target.value })}
              placeholder="Describe the issue for manual admin resolution..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDisputeTarget(null)} className="px-4 py-2 text-xs font-semibold text-slate-600">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold">
                Submit Dispute
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
