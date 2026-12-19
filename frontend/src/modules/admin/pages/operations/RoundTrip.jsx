import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Loader2, ChevronRight, XCircle, Eye, User, Truck, RefreshCw, X } from 'lucide-react';
import { adminService } from '../../services/adminService';
import toast from 'react-hot-toast';

const STATUS_STYLES = {
  SEARCHING: 'bg-yellow-100 text-yellow-700 border border-yellow-200',
  ACCEPTED: 'bg-green-100 text-green-700 border border-green-200',
  UPCOMING: 'bg-yellow-100 text-yellow-700 border border-yellow-200',
  ONGOING: 'bg-blue-100 text-blue-700 border border-blue-200',
  ON_TRIP: 'bg-blue-100 text-blue-700 border border-blue-200',
  COMPLETED: 'bg-green-100 text-green-700 border border-green-200',
  CANCELLED: 'bg-red-100 text-red-700 border border-red-200',
};

const RETURN_STATUS_STYLES = {
  awaiting_request: 'bg-amber-100 text-amber-700 border border-amber-200',
  pending: 'bg-yellow-100 text-yellow-700 border border-yellow-200',
  dispatched: 'bg-blue-100 text-blue-700 border border-blue-200',
  completed: 'bg-green-100 text-green-700 border border-green-200',
  cancelled: 'bg-red-100 text-red-700 border border-red-200',
};

const RULE_KEYS = [
  'rt_fare_mode', 'rt_return_modes', 'rt_same_driver_first', 'rt_reminder_lead_min',
  'rt_free_cancel_window_min', 'rt_return_cancel_fee_early', 'rt_return_cancel_fee_late',
  'rt_cancel_fee_type', 'rt_cancel_fee_goes_to', 'rt_pickup_timeout_hours',
  'rt_auto_cancel_refund_pct', 'rt_driver_cancel_fee',
];

const formatDate = (dateStr) => {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const dPart = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const tPart = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
  return `${dPart} • ${tPart}`;
};

const DetailsModal = ({ request, onClose, onFullDetails }) => {
  if (!request) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <div className="bg-white w-full max-w-md shadow-2xl flex flex-col rounded-xl overflow-hidden max-h-[90vh]">
        <div className="flex items-center justify-between border-b border-gray-100 px-6 py-5">
          <h2 className="text-xl font-bold text-gray-900 tracking-tight">Round Trip Details</h2>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-900 hover:bg-gray-100 rounded-full">
            <X size={20} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] uppercase tracking-wider font-bold text-gray-400 mb-1">Request ID</p>
              <p className="text-[14px] font-bold text-gray-900 font-mono">{request.requestId || 'N/A'}</p>
            </div>
            <span className={`inline-flex items-center px-3 py-1 text-[11px] font-bold rounded-full capitalize ${STATUS_STYLES[request.tripStatus] || 'bg-gray-100 text-gray-600'}`}>
              {String(request.tripStatus || '').replace('_', ' ').toLowerCase()}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-y-6 gap-x-4 p-4 bg-gray-50 rounded-xl border border-gray-100">
            <div>
              <p className="text-[11px] uppercase tracking-wider font-bold text-gray-400 mb-1">Date & Time</p>
              <p className="text-[13px] font-bold text-gray-900">{formatDate(request.date)}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider font-bold text-gray-400 mb-1">Transport</p>
              <p className="text-[13px] font-bold text-gray-900 capitalize flex items-center gap-1">
                <Truck size={14} className="text-gray-400" />{String(request.transportType || '').toLowerCase()}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider font-bold text-gray-400 mb-1">Customer</p>
              <p className="text-[13px] font-bold text-gray-900 flex items-center gap-1">
                <User size={14} className="text-gray-400" />{request.userName || 'N/A'}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider font-bold text-gray-400 mb-1">Driver</p>
              <p className="text-[13px] font-bold text-gray-900 flex items-center gap-1">
                <User size={14} className="text-gray-400" />{request.driverName || 'N/A'}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider font-bold text-gray-400 mb-1">Payment</p>
              <p className="text-[13px] font-bold text-gray-900 capitalize">{String(request.paymentOption || 'cash').toLowerCase()}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider font-bold text-gray-400 mb-1">Fare</p>
              <p className="text-[13px] font-bold text-gray-900">{request.fare != null ? `₹${request.fare}` : '-'}</p>
            </div>
          </div>
        </div>
        <div className="border-t border-gray-100 p-5 bg-white flex justify-end gap-3">
          <button onClick={onClose} className="px-5 py-2 text-sm font-bold text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200">Close</button>
          <button onClick={onFullDetails} className="px-5 py-2 text-sm font-bold text-white bg-black rounded-lg hover:bg-gray-900 flex items-center gap-2">
            <Eye size={16} /> Full Details
          </button>
        </div>
      </div>
    </div>
  );
};

const RoundTrip = () => {
  const navigate = useNavigate();
  const [selected, setSelected] = useState(null);
  const [limit, setLimit] = useState(10);
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Master toggle
  const [enabled, setEnabled] = useState(false);
  const [toggleBusy, setToggleBusy] = useState(false);

  // Round trip rules (admin-configurable; apps read via bootstrap)
  const [rules, setRules] = useState({});
  const [rulesBusy, setRulesBusy] = useState(false);

  const unwrap = (res) => res?.data?.data || res?.data || res;

  const loadRows = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = unwrap(await adminService.getRoundTripRides({ limit, search }));
      setRows(data?.results || []);
    } catch (err) {
      setError(err?.message || 'Failed to load round trip rides');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [limit, search]);

  useEffect(() => { loadRows(); }, [loadRows]);

  useEffect(() => {
    (async () => {
      try {
        const data = unwrap(await adminService.getCustomizationSettings());
        const settings = data?.settings || data || {};
        setEnabled(String(settings.enable_outstation_round_trip) === '1');
        setRules(Object.fromEntries(RULE_KEYS.map((k) => [k, settings[k] != null ? String(settings[k]) : ''])));
      } catch {
        /* leave toggle off if settings can't be read */
      }
    })();
  }, []);

  const toggle = async () => {
    const next = !enabled;
    setToggleBusy(true);
    setEnabled(next); // optimistic
    try {
      await adminService.updateCustomizationSettings({ enable_outstation_round_trip: next ? '1' : '0' });
      toast.success(`Round trip ${next ? 'enabled' : 'disabled'} in the app`);
    } catch (err) {
      setEnabled(!next); // revert
      toast.error(err?.response?.data?.message || err?.message || 'Failed to update');
    } finally {
      setToggleBusy(false);
    }
  };

  const setRule = (k, v) => setRules((r) => ({ ...r, [k]: v }));
  const toggleReturnMode = (mode) => {
    const cur = new Set(String(rules.rt_return_modes || '').split(',').map((s) => s.trim()).filter(Boolean));
    if (cur.has(mode)) cur.delete(mode); else cur.add(mode);
    setRule('rt_return_modes', [...cur].join(','));
  };
  const saveRules = async () => {
    setRulesBusy(true);
    try {
      await adminService.updateCustomizationSettings({ ...rules });
      toast.success('Round trip rules saved');
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to save');
    } finally {
      setRulesBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col font-sans">
      <div className="px-4 py-2 md:px-6 md:pt-2 md:pb-6 space-y-3 max-w-full">

        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-white rounded-xl shadow-sm border border-gray-100">
          <div>
            <h1 className="text-lg font-bold tracking-tight text-gray-900">Round Trip</h1>
            <p className="text-xs text-gray-500 mt-0.5 font-medium">All round-trip bookings and the app-wide toggle.</p>
          </div>
          <div className="hidden md:flex items-center gap-2 text-xs font-medium text-gray-400">
            <span>Operations</span>
            <ChevronRight size={14} className="text-gray-300" />
            <span className="text-gray-600">Round Trip</span>
          </div>
        </div>

        {/* Master toggle */}
        <div className="flex items-center justify-between px-5 py-4 bg-white rounded-xl shadow-sm border border-gray-100">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-full bg-yellow-50 flex items-center justify-center">
              <RefreshCw size={18} className="text-yellow-500" />
            </div>
            <div>
              <p className="text-sm font-bold text-gray-900">Round trip in the app</p>
              <p className="text-xs text-gray-500 font-medium">
                {enabled ? 'Riders can book round trips.' : 'Round trip option is hidden in the app.'}
              </p>
            </div>
          </div>
          <button
            onClick={toggle}
            disabled={toggleBusy}
            className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors disabled:opacity-50 ${enabled ? 'bg-green-500' : 'bg-gray-300'}`}
          >
            <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${enabled ? 'translate-x-6' : 'translate-x-1'}`} />
          </button>
        </div>

        {/* Round trip rules */}
        {enabled && (
          <div className="px-5 py-4 bg-white rounded-xl shadow-sm border border-gray-100">
            <div className="flex items-center justify-between mb-3">
              <div>
                <p className="text-sm font-bold text-gray-900">Round trip rules</p>
                <p className="text-xs text-gray-500 font-medium">Fare, return options, reminder and cancellation/refund. Apps read these.</p>
              </div>
              <button onClick={saveRules} disabled={rulesBusy} className="px-4 py-2 text-xs font-bold text-white bg-black rounded-lg hover:bg-gray-900 disabled:opacity-50">
                {rulesBusy ? 'Saving...' : 'Save'}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <label className="block">
                <span className="text-[11px] uppercase tracking-wider font-bold text-gray-400">Fare split</span>
                <select value={rules.rt_fare_mode || 'split'} onChange={(e) => setRule('rt_fare_mode', e.target.value)} className="mt-1 w-full h-9 border border-gray-200 rounded-md bg-gray-50 px-2 text-sm font-medium">
                  <option value="split">2× distance, split across legs</option>
                  <option value="full_each">Full one-way per leg</option>
                </select>
              </label>
              <div className="block">
                <span className="text-[11px] uppercase tracking-wider font-bold text-gray-400">Return options</span>
                <div className="mt-1 flex flex-wrap gap-2">
                  {['wait', 'scheduled', 'on_demand'].map((m) => {
                    const on = String(rules.rt_return_modes || '').split(',').includes(m);
                    return (
                      <button key={m} type="button" onClick={() => toggleReturnMode(m)} className={`px-2.5 py-1.5 rounded-md text-[11px] font-bold border ${on ? 'bg-green-50 text-green-700 border-green-200' : 'bg-gray-50 text-gray-500 border-gray-200'}`}>
                        {m === 'on_demand' ? 'On-demand' : m.charAt(0).toUpperCase() + m.slice(1)}
                      </button>
                    );
                  })}
                </div>
              </div>
              <label className="flex items-center justify-between border border-gray-100 rounded-md px-3 h-9 self-end bg-gray-50">
                <span className="text-xs font-bold text-gray-700">Same driver first</span>
                <input type="checkbox" checked={String(rules.rt_same_driver_first) === '1'} onChange={(e) => setRule('rt_same_driver_first', e.target.checked ? '1' : '0')} />
              </label>
              {[
                ['rt_reminder_lead_min', 'Reminder (min before)'],
                ['rt_free_cancel_window_min', 'Free cancel window (min)'],
                ['rt_return_cancel_fee_early', 'Return cancel fee — early'],
                ['rt_return_cancel_fee_late', 'Return cancel fee — late'],
                ['rt_pickup_timeout_hours', 'Pick-me-up timeout (hrs)'],
                ['rt_auto_cancel_refund_pct', 'Auto-cancel refund %'],
                ['rt_driver_cancel_fee', 'Driver cancel fee'],
              ].map(([k, label]) => (
                <label key={k} className="block">
                  <span className="text-[11px] uppercase tracking-wider font-bold text-gray-400">{label}</span>
                  <input type="number" value={rules[k] ?? ''} onChange={(e) => setRule(k, e.target.value)} className="mt-1 w-full h-9 border border-gray-200 rounded-md bg-gray-50 px-2 text-sm font-medium" />
                </label>
              ))}
              <label className="block">
                <span className="text-[11px] uppercase tracking-wider font-bold text-gray-400">Cancel fee type</span>
                <select value={rules.rt_cancel_fee_type || 'percentage'} onChange={(e) => setRule('rt_cancel_fee_type', e.target.value)} className="mt-1 w-full h-9 border border-gray-200 rounded-md bg-gray-50 px-2 text-sm font-medium">
                  <option value="percentage">Percentage (%)</option>
                  <option value="flat">Flat (₹)</option>
                </select>
              </label>
              <label className="block">
                <span className="text-[11px] uppercase tracking-wider font-bold text-gray-400">Cancel fee goes to</span>
                <select value={rules.rt_cancel_fee_goes_to || 'driver'} onChange={(e) => setRule('rt_cancel_fee_goes_to', e.target.value)} className="mt-1 w-full h-9 border border-gray-200 rounded-md bg-gray-50 px-2 text-sm font-medium">
                  <option value="driver">Driver</option>
                  <option value="admin">Admin</option>
                </select>
              </label>
            </div>
          </div>
        )}

        {/* List */}
        <div className="rounded-xl border border-gray-200 bg-white shadow-sm flex flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-4 py-2.5">
            <div className="flex items-center gap-2 text-xs font-medium text-gray-500 shrink-0">
              <span>Show</span>
              <select
                value={limit}
                onChange={(e) => setLimit(Number(e.target.value))}
                className="h-8 w-14 border border-gray-200 rounded-md bg-gray-50 px-1.5 outline-none focus:ring-1 focus:ring-yellow-400 text-gray-700 font-bold text-[11px]"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
              <span>Entries</span>
            </div>
            <div className="relative w-full sm:w-48">
              <Search size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search round trips..."
                className="h-7 w-full rounded-md border border-gray-200 bg-gray-50 pl-7 pr-2 text-[10px] outline-none focus:bg-white focus:border-yellow-400 focus:ring-1 focus:ring-yellow-400 font-medium"
              />
            </div>
          </div>

          <div className="overflow-x-auto min-h-[400px]">
            <table className="w-full text-left border-collapse whitespace-nowrap">
              <thead className="sticky top-0 z-10 bg-white">
                <tr className="bg-gray-50/80 border-b border-gray-100">
                  {['Request ID', 'Date', 'User Name', 'Driver Name', 'Transport', 'Status', 'Return', 'Payment', 'Action'].map((h, i) => (
                    <th key={h} className={`px-4 py-2.5 text-[11px] font-bold text-gray-600 tracking-wide ${i === 8 ? 'text-right pr-6' : ''}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {loading ? (
                  <tr><td colSpan={9} className="py-24 text-center">
                    <Loader2 className="animate-spin text-yellow-400 mx-auto" size={32} />
                    <p className="mt-3 text-xs font-bold text-gray-400 uppercase tracking-widest">Loading...</p>
                  </td></tr>
                ) : error ? (
                  <tr><td colSpan={9} className="py-24 text-center">
                    <div className="bg-red-50 text-red-500 p-4 rounded-lg inline-block border border-red-100">
                      <XCircle size={24} className="mx-auto mb-2" />
                      <p className="text-sm font-bold">{error}</p>
                      <button onClick={loadRows} className="mt-3 px-4 py-1.5 bg-red-100 text-red-700 rounded text-xs font-bold hover:bg-red-200">Retry</button>
                    </div>
                  </td></tr>
                ) : rows.length === 0 ? (
                  <tr><td colSpan={9} className="py-24 text-center">
                    <div className="mx-auto flex flex-col items-center justify-center opacity-50">
                      <RefreshCw size={48} className="text-gray-300 mb-3" />
                      <p className="text-sm font-bold text-gray-500">No Round Trip Rides Found</p>
                    </div>
                  </td></tr>
                ) : (
                  rows.map((row) => (
                    <tr key={row.id || row.requestId} className="hover:bg-yellow-50/30 transition-colors cursor-pointer" onClick={() => setSelected(row)}>
                      <td className="px-4 py-2 text-[13px] font-bold text-gray-900 font-mono">{row.requestId || '-'}</td>
                      <td className="px-4 py-2 text-[12px] font-medium text-gray-600">{formatDate(row.date)}</td>
                      <td className="px-4 py-2 text-[13px] font-bold text-gray-800">{row.userName || '-'}</td>
                      <td className="px-4 py-2 text-[13px] font-medium text-gray-700">{row.driverName || '--'}</td>
                      <td className="px-4 py-2 text-[13px] font-bold text-gray-700 capitalize">{String(row.transportType || '').toLowerCase()}</td>
                      <td className="px-4 py-2">
                        <span className={`inline-flex items-center px-2 py-0.5 text-[10px] font-bold rounded capitalize ${STATUS_STYLES[row.tripStatus] || 'bg-gray-100 text-gray-600 border border-gray-200'}`}>
                          {row.tripStatus ? String(row.tripStatus).replace('_', ' ').toLowerCase() : 'Unknown'}
                        </span>
                      </td>
                      <td className="px-4 py-2">
                        {row.returnStatus ? (
                          <span className={`inline-flex items-center px-2 py-0.5 text-[10px] font-bold rounded capitalize ${RETURN_STATUS_STYLES[row.returnStatus] || 'bg-gray-100 text-gray-600 border border-gray-200'}`}>
                            {String(row.returnStatus).replace('_', ' ')}
                          </span>
                        ) : (
                          <span className="text-[12px] text-gray-300">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-[12px] font-medium text-gray-700 capitalize">{String(row.paymentOption || 'cash').toLowerCase()}</td>
                      <td className="px-4 py-2 text-right">
                        <button
                          onClick={(e) => { e.stopPropagation(); navigate(`/admin/rides/${row.id}`); }}
                          className="p-1.5 text-gray-400 hover:text-gray-900 hover:bg-gray-100 rounded-lg"
                          title="Full details"
                        >
                          <Eye size={16} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <DetailsModal
        request={selected}
        onClose={() => setSelected(null)}
        onFullDetails={() => selected && navigate(`/admin/rides/${selected.id}`)}
      />
    </div>
  );
};

export default RoundTrip;
