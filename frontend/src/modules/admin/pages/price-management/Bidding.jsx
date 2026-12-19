import React, { useEffect, useMemo, useState } from 'react';
import { TrendingUp, Save, Loader2, Search } from 'lucide-react';
import api from '../../../../shared/api/axiosInstance';

// Bidding is stored on the vehicle type's `dispatch_type` (normal | bidding | both).
// This screen is a convenience toggle over that field for RIDE vehicles only:
// ON  -> 'both' (vehicle still takes normal rides AND allows the rider fare-bump),
// OFF -> 'normal'. Delivery-only vehicles are excluded.
const unwrap = (response) => response?.data?.data || response?.data || response;
const RIDE_TRANSPORT = new Set(['taxi', 'both']);
const isBiddingOn = (dt) => ['bidding', 'both'].includes(String(dt || '').toLowerCase());

const toList = (payload) =>
  Array.isArray(payload?.results)
    ? payload.results
    : Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload)
        ? payload
        : [];

export default function Bidding() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [vehicles, setVehicles] = useState([]);
  const [enabled, setEnabled] = useState({});
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      setLoading(true);
      try {
        const res = await api.get('/admin/types/vehicle-types');
        const list = toList(unwrap(res))
          .filter((v) => RIDE_TRANSPORT.has(String(v.transport_type || '').toLowerCase()))
          .map((v) => ({
            id: String(v.id || v._id),
            name: v.name || 'Vehicle',
            image: v.image || '',
            dispatch_type: v.dispatch_type || 'normal',
          }));
        if (!mounted) return;
        setVehicles(list);
        setEnabled(Object.fromEntries(list.map((v) => [v.id, isBiddingOn(v.dispatch_type)])));
      } catch {
        if (mounted) setMsg({ type: 'error', text: 'Could not load vehicles' });
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const changed = useMemo(
    () => vehicles.filter((v) => !!enabled[v.id] !== isBiddingOn(v.dispatch_type)),
    [vehicles, enabled],
  );

  const save = async () => {
    if (!changed.length || saving) return;
    setSaving(true);
    setMsg(null);
    try {
      for (const v of changed) {
        // Partial update — the existing vehicle-type PATCH accepts a single field.
        await api.patch(`/admin/types/vehicle-types/${v.id}`, {
          dispatch_type: enabled[v.id] ? 'both' : 'normal',
        });
      }
      setVehicles((prev) =>
        prev.map((v) =>
          !!enabled[v.id] !== isBiddingOn(v.dispatch_type)
            ? { ...v, dispatch_type: enabled[v.id] ? 'both' : 'normal' }
            : v,
        ),
      );
      setMsg({ type: 'success', text: `Saved — bidding updated on ${changed.length} vehicle(s).` });
    } catch {
      setMsg({ type: 'error', text: 'Save failed. Some vehicles may not have updated.' });
    } finally {
      setSaving(false);
    }
  };

  const filtered = vehicles.filter((v) =>
    v.name.toLowerCase().includes(q.trim().toLowerCase()),
  );
  const onCount = vehicles.filter((v) => enabled[v.id]).length;

  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-6">
      <div className="mb-5 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-yellow-100 text-yellow-700">
          <TrendingUp size={22} />
        </div>
        <div>
          <h1 className="text-lg font-bold text-slate-800">Bidding</h1>
          <p className="text-sm text-slate-500">
            Pick which ride vehicles let riders add fare for faster acceptance. Others stay fixed-fare.
          </p>
        </div>
      </div>

      {msg && (
        <div
          className={`mb-4 rounded-xl px-4 py-3 text-sm font-medium ${
            msg.type === 'success' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="mb-4 flex items-center gap-3">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search vehicle"
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-yellow-400 focus:ring-2 focus:ring-yellow-100"
          />
        </div>
        <span className="whitespace-nowrap text-sm text-slate-500">{onCount} on</span>
      </div>

      {loading ? (
        <div className="flex justify-center py-16 text-slate-400">
          <Loader2 className="animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 py-12 text-center text-sm text-slate-400">
          No ride vehicles found
        </div>
      ) : (
        <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {filtered.map((v) => {
            const on = !!enabled[v.id];
            return (
              <div key={v.id} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50">
                <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-lg bg-slate-100">
                  {v.image ? (
                    <img src={v.image} alt="" className="h-full w-full object-contain" />
                  ) : (
                    <TrendingUp size={16} className="text-slate-400" />
                  )}
                </div>
                <span className="flex-1 text-sm font-semibold text-slate-800">{v.name}</span>
                <button
                  type="button"
                  onClick={() => setEnabled((p) => ({ ...p, [v.id]: !on }))}
                  aria-pressed={on}
                  className={`relative h-6 w-11 rounded-full transition-colors ${
                    on ? 'bg-yellow-400' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                      on ? 'left-[22px]' : 'left-0.5'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-6 flex items-center justify-end gap-3">
        {changed.length > 0 && (
          <span className="text-sm text-slate-500">{changed.length} change(s)</span>
        )}
        <button
          onClick={save}
          disabled={saving || changed.length === 0}
          className="inline-flex items-center gap-2 rounded-xl bg-yellow-400 px-5 py-2.5 text-sm font-bold text-slate-900 transition disabled:opacity-50"
        >
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          Save changes
        </button>
      </div>
    </div>
  );
}
