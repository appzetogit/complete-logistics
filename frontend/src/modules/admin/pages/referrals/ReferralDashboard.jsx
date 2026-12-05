import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { 
  Users, 
  ArrowUpRight, 
  ChevronRight,
  UserCheck,
  Zap,
  IndianRupee,
  Loader2,
  Search
} from 'lucide-react';
import { adminService } from '../../services/adminService';
import ExportButton from '../../components/ExportButton';
import toast from 'react-hot-toast';
import { useSettings } from '../../../../shared/context/SettingsContext';

const StatCard = ({ title, value, change, icon: Icon, onClick }) => (
  <div
    onClick={onClick}
    role={onClick ? 'button' : undefined}
    tabIndex={onClick ? 0 : undefined}
    onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
    className={`bg-white rounded-xl p-5 border border-gray-100 shadow-sm flex flex-col justify-between h-full group hover:border-yellow-200 hover:shadow-md transition-all ${onClick ? 'cursor-pointer' : ''}`}
  >
    <div className="flex items-start justify-between">
      <div className="flex flex-col">
        <p className="text-sm font-bold text-gray-500 mb-1">{title}</p>
        <h3 className="text-2xl font-black text-gray-900 leading-none">{value}</h3>
      </div>
      <div className={`p-2.5 rounded-xl bg-yellow-50 text-yellow-600 group-hover:bg-yellow-400 group-hover:text-black transition-colors`}>
        <Icon size={20} />
      </div>
    </div>
    {change && (
      <div className="mt-4 flex items-center gap-1.5">
         <div className="flex items-center gap-0.5 text-emerald-600 font-bold text-xs bg-emerald-50 px-2 py-1 rounded-full">
            <ArrowUpRight size={14} /> 
            <span>{change}%</span>
         </div>
      </div>
    )}
  </div>
);

const ChartContainer = ({ title, children, fullWidth }) => (
  <div className={`bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden flex flex-col ${fullWidth ? 'col-span-12' : 'col-span-12 lg:col-span-6'}`}>
    <div className="px-5 py-4 border-b border-gray-50 flex items-center justify-between bg-gray-50/50">
      <h3 className="text-sm font-bold text-gray-900">
        {title}
      </h3>
    </div>
    <div className="p-6 flex-1 min-h-[300px] flex flex-col">
      {children}
    </div>
  </div>
);

const PieChartMock = ({ color1, color2, label1, label2, val1, val2 }) => {
  const isZero = val1 === 0 && val2 === 0;
  const total = (val1 + val2) || 1;
  const p1 = isZero ? 0 : (val1 / total) * 100;
  
  if (isZero) {
    return (
      <div className="flex flex-col items-center justify-center h-full flex-1 text-center py-10">
        <div className="w-24 h-24 rounded-full border-8 border-gray-100 mb-4 flex items-center justify-center bg-gray-50">
           <span className="text-gray-400 font-bold text-sm">No Data</span>
        </div>
        <p className="text-sm font-medium text-gray-500">No referrals found yet.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center h-full flex-1">
      <div className="relative w-48 h-48 rounded-full flex items-center justify-center border-[16px] border-gray-100 overflow-hidden shadow-inner">
         <div 
           className="absolute inset-0 rounded-full border-[16px]" 
           style={{ 
             borderColor: color1, 
             clipPath: `polygon(50% 50%, 50% 0%, ${p1 > 50 ? '100% 0%, 100% 100%, 0% 100%, 0% 0%,' : ''} ${50 + 50 * Math.sin(2 * Math.PI * (p1/100))}% ${50 - 50 * Math.cos(2 * Math.PI * (p1/100))}%)` 
           }} 
         />
         <div className="text-center z-10 bg-white w-full h-full rounded-full flex flex-col items-center justify-center">
            <p className="text-xs font-bold text-gray-500">{label1}</p>
            <p className="text-2xl font-black text-gray-900">{val1}</p>
         </div>
      </div>
      <div className="mt-8 flex items-center gap-6">
         <div className="flex items-center gap-2 bg-gray-50 px-3 py-1.5 rounded-full border border-gray-100">
            <div className={`w-3 h-3 rounded-full`} style={{ backgroundColor: color1 }}></div>
            <span className="text-xs font-bold text-gray-700">{label1}</span>
         </div>
         <div className="flex items-center gap-2 bg-gray-50 px-3 py-1.5 rounded-full border border-gray-100">
            <div className={`w-3 h-3 rounded-full`} style={{ backgroundColor: color2 }}></div>
            <span className="text-xs font-bold text-gray-700">{label2}</span>
         </div>
      </div>
    </div>
  );
};

const LineChartMock = ({ color, data }) => {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const maxVal = Math.max(...data, 2) || 2;
  const isZero = data.every(val => val === 0);

  if (isZero) {
    return (
      <div className="flex flex-col items-center justify-center h-full flex-1 text-center py-10">
        <div className="flex items-end gap-2 h-24 mb-4 opacity-50">
           {[1,2,3,4,5].map(i => (
             <div key={i} className="w-4 bg-gray-100 rounded-t-sm" style={{ height: `${Math.random() * 40 + 10}%` }}></div>
           ))}
        </div>
        <p className="text-sm font-medium text-gray-500">No monthly data available.</p>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col justify-between flex-1">
      <div className="flex-1 flex items-end justify-between gap-2 relative pt-6 min-h-[160px]">
         {/* Grid Lines */}
         <div className="absolute inset-x-0 top-0 h-px bg-gray-100"></div>
         <div className="absolute inset-x-0 bottom-0 h-px bg-gray-200"></div>
         <div className="absolute inset-x-0 top-1/2 h-px bg-gray-50 border-t border-dashed border-gray-200"></div>
         
         {/* Bars */}
         {data.map((val, i) => (
            <div key={i} className="flex-1 flex flex-col items-center group relative h-full justify-end">
               <div 
                 className="w-full max-w-[24px] rounded-t-md transition-all duration-700 relative z-10 hover:opacity-80"
                 style={{ 
                   height: `${(val / maxVal) * 100}%`,
                   backgroundColor: val > 0 ? color : '#F3F4F6',
                   minHeight: val > 0 ? '4px' : '2px'
                 }}
               >
                 {val > 0 && (
                    <div className="opacity-0 group-hover:opacity-100 absolute -top-8 left-1/2 -translate-x-1/2 bg-gray-900 text-white text-xs font-bold py-1 px-2 rounded pointer-events-none transition-opacity whitespace-nowrap z-20">
                      {val} Referrals
                    </div>
                 )}
               </div>
            </div>
         ))}
      </div>
      <div className="flex items-center justify-between mt-4 px-1 border-t border-gray-100 pt-3">
         {months.map(m => (
           <span key={m} className="text-xs font-bold text-gray-400">{m}</span>
         ))}
      </div>
    </div>
  );
};

const formatReferralDate = (value) =>
  (value ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '-');

// Columns of the referral export (search results or everything).
const REFERRAL_EXPORT_COLUMNS = [
  { label: 'Referred Name', value: (row) => row.name || '' },
  { label: 'Referred Phone', value: (row) => row.phone || '' },
  { label: 'Referred Type', value: (row) => row.type || '' },
  { label: 'Referred Code', value: (row) => row.referralCode || '' },
  { label: 'Joined', value: (row) => (row.joinedAt ? new Date(row.joinedAt).toLocaleString('en-IN') : '') },
  { label: 'Completed Rides', value: (row) => row.completedRides ?? 0 },
  { label: 'Reward Given', value: (row) => (row.rewardGrantedAt ? new Date(row.rewardGrantedAt).toLocaleString('en-IN') : 'No') },
  { label: 'Referred By', value: (row) => row.referrer?.name || '' },
  { label: 'Referrer Phone', value: (row) => row.referrer?.phone || '' },
  { label: 'Referrer Type', value: (row) => row.referrer?.type || '' },
  { label: 'Referrer Code', value: (row) => row.referrer?.referralCode || '' },
];

// Search referrals by the name, phone or referral code of the referred person or of the referrer.
const ReferralSearch = () => {
  const [searchTerm, setSearchTerm] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [data, setData] = useState({ total: 0, results: [] });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(searchTerm.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    adminService.listReferredAccounts(status, query)
      .then((res) => { if (!cancelled) setData(res?.data || { total: 0, results: [] }); })
      .catch(() => { if (!cancelled) toast.error('Failed to load referrals'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [query, status]);

  return (
    <div className="bg-white rounded-xl border border-gray-100 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b border-gray-100">
        <div>
          <h3 className="text-sm font-bold text-gray-900">Search Referrals</h3>
          <p className="text-xs text-gray-500">Find by name, phone or referral code (referred person or referrer).</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Name, phone or referral code"
              className="w-64 rounded-lg border border-gray-200 bg-white py-1.5 pl-8 pr-3 text-sm outline-none focus:border-yellow-400"
            />
          </div>
          {[{ key: 'all', label: 'All referred' }, { key: 'active', label: 'Active' }].map((option) => (
            <button
              key={option.key}
              type="button"
              onClick={() => setStatus(option.key)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold border ${
                status === option.key ? 'bg-yellow-400 border-yellow-400 text-black' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
              }`}
            >
              {option.label}
            </button>
          ))}
          <ExportButton
            filename={query ? `referrals_${query}` : 'referrals_all'}
            getRows={async () => {
              const res = await adminService.listReferredAccounts(status, query);
              return res?.data?.results || [];
            }}
            columns={REFERRAL_EXPORT_COLUMNS}
          />
        </div>
      </div>
      <div className="overflow-x-auto">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-gray-500">
            <Loader2 className="animate-spin text-yellow-500" size={18} /> Loading...
          </div>
        ) : data.results.length === 0 ? (
          <p className="py-10 text-center text-sm text-gray-500">{query ? `No referrals found for "${query}".` : 'No referrals yet.'}</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
              <tr>
                <th className="px-4 py-2 font-semibold">Referred account</th>
                <th className="px-4 py-2 font-semibold">Type</th>
                <th className="px-4 py-2 font-semibold">Referred by</th>
                <th className="px-4 py-2 font-semibold">Joined</th>
                <th className="px-4 py-2 font-semibold text-right">Rides</th>
                <th className="px-4 py-2 font-semibold">Reward</th>
              </tr>
            </thead>
            <tbody>
              {data.results.map((row) => (
                <tr key={`${row.type}-${row.id}`} className="border-t border-gray-100">
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-gray-900">{row.name || 'Unnamed'}</div>
                    <div className="text-xs text-gray-500">{[row.phone, row.referralCode].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td className="px-4 py-2.5 capitalize text-gray-700">{row.type}</td>
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-gray-900">{row.referrer?.name || 'Unnamed'}</div>
                    <div className="text-xs text-gray-500">
                      {[row.referrer?.phone, row.referrer?.referralCode, row.referrer?.type].filter(Boolean).join(' · ')}
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-gray-700">{formatReferralDate(row.joinedAt)}</td>
                  <td className="px-4 py-2.5 text-right font-semibold text-gray-900">{row.completedRides}</td>
                  <td className="px-4 py-2.5 text-gray-700">{row.rewardGrantedAt ? formatReferralDate(row.rewardGrantedAt) : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="px-4 py-2 border-t border-gray-100 text-xs text-gray-500">{data.total} accounts</div>
    </div>
  );
};

const ReferralDashboard = () => {
  const { settings } = useSettings();
  const appName = settings.general?.app_name || 'App';
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [showReferred, setShowReferred] = useState(false);
  const [referredStatus, setReferredStatus] = useState('active');
  const [referred, setReferred] = useState({ total: 0, results: [] });
  const [referredLoading, setReferredLoading] = useState(false);

  useEffect(() => {
    if (!showReferred) return undefined;
    let cancelled = false;
    setReferredLoading(true);
    adminService.listReferredAccounts(referredStatus)
      .then((res) => {
        if (!cancelled) setReferred(res?.data || { total: 0, results: [] });
      })
      .catch(() => {
        if (!cancelled) toast.error('Failed to load referred accounts');
      })
      .finally(() => {
        if (!cancelled) setReferredLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showReferred, referredStatus]);

  useEffect(() => {
    if (!showReferred) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setShowReferred(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showReferred]);

  useEffect(() => {
    const fetchDashboard = async () => {
      try {
        const res = await adminService.getReferralDashboard();
        if (res.data) {
          setData(res.data);
        }
      } catch (err) {
        console.error("Dashboard fetch error:", err);
        toast.error('Failed to load dashboard data');
      } finally {
        setIsLoading(false);
      }
    };
    fetchDashboard();
  }, []);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50/10">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="animate-spin text-yellow-500" size={32} />
          <span className="text-sm text-gray-500 font-medium">Loading dashboard...</span>
        </div>
      </div>
    );
  }

  // Monthly data defaults
  const emptyMonthly = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

  return (
    <div className="space-y-4 animate-in fade-in duration-500 font-sans text-gray-900 pb-6 max-w-full overflow-x-hidden p-4 bg-[#F8FAFC] min-h-screen">

      {/* TOP CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard 
          title="Total Drivers" 
          value={data?.total_drivers || "0"} 
          icon={Users} 
        />
        <StatCard 
          title="Total Users" 
          value={data?.total_users || "0"} 
          icon={UserCheck} 
        />
        <StatCard
          title="Active Referrals"
          value={data?.active_referrals || "0"}
          icon={Zap}
          onClick={() => setShowReferred(true)}
        />
        <StatCard 
          title="Referral Earning" 
          value={data?.referral_earning ? `₹ ${data.referral_earning}` : "₹ 0"} 
          icon={IndianRupee} 
        />
      </div>

      {/* SEARCH + EXPORT */}
      <div className="mt-5">
        <ReferralSearch />
      </div>

      {/* USER REFERRALS SECTION */}
      <div className="mt-5">
         <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ChartContainer title="User Referrals Overview">
               <PieChartMock 
                 color1="#FBBF24" /* yellow-400 */
                 color2="#E5E7EB" /* gray-200 */
                 label1="Referral User" 
                 label2="Normal User" 
                 val1={data?.user_referrals?.referral_user || 0}
                 val2={data?.user_referrals?.normal_user || 0}
               />
            </ChartContainer>
            <ChartContainer title="User Monthly Referrals">
               <LineChartMock 
                 color="#FBBF24" /* yellow-400 */
                 data={data?.user_referrals?.monthly || emptyMonthly} 
               />
            </ChartContainer>
         </div>
      </div>

      {/* DRIVER REFERRALS SECTION */}
      <div className="mt-5">
         <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ChartContainer title="Driver Referrals Overview">
               <PieChartMock 
                 color1="#FACC15" /* yellow-400 */
                 color2="#E5E7EB" /* gray-200 */
                 label1="Referral Driver" 
                 label2="Normal Driver" 
                 val1={data?.driver_referrals?.referral_driver || 0}
                 val2={data?.driver_referrals?.normal_driver || 0}
               />
            </ChartContainer>
            <ChartContainer title="Driver Monthly Referrals">
               <LineChartMock 
                 color="#FACC15" /* yellow-400 */
                 data={data?.driver_referrals?.monthly || emptyMonthly} 
               />
            </ChartContainer>
         </div>
      </div>

      {/* REFERRED ACCOUNTS LIST (opened from the Active Referrals card) */}
      {showReferred && createPortal(
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/40 p-4" onClick={() => setShowReferred(false)}>
          <div
            className="w-full max-w-4xl max-h-[85vh] flex flex-col bg-white rounded-xl shadow-xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Referred accounts"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b border-gray-100">
              <div>
                <h3 className="text-base font-bold text-gray-900">
                  {referredStatus === 'active' ? 'Active Referrals' : 'All Referred Accounts'}
                </h3>
                <p className="text-xs text-gray-500">
                  {referredStatus === 'active'
                    ? 'Joined through a referral and completed a ride (or got the referral reward).'
                    : 'Everyone who joined through a referral.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {[{ key: 'active', label: 'Active' }, { key: 'all', label: 'All referred' }].map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => setReferredStatus(option.key)}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold border ${
                      referredStatus === option.key
                        ? 'bg-yellow-400 border-yellow-400 text-black'
                        : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShowReferred(false)}
                  className="ml-1 px-3 py-1.5 rounded-md text-xs font-semibold border border-gray-200 text-gray-600 hover:bg-gray-50"
                >
                  Close
                </button>
              </div>
            </div>
            <div className="overflow-auto">
              {referredLoading ? (
                <div className="flex items-center justify-center gap-2 py-12 text-sm text-gray-500">
                  <Loader2 className="animate-spin text-yellow-500" size={18} /> Loading...
                </div>
              ) : referred.results.length === 0 ? (
                <p className="py-12 text-center text-sm text-gray-500">No referred accounts.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-gray-50 text-left text-xs uppercase text-gray-500">
                    <tr>
                      <th className="px-4 py-2 font-semibold">Referred account</th>
                      <th className="px-4 py-2 font-semibold">Type</th>
                      <th className="px-4 py-2 font-semibold">Referred by</th>
                      <th className="px-4 py-2 font-semibold">Joined</th>
                      <th className="px-4 py-2 font-semibold text-right">Rides</th>
                    </tr>
                  </thead>
                  <tbody>
                    {referred.results.map((row) => (
                      <tr key={`${row.type}-${row.id}`} className="border-t border-gray-100">
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-gray-900">{row.name || 'Unnamed'}</div>
                          <div className="text-xs text-gray-500">{row.phone}</div>
                        </td>
                        <td className="px-4 py-2.5 capitalize text-gray-700">{row.type}</td>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-gray-900">{row.referrer?.name || 'Unnamed'}</div>
                          <div className="text-xs text-gray-500">
                            {[row.referrer?.phone, row.referrer?.type].filter(Boolean).join(' · ')}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-gray-700">
                          {row.joinedAt ? new Date(row.joinedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '-'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-gray-900">{row.completedRides}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="px-4 py-2 border-t border-gray-100 text-xs text-gray-500">{referred.total} accounts</div>
          </div>
        </div>,
        document.body,
      )}

      {/* FOOTER */}
      <footer className="mt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs font-medium text-gray-500 border-t border-gray-200 pt-4">
         <div>2026 © {appName}.</div>
         <div className="flex items-center gap-6">
           <span>Design & Develop by {appName}</span>
           <span>App version 2.3</span>
         </div>
      </footer>
    </div>
  );
};

export default ReferralDashboard;


