import React, { useEffect, useState } from 'react';
import { Loader2, Search, ChevronRight } from 'lucide-react';
import toast from 'react-hot-toast';
import { adminService } from '../../services/adminService';
import ExportButton, { fetchAllPages } from '../../components/ExportButton';

// Referral payout ledger: who got how much, who referred whom, when, and whether it was paid.

const STATUS_OPTIONS = [
  { key: 'all', label: 'All status' },
  { key: 'credited', label: 'Credited' },
  { key: 'pending', label: 'Pending' },
  { key: 'failed', label: 'Failed' },
];
const TYPE_OPTIONS = [
  { key: 'all', label: 'Users & drivers' },
  { key: 'user', label: 'Users' },
  { key: 'driver', label: 'Drivers' },
];
const PERIOD_OPTIONS = [
  { key: 'all', label: 'All time' },
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
];

const STATUS_STYLES = {
  credited: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  processing: 'bg-amber-50 text-amber-700 border-amber-200',
  failed: 'bg-rose-50 text-rose-700 border-rose-200',
};

const money = (value) => `₹${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const formatDate = (value) => (value ? new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const personLine = (person) => [person?.phone, person?.referralCode, person?.type].filter(Boolean).join(' · ');

const EXPORT_COLUMNS = [
  { label: 'Date', value: (row) => (row.createdAt ? new Date(row.createdAt).toLocaleString('en-IN') : '') },
  { label: 'Paid To', value: (row) => row.payee?.name || '' },
  { label: 'Paid To Phone', value: (row) => row.payee?.phone || '' },
  { label: 'Paid To Type', value: (row) => row.payee?.type || row.payeeType || '' },
  { label: 'Paid To Code', value: (row) => row.payee?.referralCode || '' },
  { label: 'Amount', value: (row) => Number(row.amount || 0) },
  { label: 'Status', value: (row) => row.status || '' },
  { label: 'Credited At', value: (row) => (row.creditedAt ? new Date(row.creditedAt).toLocaleString('en-IN') : '') },
  { label: 'Referrer', value: (row) => row.referrer?.name || '' },
  { label: 'Referrer Phone', value: (row) => row.referrer?.phone || '' },
  { label: 'Referrer Code', value: (row) => row.referrer?.referralCode || '' },
  { label: 'Referred', value: (row) => row.referred?.name || '' },
  { label: 'Referred Phone', value: (row) => row.referred?.phone || '' },
  { label: 'Referred Code', value: (row) => row.referred?.referralCode || '' },
  { label: 'Reason', value: (row) => row.title || '' },
];

const FilterButtons = ({ options, value, onChange }) => (
  <div className="flex flex-wrap gap-1">
    {options.map((option) => (
      <button
        key={option.key}
        type="button"
        onClick={() => onChange(option.key)}
        className={`px-2.5 py-1 rounded-md text-xs font-semibold border ${
          value === option.key ? 'bg-yellow-400 border-yellow-400 text-black' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
        }`}
      >
        {option.label}
      </button>
    ))}
  </div>
);

const SummaryCard = ({ label, amount, count, tone }) => (
  <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
    <p className="text-xs font-bold uppercase tracking-wider text-gray-500">{label}</p>
    <p className={`mt-1 text-xl font-black ${tone}`}>{money(amount)}</p>
    <p className="text-xs text-gray-400">{count} transactions</p>
  </div>
);

const ReferralTransactions = () => {
  const [searchTerm, setSearchTerm] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [payeeType, setPayeeType] = useState('all');
  const [period, setPeriod] = useState('all');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [data, setData] = useState({ summary: {}, results: [], paginator: { current_page: 1, last_page: 1, total: 0 } });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(searchTerm.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

  const filters = { search: query, status, payeeType, period };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    adminService.listReferralTransactions({ ...filters, page, limit })
      .then((res) => {
        if (!cancelled) setData(res?.data || { summary: {}, results: [], paginator: { current_page: 1, last_page: 1, total: 0 } });
      })
      .catch(() => { if (!cancelled) toast.error('Failed to load referral transactions'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, status, payeeType, period, page, limit]);

  const changeFilter = (setter) => (value) => {
    setter(value);
    setPage(1);
  };

  const summary = data.summary || {};
  const paginator = data.paginator || { current_page: 1, last_page: 1, total: 0 };

  return (
    <div className="space-y-4 p-4 bg-[#F8FAFC] min-h-screen font-sans text-gray-900">
      <div>
        <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-gray-500">
          <span>Referral Management</span>
          <ChevronRight size={12} />
          <span className="text-gray-700">Referral Transactions</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-lg font-bold text-gray-900">Referral Transactions</h1>
          <ExportButton
            filename={query ? `referral_transactions_${query}` : 'referral_transactions_all'}
            getRows={() => fetchAllPages(
              (nextPage, pageLimit) => adminService.listReferralTransactions({ ...filters, page: nextPage, limit: pageLimit }),
              (res) => ({ results: res?.data?.results || [], lastPage: res?.data?.paginator?.last_page }),
              { limit: 200 },
            )}
            columns={EXPORT_COLUMNS}
          />
        </div>
        <p className="mt-1 text-xs text-gray-500">Every referral reward: who was paid, how much, and for which referral.</p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard label="Total" amount={summary.totalAmount} count={summary.totalCount || 0} tone="text-gray-900" />
        <SummaryCard label="Credited" amount={summary.creditedAmount} count={summary.creditedCount || 0} tone="text-emerald-600" />
        <SummaryCard label="Pending" amount={summary.pendingAmount} count={summary.pendingCount || 0} tone="text-amber-500" />
        <SummaryCard label="Failed" amount={summary.failedAmount} count={summary.failedCount || 0} tone="text-rose-500" />
      </div>

      <div className="bg-white rounded-xl border border-gray-100 shadow-sm">
        <div className="flex flex-wrap items-center gap-3 p-4 border-b border-gray-100">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Name, phone or referral code"
              className="w-64 rounded-lg border border-gray-200 bg-white py-1.5 pl-8 pr-3 text-sm outline-none focus:border-yellow-400"
            />
          </div>
          <FilterButtons options={STATUS_OPTIONS} value={status} onChange={changeFilter(setStatus)} />
          <FilterButtons options={TYPE_OPTIONS} value={payeeType} onChange={changeFilter(setPayeeType)} />
          <FilterButtons options={PERIOD_OPTIONS} value={period} onChange={changeFilter(setPeriod)} />
          <div className="ml-auto flex items-center gap-2 text-xs text-gray-500">
            Show
            <select
              value={limit}
              onChange={(e) => { setLimit(Number(e.target.value)); setPage(1); }}
              className="rounded-md border border-gray-200 px-2 py-1 text-xs"
            >
              {[20, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-gray-500">
              <Loader2 className="animate-spin text-yellow-500" size={18} /> Loading...
            </div>
          ) : data.results.length === 0 ? (
            <p className="py-12 text-center text-sm text-gray-500">
              {query ? `No referral transactions found for "${query}".` : 'No referral transactions yet.'}
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-4 py-2 font-semibold">Date</th>
                  <th className="px-4 py-2 font-semibold">Paid to</th>
                  <th className="px-4 py-2 font-semibold text-right">Amount</th>
                  <th className="px-4 py-2 font-semibold">Status</th>
                  <th className="px-4 py-2 font-semibold">Referrer</th>
                  <th className="px-4 py-2 font-semibold">Referred</th>
                  <th className="px-4 py-2 font-semibold">Reason</th>
                </tr>
              </thead>
              <tbody>
                {data.results.map((row) => (
                  <tr key={row.id} className="border-t border-gray-100 align-top">
                    <td className="px-4 py-2.5 whitespace-nowrap text-gray-700">{formatDate(row.createdAt)}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-gray-900">{row.payee?.name || 'Unnamed'}</div>
                      <div className="text-xs text-gray-500">{personLine(row.payee)}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold text-gray-900">{money(row.amount)}</td>
                    <td className="px-4 py-2.5">
                      <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize ${STATUS_STYLES[row.status] || 'bg-gray-50 text-gray-600 border-gray-200'}`}>
                        {row.status || '-'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-gray-900">{row.referrer?.name || '-'}</div>
                      <div className="text-xs text-gray-500">{personLine(row.referrer)}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-gray-900">{row.referred?.name || '-'}</div>
                      <div className="text-xs text-gray-500">{personLine(row.referred)}</div>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-gray-600 max-w-xs">{row.title || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 text-xs text-gray-500">
          <span>Page {paginator.current_page} of {paginator.last_page} · {paginator.total} transactions</span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              className="rounded-md border border-gray-200 px-3 py-1 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= paginator.last_page}
              onClick={() => setPage((current) => current + 1)}
              className="rounded-md border border-gray-200 px-3 py-1 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ReferralTransactions;
