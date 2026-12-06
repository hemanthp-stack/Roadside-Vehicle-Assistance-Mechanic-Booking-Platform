import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Activity,
  AlertOctagon,
  BarChart3,
  CheckCircle,
  Database,
  Download,
  ShieldCheck,
  Users,
  Wrench,
  XCircle,
} from 'lucide-react';
import { apiFetch, formatCurrency, STATUS_COLORS, STATUS_LABELS } from '../api';
import LiveRadarMap from './LiveRadarMap';

export default function AdminDashboard({ liveEvent }) {
  const [tab, setTab] = useState('overview');
  const [overview, setOverview] = useState(null);
  const [partners, setPartners] = useState([]);
  const [requests, setRequests] = useState([]);
  const [disputes, setDisputes] = useState([]);
  const [users, setUsers] = useState([]);
  const [services, setServices] = useState([]);
  const [dataEntities, setDataEntities] = useState(null);
  const [banner, setBanner] = useState(null);

  const [newService, setNewService] = useState({
    slug: '',
    name: '',
    description: '',
    base_price: 399,
    per_km_rate: 25,
    estimated_duration_min: 30,
  });

  const [disputeNoteMap, setDisputeNoteMap] = useState({});

  const loadAll = useCallback(async () => {
    const [oRes, pRes, rRes, dRes, uRes, sRes, eRes] = await Promise.all([
      apiFetch('/admin/overview'),
      apiFetch('/admin/partners'),
      apiFetch('/requests'),
      apiFetch('/admin/disputes'),
      apiFetch('/admin/users'),
      apiFetch('/services?all=1'),
      apiFetch('/admin/data-entities'),
    ]);
    setOverview(oRes);
    setPartners(pRes.partners);
    setRequests(rRes.requests);
    setDisputes(dRes.disputes);
    setUsers(uRes.users);
    setServices(sRes.services);
    setDataEntities(eRes);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Apply live request updates directly in memory; only refresh KPIs on major milestones
  useEffect(() => {
    if (!liveEvent) return;
    if (liveEvent.type === 'partner_verified' || liveEvent.type === 'dispute_updated') {
      loadAll();
      return;
    }
    const reqPayload = liveEvent.payload?.request;
    if (!reqPayload) return;

    setRequests((prev) => {
      const idx = prev.findIndex((r) => r.id === reqPayload.id);
      if (idx === -1) return [reqPayload, ...prev];
      const next = [...prev];
      next[idx] = reqPayload;
      return next;
    });

    if (
      liveEvent.type === 'request_created' ||
      reqPayload.status === 'completed' ||
      reqPayload.status === 'cancelled'
    ) {
      apiFetch('/admin/overview')
        .then((oRes) => setOverview(oRes))
        .catch(() => {});
    }
  }, [liveEvent, loadAll]);

  const fleetMarkers = useMemo(
    () =>
      partners
        .filter((p) => p.verification_status === 'verified' && p.lat)
        .map((p) => ({
          id: p.id,
          business_name: p.business_name,
          lat: p.lat,
          lng: p.lng,
          distance_km: p.service_radius_km,
        })),
    [partners]
  );

  const handleVerifyPartner = async (id, status) => {
    await apiFetch(`/admin/partners/${id}/verify`, {
      method: 'PATCH',
      body: { verification_status: status },
    });
    setBanner(`Partner status updated to '${status}'.`);
    await loadAll();
  };

  const handleResolveDispute = async (id, status) => {
    await apiFetch(`/admin/disputes/${id}`, {
      method: 'PATCH',
      body: { status, resolution_notes: disputeNoteMap[id] || `Marked ${status} by operations admin.` },
    });
    setBanner(`Dispute #${id} updated to '${status}'.`);
    await loadAll();
  };

  const handleToggleUser = async (u) => {
    try {
      await apiFetch(`/admin/users/${u.id}/status`, {
        method: 'PATCH',
        body: { is_active: !u.is_active },
      });
      await loadAll();
    } catch (err) {
      setBanner(err.message);
    }
  };

  const handleToggleService = async (srv) => {
    await apiFetch(`/admin/services/${srv.id}`, {
      method: 'PUT',
      body: { is_active: !srv.is_active },
    });
    await loadAll();
  };

  const handleCreateService = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/admin/services', { method: 'POST', body: newService });
      setNewService({ slug: '', name: '', description: '', base_price: 399, per_km_rate: 25, estimated_duration_min: 30 });
      setBanner('New service category added.');
      await loadAll();
    } catch (err) {
      setBanner(err.message);
    }
  };

  const handleExportCsv = () => {
    const header = 'Request Code,Service,Owner,Partner,Status,Distance(km),Amount(INR),Created At\n';
    const rows = requests
      .map(
        (r) =>
          `"${r.request_code}","${r.service_name}","${r.owner_name}","${r.mechanic_business_name || 'Unassigned'}","${r.status}",${r.distance_km},${r.final_price || r.quoted_price},"${r.created_at}"`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'roadpulse-operations-report.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!overview) {
    return <div className="p-8 text-center text-sm text-slate-500">Loading admin operations console...</div>;
  }

  const { kpis, byCategory } = overview;
  const activeDispatchList = requests.filter((r) => !['completed', 'cancelled'].includes(r.status));

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Service Requests', value: kpis.total_requests, sub: `${kpis.active_requests} active now` },
          { label: 'Avg Response Time', value: `${kpis.avg_response_minutes}m`, sub: 'Request → Accept' },
          { label: 'Completion Rate', value: `${kpis.completion_rate_pct}%`, sub: `${kpis.completed_requests} completed` },
          { label: 'Satisfaction', value: `${kpis.satisfaction_rating} ★`, sub: `${kpis.total_reviews} reviews` },
          { label: 'Acceptance Rate', value: `${kpis.acceptance_rate_pct}%`, sub: `${kpis.verified_partners} verified units` },
          { label: 'Offline Settled Rev', value: formatCurrency(kpis.total_revenue), sub: `${kpis.open_disputes} open disputes` },
        ].map((card) => (
          <div key={card.label} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{card.label}</p>
            <p className="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">{card.value}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">{card.sub}</p>
          </div>
        ))}
      </div>

      {banner && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex justify-between">
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-2 rounded-2xl border border-slate-200">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'overview', label: 'KPI & Reports', icon: BarChart3 },
            { id: 'live', label: `Live Requests (${activeDispatchList.length})`, icon: Activity },
            { id: 'partners', label: `Verify Partners (${kpis.pending_partners} pending)`, icon: ShieldCheck },
            { id: 'disputes', label: `Disputes (${kpis.open_disputes} open)`, icon: AlertOctagon },
            { id: 'catalog', label: 'Users & Categories', icon: Users },
            { id: 'entities', label: 'Data Entities', icon: Database },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
                  tab === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Download className="w-4 h-4" /> Export CSV Report
        </button>
      </div>

      {/* TAB 1: KPI & REVENUE REPORTS */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-slate-900">Service Volume & Revenue by Category</h3>
            <div className="space-y-3">
              {byCategory.map((cat) => {
                const maxCount = Math.max(1, ...byCategory.map((c) => c.request_count));
                const widthPct = Math.round((cat.request_count / maxCount) * 100);
                return (
                  <div key={cat.slug} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-slate-800">{cat.name}</span>
                      <span className="text-slate-600 tabular-nums">
                        {cat.request_count} requests · {formatCurrency(cat.revenue)}
                      </span>
                    </div>
                    <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-orange-500 rounded-full" style={{ width: `${widthPct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <h3 className="text-base font-bold text-slate-900">Verified Fleet Coverage</h3>
            <LiveRadarMap
              pickupLat={12.9616}
              pickupLng={77.6146}
              pickupLabel="City Ops Center"
              mechanics={fleetMarkers}
              heightClass="h-64"
            />
          </div>
        </div>
      )}

      {/* TAB 2: LIVE REQUEST MONITOR */}
      {tab === 'live' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <h3 className="text-base font-bold text-slate-900">All Roadside Service Requests</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3">Code</th>
                  <th className="py-2 pr-3">Service</th>
                  <th className="py-2 pr-3">Vehicle Owner</th>
                  <th className="py-2 pr-3">Partner</th>
                  <th className="py-2 pr-3">Location</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 pr-3 font-bold text-slate-900">{r.request_code}</td>
                    <td className="py-3 pr-3">{r.service_name}</td>
                    <td className="py-3 pr-3">
                      {r.owner_name}
                      <span className="block text-[11px] text-slate-400">{r.vehicle_plate}</span>
                    </td>
                    <td className="py-3 pr-3">{r.mechanic_business_name || 'Open Pool'}</td>
                    <td className="py-3 pr-3 max-w-xs truncate">{r.pickup_address}</td>
                    <td className="py-3 pr-3">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${STATUS_COLORS[r.status]}`}>
                        {STATUS_LABELS[r.status]}
                      </span>
                    </td>
                    <td className="py-3 text-right font-bold tabular-nums">{formatCurrency(r.final_price || r.quoted_price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: PARTNER VERIFICATION */}
      {tab === 'partners' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <h3 className="text-base font-bold text-slate-900">Mechanic & Towing Partner Verification</h3>
          <div className="space-y-3">
            {partners.map((p) => (
              <div key={p.id} className="p-4 rounded-xl border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-slate-900">{p.business_name}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        p.verification_status === 'verified'
                          ? 'bg-emerald-100 text-emerald-800'
                          : p.verification_status === 'pending'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {p.verification_status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Contact: {p.name} ({p.phone}) · Type: {p.partner_type} · License: {p.license_number || 'Pending'}
                  </p>
                  <p className="text-xs text-slate-500">{p.address} · Radius {p.service_radius_km} km</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {p.verification_status !== 'verified' && (
                    <button
                      type="button"
                      onClick={() => handleVerifyPartner(p.id, 'verified')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      <CheckCircle className="w-3.5 h-3.5" /> Approve
                    </button>
                  )}
                  {p.verification_status !== 'rejected' && (
                    <button
                      type="button"
                      onClick={() => handleVerifyPartner(p.id, 'rejected')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Suspend / Reject
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: DISPUTES & COMPLAINTS */}
      {tab === 'disputes' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <h3 className="text-base font-bold text-slate-900">Dispute & Complaint Resolution Center</h3>
          {disputes.length === 0 ? (
            <p className="text-xs text-slate-500">No disputes filed.</p>
          ) : (
            <div className="space-y-3">
              {disputes.map((d) => (
                <div key={d.id} className="p-4 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-sm text-slate-900">
                        {d.request_code} · {d.reason}
                      </span>
                      <p className="text-xs text-slate-500">
                        Raised by {d.raised_by_name} · Partner: {d.mechanic_name || 'N/A'} · Service: {d.service_name}
                      </p>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
                      {d.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 bg-slate-50 p-3 rounded-lg">{d.description}</p>
                  {d.resolution_notes && (
                    <p className="text-xs text-emerald-700 font-medium">Resolution: {d.resolution_notes}</p>
                  )}
                  {['open', 'investigating'].includes(d.status) && (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        placeholder="Add manual resolution notes..."
                        value={disputeNoteMap[d.id] || ''}
                        onChange={(e) => setDisputeNoteMap({ ...disputeNoteMap, [d.id]: e.target.value })}
                        className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleResolveDispute(d.id, 'resolved')}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResolveDispute(d.id, 'dismissed')}
                        className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-slate-600 text-xs font-semibold"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: USERS & SERVICE CATEGORIES */}
      {tab === 'catalog' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center gap-2">
              <Wrench className="w-4 h-4 text-orange-600" />
              <h3 className="text-base font-bold text-slate-900">Service Categories</h3>
            </div>
            <div className="space-y-2.5">
              {services.map((s) => (
                <div key={s.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-bold text-slate-900">{s.name}</p>
                    <p className="text-slate-500">
                      Base {formatCurrency(s.base_price)} · {formatCurrency(s.per_km_rate)}/km
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleService(s)}
                    className={`px-3 py-1 rounded-lg font-semibold ${
                      s.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {s.is_active ? 'Active' : 'Disabled'}
                  </button>
                </div>
              ))}
            </div>

            <form onSubmit={handleCreateService} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <p className="text-xs font-bold text-slate-800">Add New Service Category</p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  placeholder="Slug (e.g., key_lockout)"
                  value={newService.slug}
                  onChange={(e) => setNewService({ ...newService, slug: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                />
                <input
                  type="text"
                  required
                  placeholder="Display Name"
                  value={newService.name}
                  onChange={(e) => setNewService({ ...newService, name: e.target.value })}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                />
                <input
                  type="number"
                  required
                  placeholder="Base Price"
                  value={newService.base_price}
                  onChange={(e) => setNewService({ ...newService, base_price: Number(e.target.value) })}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                />
                <input
                  type="number"
                  required
                  placeholder="Per-km Rate"
                  value={newService.per_km_rate}
                  onChange={(e) => setNewService({ ...newService, per_km_rate: Number(e.target.value) })}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                />
              </div>
              <input
                type="text"
                required
                placeholder="Short service scope description"
                value={newService.description}
                onChange={(e) => setNewService({ ...newService, description: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
              />
              <button type="submit" className="px-4 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold">
                Add Category
              </button>
            </form>
          </div>

          <div className="lg:col-span-6 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-slate-900">Registered Platform Users</h3>
            <div className="space-y-2.5 max-h-[28rem] overflow-y-auto pr-1">
              {users.map((u) => (
                <div key={u.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-bold text-slate-900">
                      {u.name} <span className="font-normal text-slate-500">({u.role})</span>
                    </p>
                    <p className="text-slate-500">
                      {u.email} · {u.request_count} requests · {u.vehicle_count} vehicles
                    </p>
                  </div>
                  {u.role !== 'admin' && (
                    <button
                      type="button"
                      onClick={() => handleToggleUser(u)}
                      className={`px-3 py-1 rounded-lg font-semibold ${
                        u.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {u.is_active ? 'Active' : 'Suspended'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: CORE DATA ENTITIES & SAMPLE SERVICE REQUEST */}
      {tab === 'entities' && dataEntities && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { key: 'users', label: 'Users' },
              { key: 'vehicles', label: 'Vehicles' },
              { key: 'service_requests', label: 'Service Requests' },
              { key: 'services', label: 'Services' },
              { key: 'locations', label: 'Locations' },
              { key: 'payments', label: 'Payments (Future-Ready)' },
            ].map((ent) => (
              <div key={ent.key} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{ent.label}</p>
                <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
                  {dataEntities.entities[ent.key]?.count ?? 0}
                </p>
                <p className="text-[11px] text-emerald-700 font-medium mt-0.5">Live SQLite records</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-slate-950 text-slate-100 p-5 rounded-2xl border border-slate-800 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white">Sample Service Request Payload</h3>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-orange-600 text-white font-semibold">
                  Live Record
                </span>
              </div>
              <pre className="text-xs font-mono text-sky-300 bg-slate-900/90 p-4 rounded-xl overflow-x-auto leading-relaxed">
                {JSON.stringify(dataEntities.sample_service_request, null, 2)}
              </pre>
            </div>

            <div className="lg:col-span-7 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <h3 className="text-sm font-bold text-slate-900">Locations & Future-Ready Payments Ledger</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="space-y-2">
                  <p className="font-semibold text-slate-700">Recent Tracked Locations</p>
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {dataEntities.entities.locations.rows.slice(0, 6).map((loc) => (
                      <div key={loc.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                        <span className="font-semibold uppercase text-[10px] text-sky-700">
                          {loc.entity_type} #{loc.entity_id}
                        </span>
                        <p className="font-medium text-slate-900 truncate">{loc.address}</p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {Number(loc.lat).toFixed(4)}, {Number(loc.lng).toFixed(4)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="space-y-2">
                  <p className="font-semibold text-slate-700">Payments Table (Phase 1 Offline / Phase 2 Ready)</p>
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {dataEntities.entities.payments.rows.slice(0, 6).map((pay) => (
                      <div key={pay.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                        <div>
                          <p className="font-bold text-slate-900">{pay.invoice_number}</p>
                          <p className="text-[11px] text-slate-500">{pay.payment_mode} · {pay.status}</p>
                        </div>
                        <span className="font-bold text-orange-600 tabular-nums">{formatCurrency(pay.amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
