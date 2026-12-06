import React from 'react';
import { X, Printer, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { formatCurrency } from '../api';

export default function InvoiceModal({ request, onClose }) {
  if (!request) return null;

  const basePrice = Number(request.service_base_price || 0);
  const platformFee = 49;
  const total = Number(request.final_price || request.quoted_price || 0);
  const distanceAndAdjustments = Math.max(0, total - basePrice - platformFee);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200">
        <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between no-print">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-orange-400" />
            <h3 className="font-semibold">Service Invoice & Receipt</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white rounded-lg p-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 text-sm">
          <div className="flex items-start justify-between border-b border-slate-200 pb-4">
            <div>
              <p className="text-xs uppercase tracking-wider text-slate-500 font-semibold">RoadPulse Assist</p>
              <h4 className="text-lg font-bold text-slate-900 mt-0.5">
                {request.payment?.invoice_number || `INV-${request.request_code}`}
              </h4>
              <p className="text-xs text-slate-500">Request Code: {request.request_code}</p>
            </div>
            <div className="text-right">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {request.payment?.status === 'settled_offline' ? 'Settled On-Site' : 'Pay on Completion (Phase 1)'}
              </span>
              <p className="text-xs text-slate-500 mt-1">
                {new Date(request.created_at).toLocaleString()}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
            <div>
              <p className="text-xs text-slate-500">Vehicle Owner</p>
              <p className="font-semibold text-slate-900">{request.owner_name}</p>
              <p className="text-xs text-slate-600">
                {request.vehicle_year} {request.vehicle_make} {request.vehicle_model}
              </p>
              <p className="text-xs font-mono text-slate-500">{request.vehicle_plate}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Service Partner</p>
              <p className="font-semibold text-slate-900">
                {request.mechanic_business_name || 'Pending Assignment'}
              </p>
              <p className="text-xs text-slate-600">{request.mechanic_vehicle_unit || 'Roadside Unit'}</p>
              <p className="text-xs text-slate-500">{request.service_name}</p>
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
              Transparent Price Breakdown
            </p>
            <div className="space-y-2 border border-slate-200 rounded-xl p-4">
              <div className="flex justify-between text-slate-600">
                <span>Base Service Charge ({request.service_name})</span>
                <span className="tabular-nums font-medium">{formatCurrency(basePrice)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Distance & Dispatch ({request.distance_km} km)</span>
                <span className="tabular-nums font-medium">{formatCurrency(distanceAndAdjustments)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Platform Coordination Fee</span>
                <span className="tabular-nums font-medium">{formatCurrency(platformFee)}</span>
              </div>
              <div className="border-t border-slate-200 pt-2 flex justify-between text-base font-bold text-slate-900">
                <span>Total Amount</span>
                <span className="tabular-nums text-orange-600">{formatCurrency(total)}</span>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">
              Note: Phase 1 supports cash or direct UPI settlement on-site after service delivery. Online gateway integration is scheduled for Phase 2.
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2 no-print">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
            >
              <Printer className="w-4 h-4" /> Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
