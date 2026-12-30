import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  CloudUpload,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Plus,
  ShieldCheck,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  CategoryId,
  DashboardSnapshot,
  IncidentPayload,
  PollingLogEntry,
  StoredBookmark,
  StoredIncident,
  UserPreferences,
  WatchZone,
} from '../types.ts';
import { CATEGORY_ORDER, MYANMAR_CATEGORIES } from '../lib/classifier.ts';
import { DEFAULT_WATCH_ZONES, STATES_REGIONS } from '../lib/gazetteer.ts';

interface AnalystVaultPanelProps {
  user: User | null;
  authBusy: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  vaultUnlocked: boolean;
  onUnlockVault: (passphrase: string) => Promise<void>;
  onLockVault: () => void;
  vaultError: string | null;
  incidents: StoredIncident[];
  bookmarks: StoredBookmark[];
  watchZones: WatchZone[];
  pollingLogs: PollingLogEntry[];
  onCreateIncident: (meta: { category: CategoryId; state: string; eventDate: string }, payload: IncidentPayload) => Promise<void>;
  onToggleIncidentVerified: (id: string, verified: boolean) => Promise<void>;
  onDeleteIncident: (id: string) => Promise<void>;
  onDeleteBookmark: (itemId: string) => Promise<void>;
  onAddWatchZone: (zone: WatchZone) => Promise<void>;
  onSeedDefaultZones: () => Promise<void>;
  onDeleteWatchZone: (name: string) => Promise<void>;
  onRecordPollingLog: () => Promise<void>;
  onSaveVaultPrefs: () => Promise<void>;
  preferences: UserPreferences;
  onAddKeyword: (keyword: string, category: CategoryId | 'custom') => void;
  onToggleKeyword: (id: string) => void;
  onRemoveKeyword: (id: string) => void;
  onAddCustomFeed: (name: string, url: string, lang: 'en' | 'my' | 'th') => void;
  onRemoveCustomFeed: (id: string) => void;
  snapshot: DashboardSnapshot | null;
}

function safeExternalUrl(raw: string): string {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

export const AnalystVaultPanel: React.FC<AnalystVaultPanelProps> = ({
  user,
  authBusy,
  onSignIn,
  onSignOut,
  vaultUnlocked,
  onUnlockVault,
  onLockVault,
  vaultError,
  incidents,
  bookmarks,
  watchZones,
  pollingLogs,
  onCreateIncident,
  onToggleIncidentVerified,
  onDeleteIncident,
  onDeleteBookmark,
  onAddWatchZone,
  onSeedDefaultZones,
  onDeleteWatchZone,
  onRecordPollingLog,
  onSaveVaultPrefs,
  preferences,
  onAddKeyword,
  onToggleKeyword,
  onRemoveKeyword,
  onAddCustomFeed,
  onRemoveCustomFeed,
  snapshot,
}) => {
  const [passphraseInput, setPassphraseInput] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Incident form state
  const [incTitle, setIncTitle] = useState('');
  const [incCategory, setIncCategory] = useState<CategoryId>('airstrike');
  const [incState, setIncState] = useState('Sagaing');
  const [incTownship, setIncTownship] = useState('');
  const [incDate, setIncDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [incHouses, setIncHouses] = useState('0');
  const [incKilled, setIncKilled] = useState('0');
  const [incActors, setIncActors] = useState('');
  const [incNote, setIncNote] = useState('');
  const [incUrl, setIncUrl] = useState('');

  // Watch Zone form state
  const [zoneName, setZoneName] = useState('');
  const [zoneLabel, setZoneLabel] = useState('');
  const [zoneLat, setZoneLat] = useState('21.95');
  const [zoneLon, setZoneLon] = useState('95.1');
  const [zoneRadius, setZoneRadius] = useState('65');

  // Local preferences form state
  const [newKeyword, setNewKeyword] = useState('');
  const [newKeywordCat, setNewKeywordCat] = useState<CategoryId | 'custom'>('custom');
  const [feedName, setFeedName] = useState('');
  const [feedUrl, setFeedUrl] = useState('');
  const [feedLang, setFeedLang] = useState<'en' | 'my' | 'th'>('en');

  const stateNames = useMemo(() => Object.keys(STATES_REGIONS).sort(), []);

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setActionBusy(true);
    setActionMsg(null);
    try {
      await fn();
      setActionMsg(label);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passphraseInput.trim().length < 6) {
      setActionMsg('Passphrase must be at least 6 characters.');
      return;
    }
    await runAction('Vault unlocked in memory (AES-256-GCM).', async () => {
      await onUnlockVault(passphraseInput);
      setPassphraseInput('');
    });
  };

  const handleIncidentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!incTitle.trim()) return;
    const actors = incActors
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanedUrl = incUrl.trim() ? safeExternalUrl(incUrl.trim()) : '';
    const coords = STATES_REGIONS[incState];

    await runAction('Encrypted incident saved to Firestore.', async () => {
      await onCreateIncident(
        { category: incCategory, state: incState, eventDate: incDate },
        {
          title: incTitle.trim(),
          township: incTownship.trim(),
          lat: coords?.lat ?? null,
          lon: coords?.lon ?? null,
          burnedHouses: Math.max(0, Number.parseInt(incHouses, 10) || 0),
          casualties: Math.max(0, Number.parseInt(incKilled, 10) || 0),
          actors,
          sourceNote: incNote.trim(),
          sourceUrl: cleanedUrl,
        }
      );
      setIncTitle('');
      setIncTownship('');
      setIncHouses('0');
      setIncKilled('0');
      setIncActors('');
      setIncNote('');
      setIncUrl('');
    });
  };

  const handleZoneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = zoneName.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    if (!id || !zoneLabel.trim()) return;
    await runAction('Watch zone saved.', async () => {
      await onAddWatchZone({
        id,
        name: id,
        label: zoneLabel.trim(),
        lat: Number.parseFloat(zoneLat) || 21.2,
        lon: Number.parseFloat(zoneLon) || 96.1,
        radiusKm: Math.max(5, Math.min(500, Number.parseFloat(zoneRadius) || 75)),
      });
      setZoneName('');
      setZoneLabel('');
    });
  };

  const handleKeywordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyword.trim()) return;
    onAddKeyword(newKeyword.trim(), newKeywordCat);
    setNewKeyword('');
  };

  const handleCustomFeedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedName.trim() || !safeExternalUrl(feedUrl.trim())) {
      setActionMsg('Provide a feed name and a valid http(s) RSS URL.');
      return;
    }
    onAddCustomFeed(feedName.trim(), feedUrl.trim(), feedLang);
    setFeedName('');
    setFeedUrl('');
    setActionMsg('Custom feed saved to local storage.');
  };

  return (
    <div className="space-y-6">
      {/* Authentication & E2E Encryption Vault Bar */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Encrypted Analyst Vault &amp; Cloud Sync
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              All incidents, bookmarks, notes, and synced preferences are encrypted client-side with AES-256-GCM (PBKDF2-SHA256) before leaving your browser. Your passphrase stays in memory only.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {user ? (
              <>
                <span className="text-xs text-slate-600 dark:text-slate-300 font-mono">
                  {user.email || user.displayName || 'Authenticated'}
                </span>
                <button
                  onClick={onSignOut}
                  disabled={authBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </>
            ) : (
              <button
                onClick={onSignIn}
                disabled={authBusy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-sky-600 px-3.5 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                <LogIn className="h-3.5 w-3.5" />
                {authBusy ? 'Signing In...' : 'Sign In with Google'}
              </button>
            )}
          </div>
        </div>

        {/* Vault Passphrase Control */}
        <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800">
          {vaultUnlocked ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                <Unlock className="h-4 w-4" />
                <span>Vault unlocked · End-to-end encryption active in browser memory</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {user && (
                  <button
                    onClick={() => runAction('Encrypted preferences synced to Firestore.', onSaveVaultPrefs)}
                    disabled={actionBusy}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    <CloudUpload className="h-3.5 w-3.5" />
                    Sync Vault to Cloud
                  </button>
                )}
                <button
                  onClick={onLockVault}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Lock Vault
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleUnlockSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1 max-w-md">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  value={passphraseInput}
                  onChange={(e) => setPassphraseInput(e.target.value)}
                  placeholder="Enter E2E vault passphrase (min 6 chars)"
                  autoComplete="off"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={actionBusy}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-50"
              >
                <Unlock className="h-3.5 w-3.5" />
                Unlock Vault
              </button>
            </form>
          )}
          {(vaultError || actionMsg) && (
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
              {vaultError || actionMsg}
            </p>
          )}
        </div>
      </section>

      {/* Main 2-Column Grid */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Encrypted Incident Logger */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Log Encrypted Field Incident
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Title, township, casualty estimates, actors, and source notes are encrypted before cloud storage.
          </p>

          <form onSubmit={handleIncidentSubmit} className="mt-4 space-y-3">
            <input
              type="text"
              required
              value={incTitle}
              onChange={(e) => setIncTitle(e.target.value)}
              placeholder="Incident headline or concise summary"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-sky-500 focus:outline-none"
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <select
                value={incCategory}
                onChange={(e) => setIncCategory(e.target.value as CategoryId)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                {CATEGORY_ORDER.map((cid) => (
                  <option key={cid} value={cid}>
                    {MYANMAR_CATEGORIES[cid].label}
                  </option>
                ))}
              </select>
              <select
                value={incState}
                onChange={(e) => setIncState(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                {stateNames.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={incDate}
                onChange={(e) => setIncDate(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 font-mono"
              />
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                type="text"
                value={incTownship}
                onChange={(e) => setIncTownship(e.target.value)}
                placeholder="Township (optional)"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <input
                type="number"
                min={0}
                value={incHouses}
                onChange={(e) => setIncHouses(e.target.value)}
                placeholder="Houses burned"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 font-mono"
              />
              <input
                type="number"
                min={0}
                value={incKilled}
                onChange={(e) => setIncKilled(e.target.value)}
                placeholder="Reported killed"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 font-mono"
              />
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={incActors}
                onChange={(e) => setIncActors(e.target.value)}
                placeholder="Actors (comma-separated, e.g. PDF, Tatmadaw)"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <input
                type="url"
                value={incUrl}
                onChange={(e) => setIncUrl(e.target.value)}
                placeholder="Source URL (https://...)"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <textarea
              rows={2}
              value={incNote}
              onChange={(e) => setIncNote(e.target.value)}
              placeholder="Verification note, corroboration links, or uncertainty caveats"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            />

            <button
              type="submit"
              disabled={!user || !vaultUnlocked || actionBusy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-sky-600 px-3.5 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              Save Encrypted Incident
            </button>
            {(!user || !vaultUnlocked) && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400">
                Sign in with Google and unlock the E2E vault above to save or decrypt incidents.
              </p>
            )}
          </form>

          {/* Stored Incidents List */}
          <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5 max-h-80 overflow-y-auto">
            {incidents.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No encrypted incidents logged yet.
              </p>
            ) : (
              incidents.map((inc) => (
                <div
                  key={inc.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                      {MYANMAR_CATEGORIES[inc.category]?.label || inc.category} · {inc.state} · {inc.eventDate}
                      {inc.verified ? ' · Verified' : ' · Unverified'}
                    </div>
                    {inc.decrypted ? (
                      <>
                        <p className="mt-1 text-xs font-medium text-slate-900 dark:text-slate-100">
                          {inc.decrypted.title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                          {inc.decrypted.township ? `${inc.decrypted.township} · ` : ''}
                          Homes burned: {inc.decrypted.burnedHouses} · Reported killed: {inc.decrypted.casualties}
                        </p>
                        {inc.decrypted.sourceNote && (
                          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                            {inc.decrypted.sourceNote}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="mt-1 text-xs italic text-slate-500 dark:text-slate-400">
                        Encrypted payload locked — enter vault passphrase to decrypt.
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => onToggleIncidentVerified(inc.id, !inc.verified)}
                      title={inc.verified ? 'Mark unverified' : 'Mark verified'}
                      className={`rounded p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 ${
                        inc.verified ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => onDeleteIncident(inc.id)}
                      title="Delete incident"
                      className="rounded p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Local Storage Keywords & Custom Feeds Manager */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Monitoring Keywords (Local Storage + Vault Backup)
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Highlights matching English and Burmese reports across the live feed immediately.
            </p>
            <form onSubmit={handleKeywordSubmit} className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={newKeyword}
                onChange={(e) => setNewKeyword(e.target.value)}
                placeholder="Keyword (e.g. paramotor or လေကြောင်း)"
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
              <select
                value={newKeywordCat}
                onChange={(e) => setNewKeywordCat(e.target.value as CategoryId | 'custom')}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="custom">Custom</option>
                {CATEGORY_ORDER.map((cid) => (
                  <option key={cid} value={cid}>
                    {MYANMAR_CATEGORIES[cid].label}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 dark:bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </form>

            <div className="mt-3 divide-y divide-slate-200 dark:divide-slate-800 max-h-48 overflow-y-auto">
              {preferences.keywords.map((kw) => (
                <div key={kw.id} className="flex items-center justify-between py-2 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={kw.enabled}
                      onChange={() => onToggleKeyword(kw.id)}
                      className="rounded border-slate-300 dark:border-slate-600"
                    />
                    <span className="font-myanmar text-slate-900 dark:text-slate-100">
                      {kw.keyword}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      · {kw.category === 'custom' ? 'Custom' : MYANMAR_CATEGORIES[kw.category]?.label}
                    </span>
                  </label>
                  <button
                    onClick={() => onRemoveKeyword(kw.id)}
                    className="p-1 text-slate-400 hover:text-rose-500"
                    title="Remove keyword"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Custom RSS Feeds */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Custom RSS Feeds (Local Library)
            </h3>
            <form onSubmit={handleCustomFeedSubmit} className="mt-3 space-y-2">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  value={feedName}
                  onChange={(e) => setFeedName(e.target.value)}
                  placeholder="Outlet name"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
                <select
                  value={feedLang}
                  onChange={(e) => setFeedLang(e.target.value as 'en' | 'my' | 'th')}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="en">English (EN)</option>
                  <option value="my">Burmese (MY)</option>
                  <option value="th">Thai (TH)</option>
                </select>
                <button
                  type="submit"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Save Feed
                </button>
              </div>
              <input
                type="url"
                value={feedUrl}
                onChange={(e) => setFeedUrl(e.target.value)}
                placeholder="https://example.org/feed.xml"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
            </form>
            {preferences.customFeeds.length > 0 && (
              <div className="mt-2 divide-y divide-slate-200 dark:divide-slate-800">
                {preferences.customFeeds.map((f) => (
                  <div key={f.id} className="flex items-center justify-between py-1.5 text-xs">
                    <span className="truncate text-slate-700 dark:text-slate-300">
                      {f.name} · {f.lang.toUpperCase()} · {f.url}
                    </span>
                    <button
                      onClick={() => onRemoveCustomFeed(f.id)}
                      className="ml-2 p-1 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Bottom 3-Column Row: Bookmarks, Watch Zones, Polling Logs */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Saved Encrypted Bookmarks */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Saved Bookmarks ({bookmarks.length})
          </h3>
          <div className="mt-3 space-y-2.5 max-h-72 overflow-y-auto">
            {bookmarks.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Click Save on any article in the feed to store an encrypted bookmark.
              </p>
            ) : (
              bookmarks.map((bm) => (
                <div
                  key={bm.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {MYANMAR_CATEGORIES[bm.category]?.label || bm.category}
                    </p>
                    {bm.decrypted ? (
                      <>
                        <p className="mt-0.5 text-xs font-medium text-slate-900 dark:text-slate-100 font-myanmar">
                          {bm.decrypted.title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {bm.decrypted.source} · {bm.decrypted.location || 'Myanmar'}
                        </p>
                        {safeExternalUrl(bm.decrypted.url) && (
                          <a
                            href={safeExternalUrl(bm.decrypted.url)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-1 inline-block text-[11px] text-sky-600 dark:text-sky-400 hover:underline"
                          >
                            Open original source
                          </a>
                        )}
                      </>
                    ) : (
                      <p className="mt-0.5 text-xs italic text-slate-500">Locked ciphertext</p>
                    )}
                  </div>
                  <button
                    onClick={() => onDeleteBookmark(bm.itemId)}
                    className="p-1 text-slate-400 hover:text-rose-500 shrink-0"
                    title="Delete bookmark"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Watch Zones (AOIs) */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Watch Zones ({watchZones.length})
            </h3>
            {user && (
              <button
                onClick={() => runAction(`Seeded ${DEFAULT_WATCH_ZONES.length} default zones.`, onSeedDefaultZones)}
                disabled={actionBusy}
                className="text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline disabled:opacity-50"
              >
                Seed Defaults
              </button>
            )}
          </div>
          <form onSubmit={handleZoneSubmit} className="mt-3 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={zoneName}
                onChange={(e) => setZoneName(e.target.value)}
                placeholder="ID (e.g. northern-shan)"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={zoneLabel}
                onChange={(e) => setZoneLabel(e.target.value)}
                placeholder="Display label"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                step="0.01"
                value={zoneLat}
                onChange={(e) => setZoneLat(e.target.value)}
                placeholder="Lat"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
              <input
                type="number"
                step="0.01"
                value={zoneLon}
                onChange={(e) => setZoneLon(e.target.value)}
                placeholder="Lon"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
              <input
                type="number"
                min={5}
                max={500}
                value={zoneRadius}
                onChange={(e) => setZoneRadius(e.target.value)}
                placeholder="km"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={!user || actionBusy}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              Add Watch Zone
            </button>
          </form>

          <div className="mt-3 divide-y divide-slate-200 dark:divide-slate-800 max-h-40 overflow-y-auto">
            {watchZones.map((z) => (
              <div key={z.name} className="flex items-center justify-between py-1.5 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-900 dark:text-slate-100">{z.label}</p>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {z.lat.toFixed(2)}, {z.lon.toFixed(2)} · {z.radiusKm} km
                  </p>
                </div>
                {user && (
                  <button
                    onClick={() => onDeleteWatchZone(z.name)}
                    className="p-1 text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Cloud Polling Audit Logs */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Polling Logs ({pollingLogs.length})
            </h3>
            {user && snapshot && (
              <button
                onClick={() => runAction('Recorded polling cycle log to Firestore.', onRecordPollingLog)}
                disabled={actionBusy}
                className="text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline disabled:opacity-50"
              >
                Log Current Cycle
              </button>
            )}
          </div>
          <div className="mt-3 space-y-2 max-h-72 overflow-y-auto">
            {pollingLogs.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sign in and click Log Current Cycle to archive polling telemetry in Firestore.
              </p>
            ) : (
              pollingLogs.map((log) => (
                <div key={log.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 text-xs">
                  <div className="flex items-center justify-between font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{log.status.toUpperCase()}</span>
                    <span>{log.createdAt ? new Date(log.createdAt).toLocaleString() : 'Just now'}</span>
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                    OK {log.feedsOk} · Failed {log.feedsFailed} · {log.itemsCount} items · {log.durationMs}ms
                  </p>
                  {log.agentSummary && (
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {log.agentSummary}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
