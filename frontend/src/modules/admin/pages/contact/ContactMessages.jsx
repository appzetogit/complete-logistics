import React, { useEffect, useMemo, useState, useRef } from 'react';
import { ChevronRight, Eye, Inbox, Mail, Phone, Trash2 } from 'lucide-react';
import api from '../../../../shared/api/axiosInstance';
import toast from 'react-hot-toast';
import ExportButton from '../../components/ExportButton';

const STATUS_OPTIONS = ['new', 'read', 'resolved'];

const statusClasses = (status) =>
  status === 'resolved'
    ? 'bg-emerald-50 text-emerald-600'
    : status === 'read'
    ? 'bg-blue-50 text-blue-600'
    : 'bg-amber-50 text-[#FFB300]';

const ContactMessages = () => {
  const tableRef = useRef(null);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const loadRows = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/admin/contact/messages');
      const results = res?.results || res?.data?.results || [];
      setRows(results);
    } catch (apiError) {
      setError(apiError?.message || 'Unable to load messages');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRows();
  }, []);

  const filteredRows = useMemo(() => {
    return rows.filter((row) => {
      const matchesSearch = [row.name, row.email, row.phone, row.subject, row.message].some((val) =>
        String(val || '').toLowerCase().includes(search.trim().toLowerCase())
      );
      const matchesStatus = statusFilter === 'all' || row.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [rows, search, statusFilter]);

  const openMessage = (row) => {
    setSelected(row);
    // Auto-mark a brand-new message as read on open.
    if (row.status === 'new') {
      updateStatus(row.id, 'read');
    }
  };

  const updateStatus = async (id, nextStatus) => {
    try {
      await api.patch(`/admin/contact/messages/${id}/status`, { status: nextStatus });
      if (selected?.id === id) {
        setSelected((prev) => ({ ...prev, status: nextStatus }));
      }
      await loadRows();
    } catch (apiError) {
      toast.error(apiError?.message || 'Failed to update status');
    }
  };

  const deleteMessage = async (id) => {
    if (!window.confirm('Are you sure you want to permanently delete this message?')) return;
    try {
      await api.delete(`/admin/contact/messages/${id}`);
      toast.success('Message deleted successfully');
      if (selected?.id === id) {
        setSelected(null);
      }
      await loadRows();
    } catch (apiError) {
      toast.error(apiError?.message || 'Failed to delete message');
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 p-6 lg:p-8">
      <div className="mb-6">
        <div className="mb-2 flex items-center gap-1.5 text-xs text-gray-400 font-semibold">
          <span>Support</span>
          <ChevronRight size={12} />
          <span className="text-gray-700">Contact Messages</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-xl font-bold text-gray-900 uppercase tracking-tight">Contact Messages</h1>
          <ExportButton filename="contact_messages" tableRef={tableRef} />
        </div>
      </div>

      {error ? (
        <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-600 font-medium">
          {error}
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[1fr_420px]">
        {/* Messages List */}
        <div className="rounded-2xl border border-gray-200 bg-white shadow-sm overflow-hidden h-fit">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-100 p-4">
            <div className="flex items-center gap-3">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-bold uppercase tracking-wider text-slate-700 bg-white"
              >
                <option value="all">All Statuses</option>
                {STATUS_OPTIONS.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </div>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search messages..."
              className="w-60 rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none transition-colors focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
            />
          </div>

          <div className="overflow-x-auto">
            <table ref={tableRef} className="w-full">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50">
                  <th className="px-6 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-gray-500">From</th>
                  <th className="px-6 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-gray-500">Subject</th>
                  <th className="px-6 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-gray-500">Received</th>
                  <th className="px-6 py-3.5 text-left text-xs font-bold uppercase tracking-wider text-gray-500">Status</th>
                  <th className="px-6 py-3.5 text-right text-xs font-bold uppercase tracking-wider text-gray-500">Action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-10 text-center text-sm text-gray-400 font-medium">
                      Loading messages...
                    </td>
                  </tr>
                ) : filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-10 text-center text-sm text-gray-400 font-medium">
                      No messages found.
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => (
                    <tr
                      key={row.id}
                      className={`border-b border-gray-50 last:border-b-0 hover:bg-gray-50/50 cursor-pointer ${
                        selected?.id === row.id ? 'bg-amber-50/20' : ''
                      }`}
                      onClick={() => openMessage(row)}
                    >
                      <td className="px-6 py-4">
                        <div className="font-bold text-gray-900">{row.name}</div>
                        <div className="text-xs font-medium text-gray-400 mt-0.5">{row.email || row.phone}</div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="font-semibold text-slate-800">{row.subject || '(No subject)'}</div>
                        <div className="text-xs font-medium text-gray-400 mt-0.5 line-clamp-1 max-w-xs">{row.message}</div>
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-500 font-semibold">
                        {new Date(row.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-6 py-4">
                        <span className={`rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider ${statusClasses(row.status)}`}>
                          {row.status}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openMessage(row);
                            }}
                            className="rounded-md border border-gray-200 p-2 text-gray-500 hover:bg-gray-50"
                            title="View Details"
                          >
                            <Eye size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteMessage(row.id);
                            }}
                            className="rounded-md border border-red-100 p-2 text-red-500 hover:bg-red-50"
                            title="Delete Message"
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

        {/* Selected Message Details Panel */}
        <div>
          <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm sticky top-24">
            {selected ? (
              <div>
                <div className="mb-5 border-b border-gray-100 pb-4">
                  <span className={`inline-block rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider mb-2 ${statusClasses(selected.status)}`}>
                    {selected.status}
                  </span>
                  <h3 className="text-lg font-bold text-gray-900 leading-tight">{selected.subject || '(No subject)'}</h3>
                  <p className="text-xs font-semibold text-gray-400 mt-1">From: {selected.name}</p>
                </div>

                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4 text-xs">
                    <div>
                      <span className="block font-bold text-gray-400 uppercase tracking-wider mb-1">Email</span>
                      {selected.email ? (
                        <a href={`mailto:${selected.email}`} className="font-semibold text-indigo-600 hover:underline flex items-center gap-1">
                          <Mail size={12} />
                          {selected.email}
                        </a>
                      ) : (
                        <span className="text-gray-400">—</span>
                      )}
                    </div>
                    <div>
                      <span className="block font-bold text-gray-400 uppercase tracking-wider mb-1">Phone</span>
                      {selected.phone ? (
                        <a href={`tel:${selected.phone}`} className="font-semibold text-slate-800 hover:underline flex items-center gap-1">
                          <Phone size={12} />
                          {selected.phone}
                        </a>
                      ) : (
                        <span className="text-gray-400">—</span>
                      )}
                    </div>
                  </div>

                  <div className="border-t border-gray-50 pt-3 text-xs">
                    <span className="block font-bold text-gray-400 uppercase tracking-wider mb-1">Received</span>
                    <span className="font-semibold text-gray-500">{new Date(selected.createdAt).toLocaleString()}</span>
                  </div>

                  <div className="border-t border-gray-50 pt-3 text-xs">
                    <span className="block font-bold text-gray-400 uppercase tracking-wider mb-1.5">Message</span>
                    <div className="bg-gray-50 p-4 rounded-xl border border-gray-100 text-gray-600 leading-relaxed whitespace-pre-line max-h-60 overflow-y-auto">
                      {selected.message}
                    </div>
                  </div>

                  <div className="border-t border-gray-100 pt-4 mt-6">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-2.5">
                      Update Status
                    </span>
                    <div className="grid grid-cols-3 gap-2">
                      {STATUS_OPTIONS.map((status) => (
                        <button
                          key={status}
                          type="button"
                          onClick={() => updateStatus(selected.id, status)}
                          className={`py-2 text-[10px] font-bold uppercase tracking-wider rounded-lg border transition-all ${
                            selected.status === status
                              ? status === 'resolved'
                                ? 'bg-emerald-500 border-emerald-500 text-white shadow-md shadow-emerald-500/10'
                                : status === 'read'
                                ? 'bg-blue-500 border-blue-500 text-white shadow-md shadow-blue-500/10'
                                : 'bg-[#FFB300] border-[#FFB300] text-white shadow-md shadow-amber-500/10'
                              : 'border-gray-200 hover:border-slate-800 text-gray-600'
                          }`}
                        >
                          {status}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="border-t border-red-100 pt-4 mt-6">
                    <button
                      type="button"
                      onClick={() => deleteMessage(selected.id)}
                      className="w-full py-2.5 text-xs font-bold uppercase tracking-wider rounded-lg border border-red-200 hover:bg-red-50 text-red-600 flex items-center justify-center gap-1.5 transition-all"
                    >
                      <Trash2 size={14} />
                      <span>Delete Message</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-center py-12">
                <Inbox size={36} className="mx-auto text-gray-300 mb-3" />
                <p className="text-sm font-semibold text-gray-500">
                  Select a message from the table to read it and update its status.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ContactMessages;
