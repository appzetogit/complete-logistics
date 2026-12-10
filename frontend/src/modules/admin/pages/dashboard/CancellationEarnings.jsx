import React, { useState, useEffect, useCallback } from 'react';
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  IndianRupee,
  Loader2,
  RefreshCw,
  Search,
  Ban,
  Car,
  Package,
  TrendingUp,
  Undo2,
  Download,
  SlidersHorizontal,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { adminService } from '../../services/adminService';

const SERVICE_TYPES = [
  { value: '', label: 'All Services' },
  { value: 'ride', label: 'Taxi / Ride' },
  { value: 'parcel', label: 'Parcel' },
  { value: 'intercity', label: 'Intercity' },
];

const GOES_TO = [
  { value: '', label: 'Admin + Driver' },
  { value: 'admin', label: 'Admin only' },
  { value: 'driver', label: 'Driver only' },
];

const emptyFilters = { from: '', to: '', serviceType: '', goesTo: '', search: '' };

const currency = (value) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(
    Number(value || 0),
  );

const formatDate = (value) => {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '--';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatFilterDate = (value) => {
  if (!value) return 'Select date';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Select date';
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const DatePickerField = ({ label, value, onChange }) => {
  const inputRef = React.useRef(null);
  const openPicker = () => {
    if (typeof inputRef.current?.showPicker === 'function') return inputRef.current.showPicker();
    inputRef.current?.focus();
    inputRef.current?.click();
  };
  return (
    <label className="space-y-1 block">
      <span className="flex items-center gap-1 text-[10px] font-semibold text-[#64748B] uppercase tracking-wider">
        <CalendarDays size={12} className="text-[#64748B]" /> {label}
      </span>
      <div className="relative">
        <button
          type="button"
          onClick={openPicker}
          className="flex h-10 w-full items-center justify-between rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-semibold text-slate-700 outline-none transition focus:border-[#FFC400]"
        >
          <span>{formatFilterDate(value)}</span>
          <ChevronDown size={14} className="text-slate-400" />
        </button>
        <input
          ref={inputRef}
          type="date"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="pointer-events-none absolute inset-0 opacity-0"
          tabIndex={-1}
          aria-hidden="true"
        />
      </div>
    </label>
  );
};

const CancellationEarnings = () => {
  const [filters, setFilters] = useState(emptyFilters);
  const [pendingFilters, setPendingFilters] = useState(emptyFilters);
  const [limit, setLimit] = useState(10);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState({
    summary: {},
    results: [],
    paginator: { current_page: 1, last_page: 1, total: 0 },
  });

  const updatePendingFilter = (key, value) => setPendingFilters((c) => ({ ...c, [key]: value }));
  const applyFilters = () => {
    setPage(1);
    setFilters(pendingFilters);
  };
  const clearFilters = () => {
    setPage(1);
    setFilters(emptyFilters);
    setPendingFilters(emptyFilters);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await adminService.getCancellationEarnings({ ...filters, page, limit });
      const payload = response?.data || response || {};
      setData({
        summary: payload.summary || {},
        results: Array.isArray(payload.results) ? payload.results : [],
        paginator: payload.paginator || { current_page: 1, last_page: 1, total: 0 },
      });
    } catch (err) {
      setError(err?.message || 'Failed to load cancellation earnings');
      setData({ summary: {}, results: [], paginator: { current_page: 1, last_page: 1, total: 0 } });
    } finally {
      setLoading(false);
    }
  }, [filters, page, limit]);

  useEffect(() => {
    load();
  }, [load]);

  const summary = data.summary || {};
  const paginator = data.paginator || {};
  const hasActiveFilters = Object.values(filters).some((v) => String(v || '').trim() !== '');

  const kpis = [
    { label: 'Admin Cancellation Income', value: currency(summary.totalAdminEarnings), icon: IndianRupee, cardBg: '!bg-emerald-500' },
    { label: 'Cancellations', value: Number(summary.count || 0), icon: Ban, cardBg: '!bg-slate-600' },
    { label: 'Admin from Taxi', value: currency(summary.adminFromTaxi), icon: Car, cardBg: '!bg-blue-500' },
    { label: 'Admin from Parcel', value: currency(summary.adminFromParcel), icon: Package, cardBg: '!bg-violet-500' },
    { label: 'Paid to Drivers', value: currency(summary.totalDriverShare), icon: TrendingUp, cardBg: '!bg-amber-500' },
    { label: 'Refunded to Riders', value: currency(summary.totalRefundedToRiders), icon: Undo2, cardBg: '!bg-rose-500' },
  ];

  const handleExport = () => {
    const headers = 'Request ID,Cancelled On,Rider,Driver,Service,Cancelled By,Reason,Amount,Goes To,Refunded To Rider\n';
    const rows = data.results
      .map(
        (r) =>
          `"${r.requestId || ''}","${formatDate(r.cancelledAt)}","${r.userName || ''}","${r.driverName || ''}","${r.serviceType || ''}","${r.cancelledBy || ''}","${(r.reason || '').replace(/"/g, "'")}",${r.amount || 0},"${r.goesTo || ''}",${r.refundedToRider || 0}`,
      )
      .join('\n');
    const blob = new Blob([headers + rows], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.setAttribute('href', url);
    a.setAttribute('download', `Cancellation_Earnings_${new Date().toISOString().split('T')[0]}.csv`);
    a.click();
  };

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-6 lg:p-8 font-sans redigo-admin-root animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between mb-8">
        <div>
          <div className="flex items-center gap-2 mb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#64748B]">
            <span>Finance Center</span>
            <ChevronRight size={10} />
            <span className="text-[#0B1220] font-bold">Cancellation Earnings</span>
          </div>
          <h1 className="text-2xl font-bold text-[#0B1220] tracking-tight">Cancellation Earnings</h1>
          <p className="text-xs text-[#64748B] mt-1 max-w-2xl leading-relaxed">
            What the platform kept from cancellations — charged taxi cancellation fees and parcel advance kept when riders cancel.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={load} className="admin-btn-secondary h-10 w-10 !p-0" title="Refresh">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
          <button onClick={handleExport} className="admin-btn-secondary h-10 gap-2 text-xs font-semibold">
            <Download size={14} />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6 mb-8">
        {kpis.map((kpi, idx) => (
          <motion.div
            key={idx}
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: idx * 0.03 }}
            className={`admin-card !p-4 border-none !text-white shadow-lg rounded-lg ${kpi.cardBg}`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="card-label text-[10px] font-bold opacity-80 uppercase tracking-wider">{kpi.label}</span>
              <div className="p-2 rounded-full bg-white/20 backdrop-blur-sm">
                <kpi.icon size={16} strokeWidth={2.5} />
              </div>
            </div>
            <h4 className="text-xl font-black tracking-tight mt-1">{loading ? '...' : kpi.value}</h4>
          </motion.div>
        ))}
      </div>

      {/* Filters */}
      <div className="admin-card !p-4 bg-white space-y-4 mb-8 border border-[#E5E7EB]">
        <div className="flex items-center gap-2 pb-2 border-b border-[#F1F5F9]">
          <SlidersHorizontal size={14} className="text-[#FFC400]" />
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#0B1220]">Filter Cancellations</h3>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <DatePickerField label="From" value={pendingFilters.from} onChange={(v) => updatePendingFilter('from', v)} />
          <DatePickerField label="To" value={pendingFilters.to} onChange={(v) => updatePendingFilter('to', v)} />
          <label className="space-y-1 block min-w-0">
            <span className="text-[10px] font-semibold text-[#64748B] uppercase tracking-wider">Service</span>
            <select value={pendingFilters.serviceType} onChange={(e) => updatePendingFilter('serviceType', e.target.value)} className="admin-input h-10 w-full">
              {SERVICE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </label>
          <label className="space-y-1 block min-w-0">
            <span className="text-[10px] font-semibold text-[#64748B] uppercase tracking-wider">Goes To</span>
            <select value={pendingFilters.goesTo} onChange={(e) => updatePendingFilter('goesTo', e.target.value)} className="admin-input h-10 w-full">
              {GOES_TO.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </label>
          <label className="space-y-1 block min-w-0">
            <span className="text-[10px] font-semibold text-[#64748B] uppercase tracking-wider">Search</span>
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={pendingFilters.search} onChange={(e) => updatePendingFilter('search', e.target.value)} placeholder="ID, rider, reason..." className="admin-input pl-9 h-10 w-full" />
            </div>
          </label>
        </div>
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button onClick={applyFilters} className="admin-btn-primary h-10 px-6 !bg-[#FFC400] !text-[#0B1220] font-bold text-xs">Apply</button>
          <button onClick={clearFilters} disabled={!hasActiveFilters} className="admin-btn-secondary h-10 px-6 text-xs font-semibold disabled:opacity-40">Clear</button>
        </div>
      </div>

      {error && (
        <div className="mb-6 rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs font-bold text-rose-700">{error}</div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-lg border border-[#E5E7EB] bg-white shadow-sm mb-8">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-100 p-4 md:flex-row md:items-center">
          <div>
            <h3 className="text-xs font-bold text-[#0B1220] uppercase tracking-wider">Cancellation Ledger</h3>
            <p className="mt-1 text-[11px] text-[#64748B]">{paginator.total || 0} cancellations with a kept amount</p>
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
            Show
            <select value={limit} onChange={(e) => { setPage(1); setLimit(Number(e.target.value)); }} className="h-9 rounded-lg border border-slate-200 bg-white px-2 font-bold outline-none">
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
            entries
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] text-left font-sans">
            <thead>
              <tr className="bg-slate-50 text-[12px] font-bold text-[#64748B] border-b border-[#E5E7EB]">
                <th className="px-5 py-3">Request ID</th>
                <th className="px-5 py-3">Cancelled On</th>
                <th className="px-5 py-3">Rider</th>
                <th className="px-5 py-3">Service</th>
                <th className="px-5 py-3">Cancelled By</th>
                <th className="px-5 py-3">Reason</th>
                <th className="px-5 py-3 text-right">Kept Amount</th>
                <th className="px-5 py-3">Goes To</th>
                <th className="px-5 py-3 text-right">Refunded</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={9} className="py-16 text-center"><Loader2 className="mx-auto animate-spin text-[#0B1220]" size={32} /></td></tr>
              ) : data.results.length ? (
                data.results.map((row) => (
                  <tr key={row.id} className="text-xs text-[#0B1220] hover:bg-slate-50/70 transition-colors font-medium">
                    <td className="px-5 py-4 font-bold">{row.requestId}</td>
                    <td className="px-5 py-4 text-slate-500">{formatDate(row.cancelledAt)}</td>
                    <td className="px-5 py-4">
                      <span className="font-bold text-slate-900 block">{row.userName}</span>
                      <span className="text-[10px] text-slate-400 block mt-0.5">{row.userPhone || '--'}</span>
                    </td>
                    <td className="px-5 py-4">
                      <span className="rounded-full bg-cyan-50 px-2.5 py-0.5 text-[9px] font-bold uppercase text-cyan-700 border border-cyan-100">{row.serviceType}</span>
                    </td>
                    <td className="px-5 py-4 font-semibold text-slate-600 capitalize">{row.cancelledBy || '--'}</td>
                    <td className="px-5 py-4 text-slate-500 max-w-[200px] truncate" title={row.reason}>{row.reason || '--'}</td>
                    <td className="px-5 py-4 text-right font-bold text-emerald-600">{currency(row.amount)}</td>
                    <td className="px-5 py-4">
                      <span className={`rounded-full px-2.5 py-0.5 text-[9px] font-bold uppercase border ${row.goesTo === 'driver' ? 'bg-amber-50 text-amber-700 border-amber-100' : 'bg-violet-50 text-violet-700 border-violet-100'}`}>
                        {row.goesTo}{row.estimated ? ' *' : ''}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right font-bold text-rose-500">{currency(row.refundedToRider)}</td>
                  </tr>
                ))
              ) : (
                <tr><td colSpan={9} className="py-16 text-center text-xs font-bold text-slate-400">No cancellation earnings found.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col justify-between gap-3 border-t border-slate-100 p-4 md:flex-row md:items-center">
          <p className="text-xs font-semibold text-slate-500">
            Page {paginator.current_page || page} of {paginator.last_page || 1}
            <span className="ml-3 text-slate-400 font-normal">* estimated for cancellations recorded before destination tracking.</span>
          </p>
          <div className="flex gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage((c) => Math.max(1, c - 1))} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 disabled:opacity-40 hover:bg-slate-50 transition-colors">Previous</button>
            <button type="button" disabled={page >= (paginator.last_page || 1)} onClick={() => setPage((c) => c + 1)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 disabled:opacity-40 hover:bg-slate-50 transition-colors">Next</button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CancellationEarnings;
