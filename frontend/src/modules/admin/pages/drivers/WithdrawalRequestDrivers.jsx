import React, { useRef, useEffect, useMemo, useState } from 'react';
import ExportButton from '../../components/ExportButton';
import { ChevronRight, Eye, FileSearch, QrCode, Search } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

const BASE = () => `${globalThis.__LEGACY_BACKEND_ORIGIN__}/api/v1/admin/wallet/drivers/withdrawals`;

const formatDateTime = (value) => {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('en-IN');
};

const STATUS_TABS = [
  { key: 'pending', label: 'Pending' },
  { key: 'completed', label: 'Approved' },
  { key: 'cancelled', label: 'Rejected' },
  { key: 'all', label: 'All' },
];

const STATUS_BADGE = {
  pending: { label: 'Requested', className: 'bg-yellow-100 text-yellow-800' },
  completed: { label: 'Approved', className: 'bg-emerald-100 text-emerald-700' },
  cancelled: { label: 'Rejected', className: 'bg-rose-100 text-rose-700' },
};

const WithdrawalRequestDrivers = () => {
  const tableRef = useRef(null);
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState('');
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [paginator, setPaginator] = useState(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('pending');
  const [totals, setTotals] = useState(null);

  const fetchRows = async ({
    nextPage = page,
    nextLimit = itemsPerPage,
    nextSearch = searchTerm,
    nextStatus = status,
  } = {}) => {
    setLoading(true);
    try {
      const token = localStorage.getItem('adminToken');
      const params = new URLSearchParams({
        page: String(nextPage),
        limit: String(nextLimit),
        status: nextStatus,
      });
      if (String(nextSearch || '').trim()) {
        params.set('search', String(nextSearch).trim());
      }
      const res = await fetch(`${BASE()}?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setRows(data.data?.results || []);
        setPaginator(data.data?.paginator || null);
        setTotals(data.data?.totals || null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRows({ nextPage: 1, nextLimit: itemsPerPage, nextSearch: searchTerm });
    setPage(1);
  }, [itemsPerPage, status]);

  useEffect(() => {
    const id = setTimeout(() => {
      fetchRows({ nextPage: 1, nextLimit: itemsPerPage, nextSearch: searchTerm });
      setPage(1);
    }, 250);
    return () => clearTimeout(id);
  }, [searchTerm]);

  useEffect(() => {
    fetchRows({ nextPage: page, nextLimit: itemsPerPage, nextSearch: searchTerm });
  }, [page]);

  const totalPages = useMemo(() => Math.max(1, Number(paginator?.last_page || 1)), [paginator]);
  const safePage = useMemo(() => Math.min(Math.max(1, page), totalPages), [page, totalPages]);
  const totalEntries = useMemo(() => Number(paginator?.total || 0), [paginator]);
  const perPage = useMemo(() => Number(paginator?.per_page || itemsPerPage), [paginator, itemsPerPage]);
  const startIndex = useMemo(() => (safePage - 1) * perPage, [safePage, perPage]);
  const showingFrom = totalEntries === 0 ? 0 : startIndex + 1;
  const showingTo = totalEntries === 0 ? 0 : Math.min(startIndex + rows.length, totalEntries);

  return (
    <div className="min-h-screen bg-[#F8FAFC] p-4 lg:p-6 font-sans text-gray-900">
      <div className="mb-6">
        <div className="flex items-center gap-1.5 text-xs text-gray-400 mb-2">
          <span>Driver Wallet</span>
          <ChevronRight size={12} />
          <span className="text-gray-700">Withdrawal Request Drivers</span>
        </div>
        <div className="flex items-center justify-between">
          <h1 className="text-xl text-gray-900 font-bold">Withdrawal Request Drivers</h1>
          <ExportButton filename="driver_withdrawal_requests" tableRef={tableRef} />
        </div>
      </div>

      {totals ? (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[
            { key: 'pending', label: 'Pending', tone: 'text-yellow-700' },
            { key: 'completed', label: 'Approved (paid)', tone: 'text-emerald-700' },
            { key: 'cancelled', label: 'Rejected', tone: 'text-rose-700' },
          ].map((card) => (
            <div key={card.key} className="rounded-xl border border-gray-200 bg-white p-4">
              <p className="text-xs font-semibold text-gray-500">{card.label}</p>
              <p className={`mt-1 text-xl font-black ${card.tone}`}>Rs {Number(totals[card.key]?.amount || 0).toFixed(2)}</p>
              <p className="text-xs text-gray-400">{totals[card.key]?.count || 0} requests</p>
            </div>
          ))}
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap gap-2">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => { setStatus(tab.key); setPage(1); }}
            className={`rounded-lg border px-4 py-2 text-sm font-semibold transition-colors ${
              status === tab.key ? 'border-yellow-400 bg-yellow-400 text-black' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-gray-200">
        <div className="p-4 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <span>Show</span>
            <select
              value={itemsPerPage}
              onChange={(event) => setItemsPerPage(Number(event.target.value) || 10)}
              className="border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-800 bg-white focus:border-yellow-400 focus:ring-1 focus:ring-yellow-400 outline-none transition-colors"
            >
              {[10, 25, 50, 100].map((count) => (
                <option key={count} value={count}>
                  {count}
                </option>
              ))}
            </select>
            <span>entries</span>
          </div>

          <div className="relative w-full md:w-72">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="Search..."
              className="w-full border border-gray-200 rounded-lg pl-9 pr-3 py-2 text-sm text-gray-800 bg-white focus:border-yellow-400 focus:ring-1 focus:ring-yellow-400 outline-none transition-colors"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table ref={tableRef} className="w-full text-left">
            <thead className="bg-gray-50">
              <tr className="text-xs font-semibold text-gray-500">
                <th className="px-6 py-4">Date</th>
                <th className="px-6 py-4">Name</th>
                <th className="px-6 py-4">Driver Code</th>
                <th className="px-6 py-4">Mobile Number</th>
                <th className="px-6 py-4">Payout</th>
                <th className="px-6 py-4">Amount</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-6 py-16 text-center text-sm text-gray-400">
                    Loading...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-16 text-center">
                    <div className="flex flex-col items-center gap-3 text-gray-400">
                      <FileSearch size={44} strokeWidth={1.5} />
                      <p className="text-sm font-medium">No Data Found</p>
                    </div>
                  </td>
                </tr>
              ) : (
                rows.map((item) => (
                  <tr key={item.request_id || item.driver_id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-6 py-4 text-sm text-gray-600">
                      {formatDateTime(item.last_request_at)}
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-800">
                      {item.driver?.name || 'Unknown'}
                    </td>
                    <td className="px-6 py-4 text-sm font-medium">
                      <span className="font-mono font-bold text-[10px] uppercase tracking-wider text-black bg-yellow-400 px-2 py-0.5 rounded shadow-sm">
                        {item.driver?.driver_code || item.driver?.referralCode || (item.driver?.mobile ? `DRV${String(item.driver.mobile).slice(-4)}${String(item.driver_id || '').slice(-6).toUpperCase()}`.replace(/\W/g, '') : 'N/A')}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600">
                      {item.driver?.mobile || '-'}
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600">
                      <div className="space-y-1">
                        <div className="font-semibold text-gray-800">
                          {item.driver?.bankDetails?.accountHolderName || item.driver?.bankDetails?.upiId || item.driver?.bankDetails?.accountNumber || '-'}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                          {item.driver?.bankDetails?.accountNumber ? <span>A/C {item.driver.bankDetails.accountNumber}</span> : null}
                          {item.driver?.bankDetails?.ifsc ? <span>{item.driver.bankDetails.ifsc}</span> : null}
                          {item.driver?.bankDetails?.branchName ? <span>{item.driver.bankDetails.branchName}</span> : null}
                          {item.driver?.bankDetails?.qrCodeImage ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 font-medium text-green-700">
                              <QrCode size={12} />
                              QR
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-800">
                      Rs {Number((item.request_id ? item.amount : item.pending_amount) || 0).toFixed(2)}
                    </td>
                    <td className="px-6 py-4 text-sm">
                      {(() => {
                        const badge = STATUS_BADGE[item.status || 'pending'] || STATUS_BADGE.pending;
                        return (
                          <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${badge.className}`}>
                            {badge.label}
                          </span>
                        );
                      })()}
                      {item.processed_at ? (
                        <div className="mt-1 text-[11px] text-gray-400">{formatDateTime(item.processed_at)}</div>
                      ) : null}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          navigate(
                            `/admin/drivers/wallet/withdrawals/${item.driver_id}${
                              item.latest_request_id ? `?requestId=${item.latest_request_id}` : ''
                            }`,
                          )
                        }
                        className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition-colors shadow-sm"
                      >
                        <Eye size={16} />
                        View details
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="p-4 border-t border-gray-100 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between text-sm text-gray-500">
          <div>
            Showing {showingFrom} to {showingTo} of {totalEntries} entries
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={safePage <= 1}
              className="px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              Prev
            </button>
            <span className="px-3 py-2 bg-yellow-400 text-black shadow-sm font-bold rounded-lg text-sm">{safePage}</span>
            <button
              type="button"
              onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
              disabled={safePage >= totalPages}
              className="px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default WithdrawalRequestDrivers;
