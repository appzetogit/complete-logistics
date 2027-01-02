import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Eye, Mail, MapPin, Phone, RefreshCw, Trash2, UserSearch } from 'lucide-react';
import api from '../../../../shared/api/axiosInstance';
import toast from 'react-hot-toast';
import ExportButton from '../../components/ExportButton';

const STATUS_STYLES = {
  new: 'bg-amber-50 text-amber-700',
  contacted: 'bg-blue-50 text-blue-700',
  confirmed: 'bg-emerald-50 text-emerald-700',
  closed: 'bg-slate-100 text-slate-700',
};
const STATUS_OPTIONS = Object.keys(STATUS_STYLES);
const ENDPOINT = '/admin/driver-hire/enquiries';

const placeOf = (row) => [row.city, row.state].filter(Boolean).join(', ');

// startDate is a plain YYYY-MM-DD day; read it as local time so it never shows the day before
const dayOf = (value) => new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const EXPORT_COLUMNS = [
  { label: 'Reference', value: (row) => row.reference },
  { label: 'Name', value: (row) => row.name },
  { label: 'Phone', value: (row) => row.phone },
  { label: 'Email', value: (row) => row.email },
  { label: 'City', value: (row) => row.city },
  { label: 'State', value: (row) => row.state },
  { label: 'Hire type', value: (row) => row.hireType },
  { label: 'Vehicle', value: (row) => row.vehicle },
  { label: 'Drivers needed', value: (row) => row.drivers },
  { label: 'Start date', value: (row) => row.startDate },
  { label: 'Message', value: (row) => row.message },
  { label: 'Status', value: (row) => row.status },
  { label: 'Received', value: (row) => new Date(row.createdAt).toLocaleString() },
];

const StatusBadge = ({ status }) => (
  <span className={`inline-block rounded-full px-3 py-1 text-xs font-bold capitalize ${STATUS_STYLES[status] || ''}`}>
    {status}
  </span>
);

const DriverEnquiries = () => {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const loadRows = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get(ENDPOINT);
      setRows(res?.results || res?.data?.results || []);
    } catch (apiError) {
      setError(apiError?.message || 'Unable to load driver enquiries');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRows();
  }, []);

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      const haystack = [row.reference, row.name, row.phone, row.email, placeOf(row), row.hireType, row.vehicle];
      return haystack.some((value) => String(value || '').toLowerCase().includes(term));
    });
  }, [rows, search, statusFilter]);

  const selected = rows.find((row) => row.id === selectedId) || null;

  const updateStatus = async (id, status) => {
    try {
      await api.patch(`${ENDPOINT}/${id}/status`, { status });
      setRows((current) => current.map((row) => (row.id === id ? { ...row, status } : row)));
      toast.success(`Marked as ${status}`);
    } catch (apiError) {
      toast.error(apiError?.message || 'Failed to update status');
    }
  };

  const deleteEnquiry = async (id) => {
    if (!window.confirm('Permanently delete this driver enquiry?')) return;
    try {
      await api.delete(`${ENDPOINT}/${id}`);
      setRows((current) => current.filter((row) => row.id !== id));
      toast.success('Enquiry deleted');
    } catch (apiError) {
      toast.error(apiError?.message || 'Failed to delete enquiry');
    }
  };

  const headCell = 'px-3 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-gray-500';

  return (
    <div className="min-h-screen bg-gray-50 p-6 lg:p-8">
      <div className="mb-6">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-gray-500">
          <span>Management</span>
          <ChevronRight size={12} />
          <span className="text-gray-700">Driver Enquiries</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-xl font-bold uppercase tracking-tight text-gray-900">Driver Enquiries</h1>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadRows}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              Refresh
            </button>
            <ExportButton filename="driver_enquiries" getRows={async () => filteredRows} columns={EXPORT_COLUMNS} />
          </div>
        </div>
      </div>

      {error ? (
        <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{error}</div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="h-fit overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-100 p-4">
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold capitalize text-slate-700"
            >
              <option value="all">All statuses</option>
              {STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>{status}</option>
              ))}
            </select>
            <input
              aria-label="Search enquiries"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name, phone, city..."
              className="w-64 rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50">
                  <th className={headCell}>Customer</th>
                  <th className={headCell}>Location</th>
                  <th className={headCell}>Driver needed</th>
                  <th className={headCell}>Starts</th>
                  <th className={headCell}>Status</th>
                  <th className={`${headCell} text-right`}>Action</th>
                </tr>
              </thead>
              <tbody>
                {loading || filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-10 text-center text-sm font-medium text-gray-500">
                      {loading ? 'Loading enquiries...' : rows.length ? 'No enquiries match your search.' : 'No driver enquiries yet.'}
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => setSelectedId(row.id)}
                      className={`cursor-pointer border-b border-gray-50 last:border-b-0 hover:bg-gray-50 ${selectedId === row.id ? 'bg-amber-50/50' : ''}`}
                    >
                      <td className="px-3 py-4">
                        <div className="font-bold text-gray-900">{row.name}</div>
                        <div className="mt-0.5 text-xs font-medium text-gray-500">{row.phone}</div>
                      </td>
                      <td className="px-3 py-4">
                        <div className="text-sm font-semibold text-gray-700">{row.city}</div>
                        <div className="mt-0.5 text-xs font-medium text-gray-500">{row.state}</div>
                      </td>
                      <td className="px-3 py-4">
                        <div className="text-sm font-semibold text-gray-700">{row.hireType}</div>
                        <div className="mt-0.5 text-xs font-medium text-gray-500">{row.drivers} for {row.vehicle}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-4 text-sm font-semibold text-gray-600">{dayOf(row.startDate)}</td>
                      <td className="px-3 py-4"><StatusBadge status={row.status} /></td>
                      <td className="px-3 py-4">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            aria-label={`View enquiry from ${row.name}`}
                            onClick={(event) => { event.stopPropagation(); setSelectedId(row.id); }}
                            className="rounded-md border border-gray-200 p-2 text-gray-600 hover:bg-gray-50"
                          >
                            <Eye size={14} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete enquiry from ${row.name}`}
                            onClick={(event) => { event.stopPropagation(); deleteEnquiry(row.id); }}
                            className="rounded-md border border-red-100 p-2 text-red-600 hover:bg-red-50"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="sticky top-24 h-fit rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
          {selected ? (
            <div className="space-y-5 text-sm">
              <div className="border-b border-gray-100 pb-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-lg font-bold text-gray-900">{selected.name}</h2>
                  <StatusBadge status={selected.status} />
                </div>
                <p className="mt-1 text-xs font-semibold text-gray-500">
                  Reference {selected.reference}, received {new Date(selected.createdAt).toLocaleString()}
                </p>
              </div>

              <div className="space-y-2 font-semibold text-slate-800">
                <p className="flex items-center gap-2"><MapPin size={14} className="shrink-0 text-gray-400" />{placeOf(selected)}</p>
                <a href={`tel:${selected.phone}`} className="flex items-center gap-2 hover:underline">
                  <Phone size={14} className="shrink-0 text-gray-400" />{selected.phone}
                </a>
                {selected.email ? (
                  <a href={`mailto:${selected.email}`} className="flex items-center gap-2 break-all text-indigo-600 hover:underline">
                    <Mail size={14} className="shrink-0 text-gray-400" />{selected.email}
                  </a>
                ) : null}
              </div>

              <div>
                <h3 className="mb-2 font-bold text-gray-900">Driver needed</h3>
                <dl className="divide-y divide-gray-100 rounded-xl border border-gray-100">
                  {[
                    ['Hire type', selected.hireType],
                    ['Vehicle', selected.vehicle],
                    ['Number of drivers', selected.drivers],
                    ['Start date', dayOf(selected.startDate)],
                  ].map(([label, value]) => (
                    <div key={label} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <dt className="text-gray-500">{label}</dt>
                      <dd className="font-semibold text-slate-800">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>

              <div>
                <h3 className="mb-2 font-bold text-gray-900">Message</h3>
                <p className="max-h-48 overflow-y-auto whitespace-pre-line break-words rounded-xl bg-gray-50 p-4 leading-relaxed text-gray-700">
                  {selected.message || 'No message.'}
                </p>
              </div>

              <div className="border-t border-gray-100 pt-4">
                <h3 className="mb-2 font-bold text-gray-900">Status</h3>
                <div className="grid grid-cols-2 gap-2">
                  {STATUS_OPTIONS.map((status) => (
                    <button
                      key={status}
                      type="button"
                      aria-pressed={selected.status === status}
                      onClick={() => updateStatus(selected.id, status)}
                      className={`rounded-lg border py-2 text-sm font-bold capitalize ${
                        selected.status === status ? 'border-slate-900 bg-slate-900 text-white' : 'border-gray-200 text-gray-700 hover:border-slate-900'
                      }`}
                    >
                      {status}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="py-12 text-center">
              <UserSearch size={36} className="mx-auto mb-3 text-gray-300" />
              <p className="text-sm font-semibold text-gray-500">Select an enquiry to see the details and update its status.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default DriverEnquiries;
