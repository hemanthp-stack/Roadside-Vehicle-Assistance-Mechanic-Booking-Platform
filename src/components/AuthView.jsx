import React, { useState } from 'react';
import { ShieldAlert, Wrench, UserCheck, Car, ArrowRight, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../api';

const DEMO_USERS = [
  {
    label: 'Vehicle Owner',
    sub: 'Aarav Sharma · 2 Vehicles',
    email: 'owner@roadpulse.demo',
    role: 'owner',
    icon: Car,
    color: 'border-orange-200 hover:border-orange-500 bg-orange-50/50',
  },
  {
    label: 'Verified Mechanic & Tow',
    sub: 'Rajesh Rapid Roadside',
    email: 'mechanic@roadpulse.demo',
    role: 'mechanic',
    icon: Wrench,
    color: 'border-sky-200 hover:border-sky-500 bg-sky-50/50',
  },
  {
    label: 'Operations Admin',
    sub: 'Vikram Ops · Full Console',
    email: 'admin@roadpulse.demo',
    role: 'admin',
    icon: UserCheck,
    color: 'border-emerald-200 hover:border-emerald-500 bg-emerald-50/50',
  },
];

export default function AuthView({ onAuthSuccess }) {
  const [mode, setMode] = useState('login');
  const [role, setRole] = useState('owner');
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    businessName: '',
    partnerType: 'both',
    licenseNumber: '',
    address: 'Indiranagar 100ft Road, Bengaluru',
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async (email, password) => {
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch('/auth/login', {
        method: 'POST',
        body: { email, password },
        token: null,
      });
      onAuthSuccess(data.token, data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (mode === 'login') {
      await handleLogin(form.email, form.password);
      return;
    }

    setError('');
    setLoading(true);
    try {
      const data = await apiFetch('/auth/register', {
        method: 'POST',
        token: null,
        body: {
          ...form,
          role,
        },
      });
      onAuthSuccess(data.token, data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left Hero / Emergency Pitch */}
        <div className="lg:col-span-6 space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-orange-500/15 border border-orange-500/30 text-orange-300 text-xs font-semibold">
            <ShieldAlert className="w-4 h-4" />
            24/7 On-Demand Roadside & Towing Dispatch
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white leading-tight">
            Stranded on the road? Get a verified mechanic in minutes.
          </h1>
          <p className="text-slate-300 text-sm sm:text-base leading-relaxed">
            RoadPulse Assist connects vehicle owners with nearby verified mechanics and towing fleets—featuring upfront transparent pricing, live GPS arrival tracking, and end-to-end accountability.
          </p>

          <div className="grid grid-cols-2 gap-3 text-xs">
            {[
              'Breakdown & Engine Repair',
              'Flatbed & Wheel-Lift Towing',
              'Battery Jump-Start & Tire Swap',
              'Emergency Fuel Delivery',
            ].map((item) => (
              <div key={item} className="flex items-center gap-2 bg-slate-900/90 border border-slate-800 rounded-xl px-3 py-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-slate-200">{item}</span>
              </div>
            ))}
          </div>

          <div className="pt-2">
            <p className="text-xs uppercase tracking-wider text-slate-400 font-semibold mb-2.5">
              Instant Demo Access (Password: Demo@123)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {DEMO_USERS.map((demo) => {
                const Icon = demo.icon;
                return (
                  <button
                    key={demo.email}
                    type="button"
                    disabled={loading}
                    onClick={() => handleLogin(demo.email, 'Demo@123')}
                    className={`text-left p-3 rounded-xl border transition bg-slate-900 border-slate-700 hover:border-orange-500 hover:bg-slate-800/80 group`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <Icon className="w-4 h-4 text-orange-400" />
                      <ArrowRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-orange-400 transition" />
                    </div>
                    <p className="text-xs font-semibold text-white">{demo.label}</p>
                    <p className="text-[11px] text-slate-400 truncate">{demo.sub}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Auth Card */}
        <div className="lg:col-span-6 bg-white text-slate-900 rounded-2xl shadow-2xl p-6 sm:p-8 border border-slate-200">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4 mb-5">
            <div>
              <h2 className="text-xl font-bold text-slate-900">
                {mode === 'login' ? 'Sign in to RoadPulse' : 'Create an account'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {mode === 'login'
                  ? 'Access your roadside dashboard, fleet dispatch, or admin portal'
                  : 'Register as a Vehicle Owner or apply as a Roadside Service Partner'}
              </p>
            </div>
            <div className="inline-flex rounded-lg bg-slate-100 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`px-3 py-1.5 rounded-md transition ${
                  mode === 'login' ? 'bg-white shadow text-slate-900' : 'text-slate-500'
                }`}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
                className={`px-3 py-1.5 rounded-md transition ${
                  mode === 'register' ? 'bg-white shadow text-slate-900' : 'text-slate-500'
                }`}
              >
                Register
              </button>
            </div>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { value: 'owner', label: 'Vehicle Owner' },
                    { value: 'mechanic', label: 'Mechanic / Tow Partner' },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setRole(opt.value)}
                      className={`py-2 px-3 rounded-xl border text-xs font-semibold transition ${
                        role === opt.value
                          ? 'border-orange-500 bg-orange-50 text-orange-700'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="Rohan Verma"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Phone Number</label>
                    <input
                      type="tel"
                      required
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="+91 98765 00000"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="owner@roadpulse.demo"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
              {mode === 'login' && (
                <p className="text-[11px] text-slate-500 mt-1">
                  Demo emails end in <span className="font-mono">@roadpulse.demo</span> (or sign in with an account you registered).
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
              <input
                type="password"
                required
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="••••••••"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>

            {mode === 'register' && role === 'mechanic' && (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <p className="text-xs font-semibold text-slate-700">Partner Verification Details</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={form.businessName}
                    onChange={(e) => setForm({ ...form, businessName: e.target.value })}
                    placeholder="Workshop / Fleet Name"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                  <select
                    value={form.partnerType}
                    onChange={(e) => setForm({ ...form, partnerType: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="mechanic">Mobile Mechanic</option>
                    <option value="towing">Towing Fleet</option>
                    <option value="both">Both Mechanic & Towing</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={form.licenseNumber}
                    onChange={(e) => setForm({ ...form, licenseNumber: e.target.value })}
                    placeholder="Trade License / Reg #"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                  <input
                    type="text"
                    required
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    placeholder="Base Zone / Highway"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-semibold text-sm shadow-sm transition disabled:opacity-60"
            >
              {loading ? 'Processing...' : mode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
