import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { GoogleMap, MarkerF, PolylineF } from '@react-google-maps/api';
import toast from 'react-hot-toast';
import {
  ArrowLeft, Loader2, MapPin, Flag, User2, Phone, Car, CreditCard,
  ShieldCheck, Clock3, XCircle, Package, Navigation, Hash, Repeat,
} from 'lucide-react';
import { adminService } from '../../services/adminService';
import { useBaseGoogleMapsLoader, HAS_VALID_GOOGLE_MAPS_KEY, INDIA_CENTER } from '../../utils/googleMaps';

const mapContainerStyle = { width: '100%', height: '100%' };

const STATUS_STYLES = {
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  ON_TRIP: 'bg-blue-50 text-blue-700 border-blue-200',
  ONGOING: 'bg-blue-50 text-blue-700 border-blue-200',
  ACCEPTED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  CANCELLED: 'bg-rose-50 text-rose-700 border-rose-200',
};

const formatDateTime = (value) => {
  const d = value ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) return 'Not available';
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
};

const Card = ({ title, icon, children }) => (
  <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
    <h3 className="mb-2 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-slate-700">
      {icon}{title}
    </h3>
    {children}
  </div>
);

const RideDetails = () => {
  const navigate = useNavigate();
  const { id } = useParams();
  const { isLoaded, loadError } = useBaseGoogleMapsLoader();
  const [ride, setRide] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminService.getRideDetail(id);
      const data = res?.data?.data || res?.data || res;
      setRide(data || null);
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || 'Failed to load ride details');
      toast.error('Could not load ride details');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const pickup = ride?.pickup?.coords || null;
  const drop = ride?.drop?.coords || null;
  const mapCenter = useMemo(() => pickup || drop || INDIA_CENTER, [pickup, drop]);
  const path = useMemo(() => (pickup && drop ? [pickup, drop] : []), [pickup, drop]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f6f7fb] p-4">
        <div className="grid gap-3 xl:grid-cols-3">
          <div className="h-[400px] animate-pulse rounded-xl bg-slate-200 xl:col-span-2" />
          <div className="h-[400px] animate-pulse rounded-xl bg-slate-200" />
        </div>
      </div>
    );
  }

  if (error || !ride) {
    return (
      <div className="min-h-screen bg-[#f6f7fb] p-4">
        <button onClick={() => navigate(-1)} className="mb-4 flex items-center gap-1 text-sm font-bold text-slate-600">
          <ArrowLeft size={14} /> Back
        </button>
        <div className="rounded-xl bg-white px-6 py-10 text-center shadow-sm">
          <XCircle className="mx-auto mb-2 text-rose-400" size={34} />
          <h2 className="text-lg font-bold text-slate-900">{error || 'Ride not found'}</h2>
        </div>
      </div>
    );
  }

  const isParcel = ride.serviceType === 'parcel';

  return (
    <div className="min-h-screen bg-[#f6f7fb] p-3 lg:p-4">
      {/* Header */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button onClick={() => navigate(-1)} title="Back"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 shadow-sm transition hover:bg-slate-50">
            <ArrowLeft size={14} />
          </button>
          <div>
            <p className="mb-0.5 flex items-center gap-1 text-[11px] text-slate-400">
              <span>Operations</span><span>›</span>
              <span className="text-slate-600">{isParcel ? 'Delivery' : 'Trip'} Details</span>
            </p>
            <h1 className="flex items-center gap-2 text-[20px] font-bold leading-tight text-black">
              <span className="font-mono">{ride.requestId}</span>
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-black uppercase tracking-wide ${STATUS_STYLES[ride.status] || 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                {String(ride.status || '').toLowerCase()}
              </span>
            </h1>
          </div>
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-3">
        {/* Left: map + route */}
        <div className="flex flex-col gap-2.5 xl:col-span-2">
          <div className="relative h-[380px] overflow-hidden rounded-xl border border-slate-200 bg-slate-50 shadow-sm lg:h-[420px]">
            {!HAS_VALID_GOOGLE_MAPS_KEY ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                <MapPin size={34} className="text-slate-300" />
                <p className="text-base font-black text-slate-900">Map key not configured</p>
              </div>
            ) : loadError ? (
              <div className="flex h-full items-center justify-center text-sm font-bold text-rose-500">Map failed to load.</div>
            ) : isLoaded ? (
              <GoogleMap
                mapContainerStyle={mapContainerStyle}
                center={mapCenter}
                zoom={pickup && drop ? 12 : 13}
                options={{ streetViewControl: false, mapTypeControl: false, fullscreenControl: false, zoomControl: true }}
                onLoad={(map) => {
                  if (pickup && drop && window.google) {
                    const b = new window.google.maps.LatLngBounds();
                    b.extend(pickup); b.extend(drop);
                    map.fitBounds(b, 60);
                  }
                }}
              >
                {path.length === 2 && (
                  <PolylineF path={path} options={{ strokeColor: '#6366f1', strokeOpacity: 0.85, strokeWeight: 4 }} />
                )}
                {pickup && <MarkerF position={pickup} icon={{ url: 'https://maps.google.com/mapfiles/ms/icons/green-dot.png' }} title="Pickup" />}
                {drop && <MarkerF position={drop} icon={{ url: 'https://maps.google.com/mapfiles/ms/icons/red-dot.png' }} title="Drop" />}
              </GoogleMap>
            ) : (
              <div className="flex h-full animate-pulse items-center justify-center bg-slate-100">
                <Loader2 className="animate-spin text-slate-300" />
              </div>
            )}
          </div>

          {/* Route */}
          <Card title="Route" icon={<Navigation size={12} />}>
            <div className="space-y-3">
              <div className="flex items-start gap-2">
                <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-600"><MapPin size={12} /></div>
                <div className="min-w-0">
                  <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Pickup</p>
                  <p className="text-sm font-semibold text-slate-900">{ride.pickup?.address || 'N/A'}</p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-600"><Flag size={12} /></div>
                <div className="min-w-0">
                  <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Drop</p>
                  <p className="text-sm font-semibold text-slate-900">{ride.drop?.address || 'N/A'}</p>
                </div>
              </div>
            </div>
          </Card>

          {/* Fare */}
          <Card title="Fare" icon={<CreditCard size={12} />}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                ['Total', `₹${ride.fare?.total ?? 0}`],
                ['Base', `₹${ride.fare?.base ?? 0}`],
                ['Distance', `${ride.fare?.distanceKm ?? 0} km`],
                ['Payment', String(ride.fare?.paymentMethod || 'cash')],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg bg-slate-50 px-2.5 py-2">
                  <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">{k}</p>
                  <p className="mt-0.5 text-sm font-bold capitalize text-slate-900">{v}</p>
                </div>
              ))}
            </div>
          </Card>

          {/* Round Trip — both legs' full detail on one screen (no navigating away) */}
          {ride.roundTrip && (() => {
            const rt = ride.roundTrip;
            const thisFare = ride.fare?.total ?? 0;
            const otherFare = rt.other?.fare?.total ?? 0;
            const onwardFare = rt.thisLeg === 'onward' ? thisFare : otherFare;
            const returnFare = rt.thisLeg === 'onward' ? otherFare : thisFare;
            const otherLabel = rt.thisLeg === 'onward' ? 'Return' : 'Onward';
            return (
              <>
                {/* Summary: viewing leg, mode, return status, driver, combined fares */}
                <Card title="Round Trip" icon={<Repeat size={12} />}>
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-indigo-600">
                      Viewing: {rt.thisLeg === 'return' ? 'Return' : 'Onward'} leg
                    </span>
                    {rt.returnMode && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold capitalize text-slate-600">Mode: {rt.returnMode}</span>
                    )}
                    {rt.returnStatus && (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold capitalize text-emerald-700">Return: {rt.returnStatus}</span>
                    )}
                    {rt.other && (
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${rt.sameDriver ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                        {rt.sameDriver ? 'Same driver' : 'Different drivers'}
                      </span>
                    )}
                  </div>
                  {rt.other ? (
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-lg bg-slate-50 px-2.5 py-2">
                        <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Onward</p>
                        <p className="mt-0.5 text-sm font-bold text-slate-900">₹{onwardFare}</p>
                      </div>
                      <div className="rounded-lg bg-slate-50 px-2.5 py-2">
                        <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Return</p>
                        <p className="mt-0.5 text-sm font-bold text-slate-900">₹{returnFare}</p>
                      </div>
                      <div className="rounded-lg bg-indigo-50 px-2.5 py-2">
                        <p className="text-[9px] font-black uppercase tracking-widest text-indigo-400">Total</p>
                        <p className="mt-0.5 text-sm font-black text-indigo-700">₹{rt.combined?.fareTotal ?? (onwardFare + returnFare)}</p>
                      </div>
                    </div>
                  ) : (
                    <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] font-semibold text-slate-500">
                      {rt.returnMode === 'wait'
                        ? 'Driver waited at the destination and brought the rider back in the same trip — no separate return leg.'
                        : 'Return trip not created yet.'}
                    </p>
                  )}
                </Card>

                {/* The other leg's full detail inline */}
                {rt.other && (
                  <Card title={`${otherLabel} Leg`} icon={<Navigation size={12} />}>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold text-slate-500">{rt.other.requestId}</span>
                      <span className={`rounded-full border px-2 py-0.5 text-[9px] font-black uppercase tracking-wide ${STATUS_STYLES[String(rt.other.status || '').toUpperCase()] || 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                        {String(rt.other.status || '').toLowerCase()}
                      </span>
                    </div>
                    <div className="space-y-2">
                      <div className="flex items-start gap-2">
                        <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-600"><MapPin size={11} /></div>
                        <p className="text-xs font-semibold text-slate-900">{rt.other.pickup || 'N/A'}</p>
                      </div>
                      <div className="flex items-start gap-2">
                        <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-600"><Flag size={11} /></div>
                        <p className="text-xs font-semibold text-slate-900">{rt.other.drop || 'N/A'}</p>
                      </div>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      {[
                        ['Fare', `₹${rt.other.fare?.total ?? 0}`],
                        ['Distance', `${rt.other.fare?.distanceKm ?? 0} km`],
                        ['Payment', String(rt.other.fare?.paymentMethod || 'cash')],
                      ].map(([k, v]) => (
                        <div key={k} className="rounded-lg bg-slate-50 px-2.5 py-2">
                          <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">{k}</p>
                          <p className="mt-0.5 text-xs font-bold capitalize text-slate-900">{v}</p>
                        </div>
                      ))}
                    </div>
                    {rt.other.driver && (
                      <div className="mt-2 flex items-center gap-2.5 rounded-lg bg-slate-50 px-2.5 py-2">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-600"><User2 size={14} /></div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-slate-900">{rt.other.driver.name || '—'}{rt.sameDriver ? ' · same driver' : ''}</p>
                          <p className="truncate text-[10px] font-semibold text-slate-500">
                            {rt.other.driver.phone || 'No phone'}{rt.other.driver.vehicleNumber ? ` · ${rt.other.driver.vehicleNumber}` : ''}
                          </p>
                        </div>
                        {rt.other.driver.phone && (
                          <a href={`tel:${rt.other.driver.phone}`} className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-slate-600 shadow-sm hover:bg-slate-100"><Phone size={13} /></a>
                        )}
                      </div>
                    )}
                    {Array.isArray(rt.other.timeline) && rt.other.timeline.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                        {rt.other.timeline.map((t) => (
                          <span key={t.label} className="text-[10px] font-semibold text-slate-500">
                            <span className="font-bold text-slate-700">{t.label}:</span> {formatDateTime(t.at)}
                          </span>
                        ))}
                      </div>
                    )}
                  </Card>
                )}
              </>
            );
          })()}

          {/* Parcel (delivery only) */}
          {isParcel && ride.parcel && (
            <Card title="Parcel" icon={<Package size={12} />}>
              <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {[
                  ['Category', ride.parcel.category || '—'],
                  ['Sender', ride.parcel.senderName || '—'],
                  ['Receiver', ride.parcel.receiverName || '—'],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-lg bg-slate-50 px-2.5 py-2">
                    <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">{k}</p>
                    <p className="mt-0.5 truncate text-sm font-bold text-slate-900">{v}</p>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  ['Pickup proof', ride.parcel.pickupProof],
                  ['Drop proof', ride.parcel.dropProof],
                  ['Pickup selfie', ride.parcel.pickupSelfie],
                  ['Drop selfie', ride.parcel.dropSelfie],
                ].filter(([, url]) => url).map(([k, url]) => (
                  <a key={k} href={url} target="_blank" rel="noreferrer" className="group">
                    <p className="mb-1 text-[9px] font-black uppercase tracking-widest text-slate-400">{k}</p>
                    <img src={url} alt={k} className="h-24 w-full rounded-lg border border-slate-200 object-cover transition group-hover:opacity-90" />
                  </a>
                ))}
              </div>
            </Card>
          )}

          {/* Timeline */}
          {Array.isArray(ride.timeline) && ride.timeline.length > 0 && (
            <Card title="Timeline" icon={<Clock3 size={12} />}>
              <div className="space-y-3 pl-1.5">
                {ride.timeline.map((t, i) => (
                  <div key={t.label} className={`relative pl-5 ${i < ride.timeline.length - 1 ? 'border-l-2 border-slate-100' : ''}`}>
                    <div className="absolute -left-[9px] top-0.5 h-4 w-4 rounded-full bg-indigo-500 ring-2 ring-white" />
                    <p className="text-xs font-bold text-slate-900">{t.label}</p>
                    <p className="text-[10px] font-semibold text-slate-500">{formatDateTime(t.at)}</p>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>

        {/* Right: rider / driver / dispatch */}
        <div className="flex flex-col gap-2.5">
          {/* Open pool (read-only) — shown only while the ride is parked in the pool */}
          {ride.openPool?.active && (
            <Card title="Open Pool" icon={<Clock3 size={12} />}>
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
                <p className="text-xs font-bold text-amber-800">Available to any eligible driver</p>
                <p className="mt-0.5 text-[11px] font-semibold text-slate-600">Expires {formatDateTime(ride.openPool.expiresAt)}</p>
                {ride.openPool.enteredAt && (
                  <p className="text-[10px] font-semibold text-slate-500">Since {formatDateTime(ride.openPool.enteredAt)}</p>
                )}
              </div>
            </Card>
          )}

          {/* Rider + OTP */}
          <Card title="Rider" icon={<User2 size={12} />}>
            <div className="mb-2 flex items-center gap-2.5 rounded-lg bg-slate-50 px-2.5 py-2">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-600"><User2 size={16} /></div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-slate-900">{ride.rider?.name || '—'}</p>
                <p className="truncate text-[11px] font-semibold text-slate-500">{ride.rider?.phone || 'No phone'}</p>
              </div>
              {ride.rider?.phone && (
                <a href={`tel:${ride.rider.phone}`} className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-slate-600 shadow-sm hover:bg-slate-100"><Phone size={13} /></a>
              )}
            </div>
            {ride.otp ? (
              <div className="flex items-center justify-between rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2">
                <span className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-indigo-500"><Hash size={12} /> OTP</span>
                <span className="font-mono text-xl font-black tracking-[0.3em] text-indigo-700">{ride.otp}</span>
              </div>
            ) : (
              <p className="text-center text-[11px] font-semibold text-slate-400">No OTP on record</p>
            )}
          </Card>

          {/* Driver */}
          <Card title="Driver" icon={<Car size={12} />}>
            {ride.driver ? (
              <div className="flex items-center gap-2.5 rounded-lg bg-slate-50 px-2.5 py-2">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-600"><User2 size={16} /></div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-slate-900">{ride.driver.name || '—'}</p>
                  <p className="truncate text-[11px] font-semibold text-slate-500">
                    {ride.driver.phone || 'No phone'}
                    {ride.driver.vehicleNumber ? ` · ${ride.driver.vehicleNumber}` : ''}
                  </p>
                  {ride.dispatch?.acceptedBy?.at && (
                    <p className="text-[10px] font-semibold text-emerald-600">Accepted {formatDateTime(ride.dispatch.acceptedBy.at)}</p>
                  )}
                </div>
                {ride.driver.phone && (
                  <a href={`tel:${ride.driver.phone}`} className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-slate-600 shadow-sm hover:bg-slate-100"><Phone size={13} /></a>
                )}
              </div>
            ) : (
              <p className="rounded-lg bg-slate-50 px-3 py-3 text-center text-[11px] font-semibold text-slate-400">Not assigned</p>
            )}
          </Card>

          {/* Dispatch / rejected */}
          <Card title="Dispatch" icon={<ShieldCheck size={12} />}>
            <div className="mb-2 grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-slate-50 px-2.5 py-2 text-center">
                <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Notified</p>
                <p className="mt-0.5 text-lg font-black text-slate-900">{ride.dispatch?.notifiedCount ?? 0}</p>
              </div>
              <div className="rounded-lg bg-slate-50 px-2.5 py-2 text-center">
                <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Rejected</p>
                <p className="mt-0.5 text-lg font-black text-rose-600">{ride.dispatch?.rejectedCount ?? 0}</p>
              </div>
            </div>
            {Array.isArray(ride.dispatch?.rejectedBy) && ride.dispatch.rejectedBy.length > 0 ? (
              <div className="space-y-1.5">
                {ride.dispatch.rejectedBy.map((d) => (
                  <div key={d.id} className="flex items-center gap-2 rounded-lg border border-rose-100 bg-rose-50 px-2.5 py-1.5">
                    <XCircle size={13} className="shrink-0 text-rose-500" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-slate-900">{d.name}</p>
                      {d.phone && <p className="truncate text-[10px] font-semibold text-slate-500">{d.phone}</p>}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-center text-[11px] font-semibold text-slate-400">No rejections recorded</p>
            )}
            <p className="mt-2 text-center text-[9px] font-semibold text-slate-400">
              Reject list reflects the current dispatch cycle.
            </p>
          </Card>

          {/* Cancellation */}
          {ride.cancellation && (
            <Card title="Cancellation" icon={<XCircle size={12} />}>
              <div className="rounded-lg border border-rose-100 bg-rose-50 px-3 py-2">
                <p className="text-xs font-bold text-slate-900">By {ride.cancellation.by}</p>
                {ride.cancellation.reason && <p className="text-[11px] font-semibold text-slate-600">{ride.cancellation.reason}</p>}
                <p className="text-[10px] font-semibold text-slate-500">{formatDateTime(ride.cancellation.at)}</p>
                {ride.cancellation.fee > 0 && (
                  <p className="mt-1 text-[11px] font-bold text-rose-600">Fee ₹{ride.cancellation.fee} ({ride.cancellation.feeStatus})</p>
                )}
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
};

export default RideDetails;
