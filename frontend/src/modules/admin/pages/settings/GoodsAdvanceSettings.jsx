import React, { useState, useEffect } from 'react';
import { ChevronRight, Save, Loader2 } from 'lucide-react';
import api from '../../../../shared/api/axiosInstance';
import toast from 'react-hot-toast';

const ADVANCE_KEYS = [
  'goods_advance_percent',
  'goods_advance_allow_full',
  'goods_advance_vehicle_type_ids',
  'goods_advance_refund_to',
  'goods_advance_cancel_keep_percent',
];

const InputField = ({ label, name, value, onChange, type = 'text' }) => (
  <div className="space-y-1.5 w-full">
    <label className="text-sm font-medium text-gray-700 block ml-0.5">{label}</label>
    <input
      type={type}
      name={name}
      value={value || ''}
      onChange={(e) => onChange(name, e.target.value)}
      className="w-full bg-white border border-gray-200 rounded-lg py-2.5 px-4 text-sm text-gray-900 focus:border-yellow-400 focus:ring-1 focus:ring-yellow-400 transition-all outline-none shadow-sm"
    />
  </div>
);

const SelectField = ({ label, value, fallback, onChange, options }) => (
  <div className="space-y-1.5">
    <label className="text-sm font-medium text-gray-700 block ml-0.5">{label}</label>
    <select
      value={value ?? fallback}
      onChange={(e) => onChange(e.target.value)}
      className="w-full bg-white border border-gray-200 rounded-lg py-2.5 px-4 text-sm text-gray-900 focus:border-yellow-400 focus:ring-1 focus:ring-yellow-400 transition-all outline-none shadow-sm"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  </div>
);

const GoodsAdvanceSettings = () => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState({});
  const [goodsVehicles, setGoodsVehicles] = useState([]);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const [settingsRes, vehiclesRes] = await Promise.all([
          api.get('/admin/general-settings/transport-ride'),
          api.get('/admin/types/vehicle-types/list').catch(() => ({})),
        ]);
        setSettings(settingsRes.data?.settings || settingsRes.settings || {});

        const payload = vehiclesRes?.data?.data || vehiclesRes?.data || vehiclesRes || {};
        const list = Array.isArray(payload?.results) ? payload.results : Array.isArray(payload) ? payload : [];
        setGoodsVehicles(
          list
            .filter((v) => ['delivery', 'both'].includes(String(v.transport_type || '').trim().toLowerCase()))
            .map((v) => ({ id: String(v._id || v.id || ''), name: v.name || v.vehicle_type || '' }))
            .filter((v) => v.id && v.name),
        );
      } catch (err) {
        console.error('Fetch error:', err);
        toast.error('Failed to load goods advance settings');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const handleChange = (name, value) => setSettings((prev) => ({ ...prev, [name]: value }));

  const selectedVehicles = String(settings.goods_advance_vehicle_type_ids || '')
    .split(',').map((s) => s.trim()).filter(Boolean);

  const toggleVehicle = (id) => {
    const set = new Set(selectedVehicles);
    if (set.has(id)) set.delete(id); else set.add(id);
    handleChange('goods_advance_vehicle_type_ids', Array.from(set).join(','));
  };

  const appliedVehicles = goodsVehicles.filter((v) => selectedVehicles.includes(v.id));
  const notAppliedVehicles = goodsVehicles.filter((v) => !selectedVehicles.includes(v.id));

  const handleUpdate = async () => {
    try {
      setSaving(true);
      const payload = ADVANCE_KEYS.reduce((acc, key) => {
        if (settings[key] !== undefined) acc[key] = settings[key];
        return acc;
      }, {});
      await api.patch('/admin/general-settings/transport-ride', { settings: payload });
      toast.success('Goods advance settings updated successfully!');
    } catch (err) {
      console.error('Update error:', err);
      toast.error(err?.message || 'Failed to save changes');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="w-10 h-10 text-yellow-500 animate-spin" />
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-widest">Loading Settings...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 p-4 sm:p-6 lg:p-8 font-sans pb-32">
      <div className="max-w-4xl mx-auto space-y-6 animate-in fade-in duration-700">

        <div className="mb-6 flex items-center justify-end gap-1.5 text-xs font-medium text-gray-500">
          <span>Settings</span>
          <ChevronRight size={14} />
          <span className="text-gray-900">Goods Advance Payment</span>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-100 flex items-center gap-3 bg-gray-50/30">
            <div className="w-1 h-5 bg-yellow-400 rounded-full"></div>
            <h3 className="text-[13px] font-bold text-gray-700 uppercase tracking-tight">Goods Advance Payment</h3>
          </div>

          <div className="p-6 pb-8">
            <div className="mb-8 rounded-xl border border-gray-200 bg-gray-50/50 px-5 py-4">
              <p className="text-sm font-semibold text-gray-900">Advance payment for goods (parcel) bookings is managed from one place here.</p>
              <p className="mt-1 text-sm text-gray-500">Set how much is taken up front and which goods vehicles it applies to.</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <InputField
                label="Goods Advance % (0 = no advance)"
                name="goods_advance_percent"
                value={settings.goods_advance_percent ?? '20'}
                onChange={handleChange}
                type="number"
              />

              <SelectField
                label="Allow Rider To Pay The Full Fare Up Front"
                value={settings.goods_advance_allow_full}
                fallback="true"
                onChange={(v) => handleChange('goods_advance_allow_full', v)}
                options={[{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }]}
              />

              <SelectField
                label="Goods Advance Refund Goes To"
                value={settings.goods_advance_refund_to}
                fallback="refund_wallet"
                onChange={(v) => handleChange('goods_advance_refund_to', v)}
                options={[
                  { value: 'wallet', label: 'Rider wallet (spendable)' },
                  { value: 'refund_wallet', label: 'Refund wallet (rider moves it)' },
                  { value: 'source', label: 'Back to the original payment' },
                ]}
              />

              <InputField
                label="Goods Advance Kept When Rider Cancels (% of fare, 0 = refund all)"
                name="goods_advance_cancel_keep_percent"
                value={settings.goods_advance_cancel_keep_percent ?? '15'}
                onChange={handleChange}
                type="number"
              />

              <div className="space-y-2 sm:col-span-2">
                <label className="text-sm font-medium text-gray-700 block ml-0.5">Goods Vehicles — Advance Apply / Not Apply</label>
                <p className="text-xs text-gray-400 ml-0.5">Click a vehicle to move it between the two boxes. If "Advance Applies" is empty, no goods booking takes an advance.</p>
                {goodsVehicles.length === 0 ? (
                  <span className="text-sm text-gray-400">No goods vehicles found</span>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                    {/* Advance applies */}
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
                      <div className="flex items-center gap-2 mb-3">
                        <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                        <h4 className="text-xs font-bold text-emerald-700 uppercase tracking-tight">Advance Applies ({appliedVehicles.length})</h4>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {appliedVehicles.length === 0 ? (
                          <span className="text-xs text-gray-400">None — advance is OFF for all goods bookings.</span>
                        ) : (
                          appliedVehicles.map((v) => (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() => toggleVehicle(v.id)}
                              className="px-3 py-1.5 rounded-lg border border-emerald-400 bg-emerald-400 text-white text-sm font-medium transition-all"
                            >
                              {v.name} ✕
                            </button>
                          ))
                        )}
                      </div>
                    </div>

                    {/* No advance */}
                    <div className="rounded-xl border border-gray-200 bg-gray-50/40 p-4">
                      <div className="flex items-center gap-2 mb-3">
                        <span className="w-2 h-2 rounded-full bg-gray-400"></span>
                        <h4 className="text-xs font-bold text-gray-600 uppercase tracking-tight">No Advance ({notAppliedVehicles.length})</h4>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {notAppliedVehicles.length === 0 ? (
                          <span className="text-xs text-gray-400">All goods vehicles take an advance.</span>
                        ) : (
                          notAppliedVehicles.map((v) => (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() => toggleVehicle(v.id)}
                              className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 text-sm transition-all hover:border-emerald-300"
                            >
                              + {v.name}
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-6 py-4 flex justify-end z-10">
          <button
            onClick={handleUpdate}
            disabled={saving}
            className="inline-flex items-center gap-2 bg-yellow-400 hover:bg-yellow-500 disabled:opacity-60 text-gray-900 font-semibold text-sm px-6 py-2.5 rounded-lg shadow-sm transition-all"
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default GoodsAdvanceSettings;
