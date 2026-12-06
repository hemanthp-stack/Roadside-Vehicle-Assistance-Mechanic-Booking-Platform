const API_BASE = '/api';

export function getToken() {
  return localStorage.getItem('roadpulse_token');
}

export function setToken(token) {
  if (token) {
    localStorage.setItem('roadpulse_token', token);
  } else {
    localStorage.removeItem('roadpulse_token');
  }
}

export async function apiFetch(path, { method = 'GET', body, token = getToken() } = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function formatCurrency(amount) {
  return `₹${Number(amount || 0).toLocaleString('en-IN')}`;
}

export const STATUS_LABELS = {
  requested: 'Requested',
  accepted: 'Accepted',
  en_route: 'En Route',
  arrived: 'Arrived',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const STATUS_COLORS = {
  requested: 'bg-amber-100 text-amber-800 border-amber-200',
  accepted: 'bg-sky-100 text-sky-800 border-sky-200',
  en_route: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  arrived: 'bg-purple-100 text-purple-800 border-purple-200',
  in_progress: 'bg-orange-100 text-orange-800 border-orange-200',
  completed: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
};
