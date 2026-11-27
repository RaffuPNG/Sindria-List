import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  BookOpen, BookCheck, BookX, Plus, Minus, Trash2, Check, Star,
  Settings, Upload, Download, Search, X, Clock, Users, Copy,
  ChevronLeft, ChevronRight, ChevronDown, Edit2, Wallet,
  TrendingUp, TrendingDown, ArrowRight, AlertCircle, Sun, Moon,
  BarChart2, Calendar
} from "lucide-react";
import { supabase } from "./supabase";
import "./style.css";

/* ─────────────────────────── Storage abstraction ────────────────────────── */
const db = {
  async get(key) {
    try {
      const { data, error } = await supabase
        .from('app_data')
        .select('value')
        .eq('key', key)
        .single();
      if (error) { if (error.code === 'PGRST116') return null; return null; }
      return data ? data.value : null;
    } catch { return null; }
  },
  async set(key, val) {
    try {
      const { error } = await supabase.from('app_data').upsert({ key, value: val });
      if (error) console.error("Save error:", error);
    } catch (err) { console.error("Unexpected save error:", err); }
  }
};

const PROFILES_KEY = "sindria-list-profiles";
const LEGACY_KEY   = "mangalog-v1";
const THEME_KEY    = "sindria-theme";
const SORT_KEY     = "sindria-sort";

function entriesKey(slug)  { return `sindria-list-v1-${slug}`; }
function expensesKey(slug) { return `sindria-expenses-v1-${slug}`; }

/* ──────────────────────────────── Helpers ───────────────────────────────── */
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2); }
function slugify(name) {
  const s = name.trim().toLowerCase().replace(/[^\w\s-]/g, "").replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return (s || "profile").slice(0, 32);
}
function formatSlugName(slug) { return slug.replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase()); }
function getProfileSlugFromUrl() {
  try {
    if (typeof window === "undefined") return null;
    const q = new URLSearchParams(window.location.search).get("profile");
    if (q) return slugify(q);
    const hash = (window.location.hash || "").replace(/^#\/?/, "");
    const m = hash.match(/^profile\/([^/?&]+)/i);
    if (m) return slugify(decodeURIComponent(m[1]));
  } catch {}
  return null;
}
function getModeFromUrl() {
  try {
    return new URLSearchParams(window.location.search).get("mode") === "expenses" ? "expenses" : "manga";
  } catch { return "manga"; }
}
function getProfileLink(slug, mode = "manga") {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("profile", slug);
    if (mode === "expenses") url.searchParams.set("mode", "expenses");
    else url.searchParams.delete("mode");
    url.hash = "";
    return url.toString();
  } catch {
    return `${window.location.origin || ""}${window.location.pathname || ""}?profile=${encodeURIComponent(slug)}`;
  }
}
function setProfileInUrl(slug, mode = "manga", replace = false) {
  try {
    const url = new URL(window.location.href);
    if (slug) url.searchParams.set("profile", slug); else url.searchParams.delete("profile");
    if (slug && mode === "expenses") url.searchParams.set("mode", "expenses");
    else url.searchParams.delete("mode");
    url.hash = "";
    const method = replace ? "replaceState" : "pushState";
    if (window.history?.[method]) window.history[method]({}, "", url.toString());
    else window.location.hash = slug ? `#/profile/${slug}` : "";
  } catch { window.location.hash = slug ? `#/profile/${slug}` : ""; }
}
function timeAgo(ts) {
  if (!ts) return "";
  const d = Date.now() - ts, m = Math.floor(d / 60000), h = Math.floor(d / 3600000), day = Math.floor(d / 86400000);
  if (m < 1) return "just now"; if (m < 60) return `${m}m ago`; if (h < 24) return `${h}h ago`; return `${day}d ago`;
}
function fmtCurrency(n) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 }).format(n || 0);
}
function currentMonthKey() {
  const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function monthLabel(key) {
  const [y, m] = key.split("-");
  return new Date(+y, +m - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}
function daysInMonth(key) {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m, 0).getDate();
}
function pad2(i) { return String(i + 1).padStart(2, "0"); }

async function loadProfiles() {
  let profiles = await db.get(PROFILES_KEY);
  if (!Array.isArray(profiles)) profiles = [];
  const legacy = await db.get(LEGACY_KEY);
  if (Array.isArray(legacy) && legacy.length > 0 && profiles.length === 0) {
    const slug = "my-list";
    profiles = [{ id: uid(), slug, name: "My List", createdAt: Date.now() }];
    await db.set(PROFILES_KEY, profiles);
    await db.set(entriesKey(slug), legacy);
  }
  return profiles;
}
async function saveProfiles(profiles) { await db.set(PROFILES_KEY, profiles); }
async function deleteProfile(slug) {
  const profiles = await loadProfiles();
  const next = profiles.filter(p => p.slug !== slug);
  await saveProfiles(next);
  await db.set(entriesKey(slug), []);
  return next;
}
async function ensureProfile(slug, name) {
  const profiles = await loadProfiles();
  if (profiles.some(p => p.slug === slug)) return profiles;
  const next = [...profiles, { id: uid(), slug, name: name || formatSlugName(slug), createdAt: Date.now() }];
  await saveProfiles(next); return next;
}
function uniqueSlug(base, profiles) {
  let slug = slugify(base);
  if (!profiles.some(p => p.slug === slug)) return slug;
  let n = 2; while (profiles.some(p => p.slug === `${slug}-${n}`)) n++;
  return `${slug}-${n}`;
}

function copyText(text) {
  try { return navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand("copy"); document.body.removeChild(ta);
    return Promise.resolve();
  }
}

/* ──────────────────────────────── Theme ─────────────────────────────────── */
function useTheme() {
  const [theme, setTheme] = useState(() => {
    try {
      const stored = localStorage.getItem(THEME_KEY);
      if (stored === "dark" || stored === "light") return stored;
      return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    } catch { return "light"; }
  });
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch {}
  }, [theme]);
  const toggle = useCallback(() => setTheme(t => (t === "dark" ? "light" : "dark")), []);
  return [theme, toggle];
}

/* ─────────────────────────── Shared components ──────────────────────────── */
function Sheet({ title, sub, onClose, children }) {
  useEffect(() => {
    const h = e => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="sheet-wrap">
      <div className="sheet-back" onClick={onClose} />
      <div className="sheet scroll" role="dialog" aria-label={typeof title === "string" ? title : "Dialog"}>
        <div className="sheet-bar" />
        <div className="sheet-head">
          <div>
            <h2 className="sheet-title">{title}</h2>
            {sub && <p className="sheet-sub">{sub}</p>}
          </div>
          <button className="iconbtn" onClick={onClose} aria-label="Close"><X size={14} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Menu({ open, onClose, children }) {
  if (!open) return null;
  return (
    <>
      <div className="menu-back" onClick={onClose} />
      <div className="menu">{children}</div>
    </>
  );
}

function StarRating({ value = 0, onChange, size = 14 }) {
  const [hov, setHov] = useState(0);
  return (
    <div className="stars">
      {[1, 2, 3, 4, 5].map(n => (
        <button key={n} aria-label={`Rate ${n} of 5`}
          onMouseEnter={() => setHov(n)} onMouseLeave={() => setHov(0)}
          onClick={() => onChange(n === value ? 0 : n)}>
          <Star size={size} style={{
            color: n <= (hov || value) ? "var(--red)" : "var(--line-2)",
            fill:  n <= (hov || value) ? "var(--red)" : "transparent",
            transition: "color 0.1s, fill 0.1s"
          }} />
        </button>
      ))}
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div className="field">
      <label className="field-label">{label}</label>
      {children}
    </div>
  );
}

/* ─────────────────────────── Header shell ───────────────────────────────── */
function HeaderShell({ glyph, ledger, title, sub, onBack, mode, onSwitchMode, theme, onToggleTheme, shareLink, actions, children, tabsRow }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await copyText(shareLink);
    setCopied(true); setTimeout(() => setCopied(false), 1800);
  };
  return (
    <header className="hdr">
      <div className="hdr-inner">
        <div className="hdr-top">
          <button className="backbtn" onClick={onBack}><ChevronLeft size={12} /> Profiles</button>
          <div className="hdr-top-spacer" />
          {onSwitchMode && (
            <div className="modeswitch" title="Switch between reading list and expense ledger">
              <button className={`msw-btn ${mode === "manga" ? "on" : ""}`} onClick={() => onSwitchMode("manga")}>List</button>
              <button className={`msw-btn ${mode === "expenses" ? "on" : ""}`} onClick={() => onSwitchMode("expenses")}>Ledger</button>
            </div>
          )}
          {actions}
          {shareLink && (
            <button className="iconbtn ghost" title={copied ? "Copied!" : "Copy share link"} onClick={copy}>
              {copied ? <Check size={14} style={{ color: "var(--green)" }} /> : <Copy size={14} />}
            </button>
          )}
          <button className="iconbtn ghost" title="Toggle light / dark" onClick={onToggleTheme}>
            {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        </div>
        <div className="hdr-main">
          <div className="brand">
            <div className={`brand-mark ${ledger ? "ledger" : ""}`}>{glyph}</div>
            <div style={{ minWidth: 0 }}>
              <h1 className="brand-title">{title}</h1>
              <p className="brand-sub">{sub}</p>
            </div>
          </div>
          <div className="hdr-fill">{children}</div>
        </div>
        {tabsRow}
      </div>
    </header>
  );
}

/* ─────────────────────────── Profile picker ─────────────────────────────── */
function ProfilePicker({ onSelect, theme, onToggleTheme }) {
  const [profiles,   setProfiles]   = useState([]);
  const [ready,      setReady]      = useState(false);
  const [name,       setName]       = useState("");
  const [err,        setErr]        = useState("");
  const [creating,   setCreating]   = useState(false);
  const [delConfirm, setDelConfirm] = useState(null);
  const [mode,       setMode]       = useState("manga");
  const delRef = useRef(null);

  useEffect(() => {
    (async () => { setProfiles(await loadProfiles()); setReady(true); })();
  }, []);

  const createProfile = async () => {
    const trimmed = name.trim();
    if (!trimmed) { setErr("Give the profile a name first."); return; }
    setCreating(true);
    const slug = uniqueSlug(trimmed, profiles);
    const profile = { id: uid(), slug, name: trimmed, createdAt: Date.now() };
    await saveProfiles([profile, ...profiles]);
    await db.set(entriesKey(slug), []);
    onSelect(slug, mode);
  };

  const removeProfile = async (slug, e) => {
    e.stopPropagation();
    if (delConfirm !== slug) {
      setDelConfirm(slug); clearTimeout(delRef.current);
      delRef.current = setTimeout(() => setDelConfirm(null), 3000);
      return;
    }
    setDelConfirm(null);
    setProfiles(await deleteProfile(slug));
  };

  return (
    <div className="pp scroll">
      <div className="pp-inner">
        <div className="pp-corner">
          <button className="iconbtn" title="Toggle light / dark" onClick={onToggleTheme}>
            {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        </div>
        <div className="pp-kanji">シンドリア・リスト</div>

        <p className="pp-issue">Personal index · Vol. 01</p>
        <h1 className="pp-title">Sindria<br /><em>List</em></h1>
        <div className="pp-rule" />
        <div className="pp-rule2" />
        <p className="pp-tag">
          Track what you read and what you spend. Every profile keeps its own
          lists, its own ledger, and its own shareable link — no accounts, no fuss.
        </p>

        <div className="pp-modes">
          <button className={`pp-mode ${mode === "manga" ? "on" : ""}`} onClick={() => setMode("manga")}>
            <BookOpen size={18} className="glyph" />
            <span className="pp-mode-title">Reading list</span>
            <span className="pp-mode-sub">Chapters, progress & ratings</span>
          </button>
          <button className={`pp-mode ledger ${mode === "expenses" ? "on" : ""}`} onClick={() => setMode("expenses")}>
            <Wallet size={18} className="glyph" />
            <span className="pp-mode-title">Expense ledger</span>
            <span className="pp-mode-sub">Monthly income & spending</span>
          </button>
        </div>

        {!ready ? (
          <div className="spinner" />
        ) : (
          <>
            {profiles.length > 0 && (
              <div className="pp-rows">
                <div className="pp-sec-label">
                  <span>Profiles — tap to open</span>
                  <span>{profiles.length} on file</span>
                </div>
                {profiles.map((p, i) => (
                  <div key={p.id} className="pp-row rise" style={{ animationDelay: `${i * 40}ms` }}>
                    <button className="pp-row-open" onClick={() => onSelect(p.slug, mode)}>
                      <span className="pp-row-idx">{pad2(i)}</span>
                      <span className="pp-row-name">{p.name}</span>
                      <span className="leader" />
                      <span className="pp-row-slug">?profile={p.slug}</span>
                      <span className="pp-row-arrow"><ArrowRight size={13} /></span>
                    </button>
                    <button
                      className={`pp-del ${delConfirm === p.slug ? "confirm" : ""}`}
                      title={delConfirm === p.slug ? "Tap again to delete" : "Delete profile"}
                      onClick={e => removeProfile(p.slug, e)}>
                      {delConfirm === p.slug ? <Check size={14} /> : <Trash2 size={14} />}
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="pp-new">
              <span className="microlabel" style={{ color: "var(--red)" }}>
                {profiles.length ? "New profile" : "Create your first profile"}
              </span>
              <div className="row">
                <input className="inp" placeholder="e.g. Alex, Jamie, Main…" value={name}
                  onChange={e => { setName(e.target.value); setErr(""); }}
                  onKeyDown={e => e.key === "Enter" && createProfile()} />
                <button className="btn btn-red" disabled={creating} onClick={createProfile}>
                  <Plus size={13} /> Create
                </button>
              </div>
              {err && <p className="form-err">{err}</p>}
            </div>

            <div className="pp-foot">
              <span>Sindria List</span>
              <span>Shared storage · updates live</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ─────────────────────────── Empty state ────────────────────────────────── */
function EmptyState({ tab, searching }) {
  const MAP = {
    search:  { Icon: Search,    title: "No matches here",        body: "Nothing in this tab matches your search." },
    reading: { Icon: BookOpen,  title: "Nothing on the shelf",   body: "Hit Add (or press N) to start tracking a title." },
    read:    { Icon: BookCheck, title: "Nothing finished yet",   body: "Finish a title and it lands here for rating." },
    dropped: { Icon: BookX,     title: "No dropped titles",      body: "The graveyard is empty. Long may it stay so." },
  };
  const { Icon, title, body } = searching ? MAP.search : (MAP[tab] || MAP.reading);
  return (
    <div className="empty rise">
      <div className="empty-glyph"><Icon size={40} strokeWidth={1} style={{ color: "var(--line-2)" }} /></div>
      <p className="empty-title">{title}</p>
      <p className="empty-body">{body}</p>
    </div>
  );
}

/* ─────────────────────────── Manga card ─────────────────────────────────── */
/* ─────────────────────────── Cover lookup (AniList, free, no key) ───────── */
async function searchManga(title) {
  const query = `query ($s: String) { Page(perPage: 6) { media(search: $s, type: MANGA) {
    id title { english romaji } chapters coverImage { large } } } }`;
  const res = await fetch("https://graphql.anilist.co", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query, variables: { s: title } }),
  });
  if (!res.ok) throw new Error("Lookup failed");
  const json = await res.json();
  return (json?.data?.Page?.media || []).map(m => ({
    id: m.id,
    name: m.title.english || m.title.romaji,
    coverUrl: m.coverImage?.large || "",
    chapters: m.chapters || null,
  }));
}

function CoverPicker({ title, onPick }) {
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const lastTitle = useRef("");
  useEffect(() => { if (title.trim() !== lastTitle.current) setResults(null); }, [title]);
  const run = async () => {
    if (!title.trim()) return;
    setLoading(true); setErr(""); lastTitle.current = title.trim();
    try {
      const r = await searchManga(title.trim());
      setResults(r);
      if (r.length === 0) setErr("No matches — try another spelling or paste a URL.");
    } catch { setErr("Couldn't reach the cover search. Paste a URL instead."); }
    setLoading(false);
  };
  return (
    <div style={{ marginTop: 6 }}>
      <button type="button" className="btn" disabled={!title.trim() || loading} onClick={run}>
        <Search size={12} /> {loading ? "Searching…" : "Find cover automatically"}
      </button>
      {err && <p className="form-err">{err}</p>}
      {results && results.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginTop: 8 }}>
          {results.map(r => (
            <button key={r.id} type="button" title={r.name}
              onClick={() => { onPick(r); setResults(null); }}
              style={{ padding: 0, border: "1px solid var(--line, currentColor)", background: "none", cursor: "pointer", textAlign: "left", borderRadius: 4, overflow: "hidden" }}>
              <img src={r.coverUrl} alt={r.name} style={{ width: "100%", aspectRatio: "2/3", objectFit: "cover", display: "block" }} />
              <span style={{ display: "block", fontSize: 10, padding: "3px 4px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {r.name}{r.chapters ? ` · ${r.chapters} ch` : ""}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function MangaCard({ item, idx, onUpdate, onDelete, onEdit, onMoveRead }) {
  const [flash,   setFlash]   = useState(null);
  const [chEdit,  setChEdit]  = useState(false);
  const [chDraft, setChDraft] = useState("");
  const [imgFail, setImgFail] = useState(false);

  const done   = item.totalChapters > 0 && item.currentChapter >= item.totalChapters;
  const pct    = item.totalChapters > 0 ? Math.min(100, (item.currentChapter / item.totalChapters) * 100) : 0;
  const filled = item.totalChapters > 0 ? Math.round((pct / 100) * 12) : 0;

  const bump = (dir) => {
    if (dir > 0 && done) return;
    if (dir < 0 && item.currentChapter <= 0) return;
    setFlash(dir > 0 ? "plus" : "minus");
    setTimeout(() => setFlash(null), 320);
    onUpdate({ ...item, currentChapter: item.currentChapter + dir, lastUpdated: Date.now() });
  };

  const startChEdit = () => { setChDraft(String(item.currentChapter)); setChEdit(true); };
  const commitCh = () => {
    const n = parseInt(chDraft, 10);
    if (!isNaN(n) && n >= 0) {
      const v = item.totalChapters > 0 ? Math.min(n, item.totalChapters) : n;
      if (v !== item.currentChapter) onUpdate({ ...item, currentChapter: v, lastUpdated: Date.now() });
    }
    setChEdit(false);
  };

  const smallBtn = { width: 28, height: 28 };
  const fallbackLetter = ((item.title || "?").trim().charAt(0) || "?").toUpperCase();

  return (
    <article className="mcard rise" style={{ animationDelay: `${Math.min(idx, 12) * 30}ms` }}>
      <span className="mcard-idx">{pad2(idx)}</span>
      <div className="mcard-cover">
        {item.coverUrl && !imgFail
          ? <img src={item.coverUrl} alt={item.title} onError={() => setImgFail(true)} />
          : <span className="fb">{fallbackLetter}</span>}
      </div>

      <div className="mcard-body">
        <div className="mcard-top">
          {item.readUrl
            ? <a href={item.readUrl} target="_blank" rel="noopener noreferrer" className="mcard-title lc2" title="Open reading site">{item.title}</a>
            : <p className="mcard-title lc2">{item.title}</p>}
          <div className="mcard-acts">
            <button className="iconbtn ghost" style={smallBtn} title="Edit entry" onClick={onEdit}><Edit2 size={12} /></button>
            <button className="iconbtn ghost danger" style={smallBtn} title="Delete (undo available)" onClick={() => onDelete(item)}><Trash2 size={12} /></button>
          </div>
        </div>

        <div className="mcard-meta">
          {chEdit ? (
            <input className="ch-input" autoFocus type="number" min="0" value={chDraft}
              onChange={e => setChDraft(e.target.value)}
              onBlur={commitCh}
              onKeyDown={e => {
                if (e.key === "Enter") commitCh();
                if (e.key === "Escape") setChEdit(false);
              }} />
          ) : (
            <button className="ch-btn" title="Click to set exact chapter" onClick={startChEdit}>
              ch <b>{item.currentChapter}</b>{item.totalChapters > 0 ? ` / ${item.totalChapters}` : ""}
            </button>
          )}
          {item.status === "reading" && item.lastUpdated && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <Clock size={9} />{timeAgo(item.lastUpdated)}
            </span>
          )}
          {done && <span className="stamp">Complete</span>}
        </div>

        <div className="mcard-foot">
          {item.totalChapters > 0
            ? <div className="ticks" title={`${Math.round(pct)}%`}>
                {Array.from({ length: 12 }, (_, i) => <span key={i} className={i < filled ? "on" : ""} />)}
              </div>
            : <div style={{ flex: 1 }} />}
          <div className="mcard-ctrl">
            {item.status === "read" ? (
              <StarRating value={item.rating || 0} onChange={r => onUpdate({ ...item, rating: r })} />
            ) : (
              <>
                {done && <button className="markread" onClick={() => onMoveRead(item.id)}>✓ Mark read</button>}
                <button className={`stepbtn ${flash === "minus" ? "flash" : ""}`} disabled={item.currentChapter <= 0}
                  title="−1 chapter" onClick={() => bump(-1)}><Minus size={13} /></button>
                <button className={`stepbtn ${flash === "plus" ? "flash" : ""}`} disabled={!!done}
                  title="+1 chapter" onClick={() => bump(1)}><Plus size={13} /></button>
              </>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

/* ─────────────────────────── Add (multi) modal ──────────────────────────── */
function AddModal({ onClose, onSaveAll, existing = [] }) {
  const blank = () => ({ id: uid(), title: "", coverUrl: "", readUrl: "", currentChapter: "", totalChapters: "", status: "reading" });
  const [entries, setEntries] = useState([blank()]);
  const [current, setCurrent] = useState(0);

  const cur = entries[current] || blank();
  const updateCur = (k, v) => setEntries(prev => prev.map((e, i) => (i === current ? { ...e, [k]: v } : e)));

  const hasCurrent  = !!cur.title.trim();
  const totalQueued = entries.filter(e => e.title.trim()).length;
  const dupe = hasCurrent && existing.find(e => (e.title || "").trim().toLowerCase() === cur.title.trim().toLowerCase());

  const addNext = () => {
    if (!hasCurrent) return;
    if (current === entries.length - 1) {
      setEntries(prev => [...prev, blank()]);
      setCurrent(current + 1);
    } else setCurrent(current + 1);
  };

  const finish = () => {
    const all = entries.filter(e => e.title.trim()).map(e => ({
      ...e,
      title: e.title.trim(),
      currentChapter: parseInt(e.currentChapter, 10) || 0,
      totalChapters:  e.totalChapters ? parseInt(e.totalChapters, 10) : null,
    }));
    if (all.length === 0) { onClose(); return; }
    onSaveAll(all);
  };

  const removeEntry = (idx) => {
    if (entries.length === 1) { setEntries([blank()]); return; }
    const next = entries.filter((_, i) => i !== idx);
    setEntries(next);
    setCurrent(Math.min(current, next.length - 1));
  };

  return (
    <Sheet title="Add titles" sub="Queue several, save them in one go" onClose={onClose}>
      {entries.length > 1 && (
        <div className="pillrow">
          {entries.map((e, i) => (
            <button key={e.id}
              className={`pill ${i === current ? "cur" : e.title.trim() ? "filled" : ""}`}
              onClick={() => setCurrent(i)}>
              {pad2(i)} {e.title.trim() || "empty"}
            </button>
          ))}
        </div>
      )}

      <Field label={`Entry ${pad2(current)} — Title *`}>
        <input className="inp" placeholder="e.g. Berserk" value={cur.title} autoFocus
          onChange={e => updateCur("title", e.target.value)}
          onKeyDown={e => { if (e.key === "Enter" && hasCurrent) addNext(); }} />
        {dupe && <p className="form-err">Already on your list ({dupe.status}).</p>}
      </Field>
      <Field label="Cover image URL">
        <input className="inp" placeholder="https://…" value={cur.coverUrl} onChange={e => updateCur("coverUrl", e.target.value)} />
        <CoverPicker title={cur.title} onPick={r => {
          setEntries(prev => prev.map((e, i) => i === current ? { ...e, coverUrl: r.coverUrl, totalChapters: e.totalChapters || (r.chapters ? String(r.chapters) : "") } : e));
        }} />
      </Field>
      <Field label="Read URL">
        <input className="inp" placeholder="Link to the reading site" value={cur.readUrl} onChange={e => updateCur("readUrl", e.target.value)} />
      </Field>
      <div className="field-grid">
        <Field label="Current ch.">
          <input className="inp" type="number" min="0" placeholder="0" value={cur.currentChapter} onChange={e => updateCur("currentChapter", e.target.value)} />
        </Field>
        <Field label="Total chs.">
          <input className="inp" type="number" min="0" placeholder="?" value={cur.totalChapters} onChange={e => updateCur("totalChapters", e.target.value)} />
        </Field>
      </div>
      <Field label="Status">
        <select className="inp" value={cur.status} onChange={e => updateCur("status", e.target.value)}>
          <option value="reading">Reading</option>
          <option value="read">Read</option>
          <option value="dropped">Dropped</option>
        </select>
      </Field>

      {totalQueued > 0 && (
        <div className="queue-note">
          <Check size={13} />
          {totalQueued} {totalQueued === 1 ? "title" : "titles"} queued & ready
        </div>
      )}

      <div className="sheet-actions">
        {entries.length > 1 && (
          <button className="iconbtn danger" style={{ height: "auto" }} title="Remove this entry" onClick={() => removeEntry(current)}>
            <Trash2 size={14} />
          </button>
        )}
        <button className="btn grow" disabled={!hasCurrent} onClick={addNext}>
          <Plus size={13} /> Queue next
        </button>
        <button className="btn btn-red grow2" disabled={totalQueued === 0} onClick={finish}>
          Save all{totalQueued > 0 ? ` (${totalQueued})` : ""}
        </button>
      </div>
    </Sheet>
  );
}

/* ─────────────────────────── Edit modal ─────────────────────────────────── */
function EditModal({ initial, onClose, onSave }) {
  const [f, setF] = useState({
    ...initial,
    currentChapter: String(initial.currentChapter ?? ""),
    totalChapters:  initial.totalChapters ? String(initial.totalChapters) : ""
  });
  const [err, setErr] = useState("");
  const field = (k, v) => { setF(p => ({ ...p, [k]: v })); if (k === "title") setErr(""); };
  const save = () => {
    if (!f.title.trim()) { setErr("Title is required."); return; }
    onSave({
      ...f,
      title: f.title.trim(),
      currentChapter: parseInt(f.currentChapter, 10) || 0,
      totalChapters:  f.totalChapters ? parseInt(f.totalChapters, 10) : null
    });
  };
  return (
    <Sheet title="Edit entry" sub={initial.title} onClose={onClose}>
      <Field label="Title *">
        <input className="inp" placeholder="e.g. Berserk" value={f.title} onChange={e => field("title", e.target.value)} />
        {err && <p className="form-err">{err}</p>}
      </Field>
      <Field label="Cover image URL">
        <input className="inp" placeholder="https://…" value={f.coverUrl || ""} onChange={e => field("coverUrl", e.target.value)} />
        <CoverPicker title={f.title} onPick={r => setF(p => ({ ...p, coverUrl: r.coverUrl, totalChapters: p.totalChapters || (r.chapters ? String(r.chapters) : "") }))} />
      </Field>
      <Field label="Read URL">
        <input className="inp" placeholder="Link to the reading site" value={f.readUrl || ""} onChange={e => field("readUrl", e.target.value)} />
      </Field>
      <div className="field-grid">
        <Field label="Current ch.">
          <input className="inp" type="number" min="0" placeholder="0" value={f.currentChapter} onChange={e => field("currentChapter", e.target.value)} />
        </Field>
        <Field label="Total chs.">
          <input className="inp" type="number" min="0" placeholder="?" value={f.totalChapters} onChange={e => field("totalChapters", e.target.value)} />
        </Field>
      </div>
      <Field label="Status">
        <select className="inp" value={f.status} onChange={e => field("status", e.target.value)}>
          <option value="reading">Reading</option>
          <option value="read">Read</option>
          <option value="dropped">Dropped</option>
        </select>
      </Field>
      <button className="btn btn-red btn-wide" style={{ marginTop: 8 }} onClick={save}>Save changes</button>
    </Sheet>
  );
}

/* ─────────────────────────── Settings sheet ─────────────────────────────── */
function SettingsSheet({ onClose, entries, setEntries, profileSlug, profileName, onSwitchProfile, onDeleteProfile, showToast }) {
  const fileRef = useRef();
  const [copied, setCopied] = useState(false);
  const [delProfile, setDelProfile] = useState(false);
  const delProfileRef = useRef(null);
  const profileLink = getProfileLink(profileSlug);

  const removeThisProfile = async () => {
    if (!delProfile) {
      setDelProfile(true); clearTimeout(delProfileRef.current);
      delProfileRef.current = setTimeout(() => setDelProfile(false), 3000);
      return;
    }
    onClose(); await onDeleteProfile();
  };

  const exportData = () => {
    const blob = new Blob([JSON.stringify(entries, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = `sindria-list-${profileSlug}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
    showToast("Exported backup file");
    onClose();
  };

  const importData = e => {
    const file = e.target.files[0]; if (!file) return;
    const r = new FileReader();
    r.onload = ev => {
      try {
        const d = JSON.parse(ev.target.result);
        if (Array.isArray(d)) { setEntries(d); showToast(`Imported ${d.length} entries`); onClose(); }
        else showToast("Import failed — not a valid backup");
      } catch { showToast("Import failed — not a valid backup"); }
    };
    r.readAsText(file);
  };

  const [filling, setFilling] = useState(false);
  const fillCovers = async () => {
    const missing = entries.filter(e => !e.coverUrl);
    if (missing.length === 0) { showToast("Every title already has a cover"); return; }
    setFilling(true);
    const found = {};
    for (const e of missing) {
      try {
        const [best] = await searchManga(e.title);
        if (best?.coverUrl) found[e.id] = best;
      } catch {}
      await new Promise(r => setTimeout(r, 700)); // stay under the search rate limit
    }
    setEntries(prev => prev.map(e => found[e.id]
      ? { ...e, coverUrl: found[e.id].coverUrl, totalChapters: e.totalChapters || found[e.id].chapters || null }
      : e));
    setFilling(false);
    showToast(`Found covers for ${Object.keys(found).length} of ${missing.length} titles`);
  };

  const copyLink = async () => {
    await copyText(profileLink);
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Sheet title="Settings" sub={`Profile — ${profileName}`} onClose={onClose}>
      <div className="linkbox">
        <b>Share link</b>
        {profileLink}
      </div>

      <button className="setrow" onClick={copyLink}>
        {copied ? <Check size={17} style={{ color: "var(--green)", flexShrink: 0 }} /> : <Copy size={17} style={{ color: "var(--red)", flexShrink: 0 }} />}
        <span>
          <span className="setrow-title">{copied ? "Link copied!" : "Copy profile link"}</span>
          <span className="setrow-sub" style={{ display: "block" }}>Anyone with the link sees this profile</span>
        </span>
      </button>

      <button className="setrow" onClick={() => { onClose(); onSwitchProfile(); }}>
        <Users size={17} style={{ color: "var(--red)", flexShrink: 0 }} />
        <span>
          <span className="setrow-title">Switch profile</span>
          <span className="setrow-sub" style={{ display: "block" }}>Back to the cover page</span>
        </span>
      </button>

      <button className="setrow" onClick={fillCovers} disabled={filling}>
        <Search size={17} style={{ color: "var(--red)", flexShrink: 0 }} />
        <span>
          <span className="setrow-title">{filling ? "Finding covers…" : "Fill missing covers"}</span>
          <span className="setrow-sub" style={{ display: "block" }}>Looks up a cover for every title that has none</span>
        </span>
      </button>

      <button className="setrow" onClick={exportData}>
        <Download size={17} style={{ color: "var(--red)", flexShrink: 0 }} />
        <span>
          <span className="setrow-title">Export data</span>
          <span className="setrow-sub" style={{ display: "block" }}>Download this profile's list as JSON</span>
        </span>
      </button>

      <button className="setrow" onClick={() => fileRef.current.click()}>
        <Upload size={17} style={{ color: "var(--red)", flexShrink: 0 }} />
        <span>
          <span className="setrow-title">Import data</span>
          <span className="setrow-sub" style={{ display: "block" }}>Restore from a JSON backup (replaces the list)</span>
        </span>
      </button>
      <input ref={fileRef} type="file" accept=".json" style={{ display: "none" }} onChange={importData} />

      <button className={`setrow danger ${delProfile ? "confirm" : ""}`} onClick={removeThisProfile}>
        {delProfile ? <Check size={17} style={{ color: "var(--red)", flexShrink: 0 }} /> : <Trash2 size={17} style={{ color: "var(--red)", flexShrink: 0 }} />}
        <span>
          <span className="setrow-title" style={{ color: delProfile ? "var(--red)" : undefined }}>
            {delProfile ? "Tap again to confirm" : "Delete this profile"}
          </span>
          <span className="setrow-sub" style={{ display: "block" }}>Removes the profile and every entry in it</span>
        </span>
      </button>

      <p className="microlabel" style={{ marginTop: 14, textAlign: "center" }}>
        {entries.length} {entries.length === 1 ? "entry" : "entries"} on file · {profileName}
      </p>
    </Sheet>
  );
}

/* ─────────────────────────── Manga list app ─────────────────────────────── */
const TABS = [
  { id: "reading", label: "Reading", Icon: BookOpen  },
  { id: "read",    label: "Read",    Icon: BookCheck },
  { id: "dropped", label: "Dropped", Icon: BookX     },
];
const SORTS = [
  { id: "recent",   label: "Recently updated" },
  { id: "title",    label: "Title A–Z"        },
  { id: "rating",   label: "Rating"           },
  { id: "progress", label: "Progress"         },
];

function MangaApp({ profileSlug, profileName, onSwitchProfile, onDeleteProfile, onSwitchMode, theme, onToggleTheme, showToast }) {
  const [entries,  setEntries]  = useState([]);
  const [tab,      setTab]      = useState("reading");
  const [search,   setSearch]   = useState("");
  const [sort,     setSort]     = useState(() => { try { return localStorage.getItem(SORT_KEY) || "recent"; } catch { return "recent"; } });
  const [sortOpen, setSortOpen] = useState(false);
  const [modal,    setModal]    = useState(null); // null | "add" | { edit: item }
  const [settings, setSettings] = useState(false);
  const [ready,    setReady]    = useState(false);
  const canSaveRef = useRef(false);
  const searchRef  = useRef(null);
  const touchRef   = useRef(null);
  const storageKey = entriesKey(profileSlug);

  useEffect(() => {
    let cancelled = false; canSaveRef.current = false; setReady(false);
    (async () => {
      await ensureProfile(profileSlug);
      const d = await db.get(storageKey);
      if (!cancelled) { setEntries(Array.isArray(d) ? d : []); canSaveRef.current = true; setReady(true); }
    })();
    return () => { cancelled = true; canSaveRef.current = false; };
  }, [profileSlug, storageKey]);

  useEffect(() => {
    if (!ready || !canSaveRef.current) return;
    db.set(storageKey, entries);
  }, [entries, ready, storageKey]);

  useEffect(() => { try { localStorage.setItem(SORT_KEY, sort); } catch {} }, [sort]);

  const editEntry = useCallback((data) => {
    setEntries(prev => prev.map(e => (e.id === data.id ? { ...e, ...data } : e)));
    setModal(null);
  }, []);

  const addMany = useCallback((items) => {
    const newEntries = items.map(item => ({ id: uid(), addedAt: Date.now(), lastUpdated: Date.now(), rating: 0, ...item }));
    setEntries(prev => [...newEntries, ...prev]);
    setModal(null);
    showToast(`Added ${newEntries.length} ${newEntries.length === 1 ? "title" : "titles"}`);
  }, [showToast]);

  const updateEntry = useCallback(updated => setEntries(p => p.map(e => (e.id === updated.id ? updated : e))), []);
  const moveToRead  = useCallback(id => setEntries(p => p.map(e => (e.id === id ? { ...e, status: "read", lastUpdated: Date.now() } : e))), []);
  const removeEntry = useCallback((item) => {
    setEntries(p => p.filter(e => e.id !== item.id));
    showToast(`Deleted “${item.title}”`, () => setEntries(p => [item, ...p]));
  }, [showToast]);

  /* Keyboard shortcuts */
  useEffect(() => {
    const h = (e) => {
      if (modal || settings) return;
      const t = e.target;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if (typing) {
        if (e.key === "Escape" && t === searchRef.current) { setSearch(""); t.blur(); }
        return;
      }
      if (e.key === "/") { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === "1" || e.key === "2" || e.key === "3") setTab(TABS[+e.key - 1].id);
      else if (e.key === "n" || e.key === "N") setModal("add");
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [modal, settings]);

  /* Swipe between tabs on touch screens */
  const onTouchStart = (e) => { const t = e.touches[0]; touchRef.current = { x: t.clientX, y: t.clientY }; };
  const onTouchEnd = (e) => {
    if (!touchRef.current) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchRef.current.x, dy = t.clientY - touchRef.current.y;
    touchRef.current = null;
    if (Math.abs(dx) > 64 && Math.abs(dy) < 48) {
      const i = TABS.findIndex(x => x.id === tab);
      setTab(TABS[dx < 0 ? Math.min(TABS.length - 1, i + 1) : Math.max(0, i - 1)].id);
    }
  };

  const list = useMemo(() => {
    const filtered = entries.filter(e => e.status === tab && (!search || e.title.toLowerCase().includes(search.toLowerCase())));
    const pctOf = e => (e.totalChapters > 0 ? e.currentChapter / e.totalChapters : 0);
    switch (sort) {
      case "title":    return filtered.sort((a, b) => a.title.localeCompare(b.title));
      case "rating":   return filtered.sort((a, b) => (b.rating || 0) - (a.rating || 0));
      case "progress": return filtered.sort((a, b) => pctOf(b) - pctOf(a));
      default:         return filtered.sort((a, b) => (b.lastUpdated || b.addedAt || 0) - (a.lastUpdated || a.addedAt || 0));
    }
  }, [entries, tab, search, sort]);

  const counts = useMemo(() => ({
    reading: entries.filter(e => e.status === "reading").length,
    read:    entries.filter(e => e.status === "read").length,
    dropped: entries.filter(e => e.status === "dropped").length,
  }), [entries]);

  const stats = useMemo(() => {
    const chapters = entries.reduce((s, e) => s + (e.currentChapter || 0), 0);
    const rated = entries.filter(e => e.status === "read" && e.rating > 0);
    const avg = rated.length ? (rated.reduce((s, e) => s + e.rating, 0) / rated.length).toFixed(1) : null;
    return { chapters, avg };
  }, [entries]);

  const tabsRow = (
    <div className="tabrow">
      <div className="tabbar" role="tablist">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} role="tab" aria-selected={tab === id}
            className={`tb ${tab === id ? "on" : ""}`} onClick={() => setTab(id)}>
            <Icon size={13} />{label}
            <span className="tb-count">{counts[id]}</span>
          </button>
        ))}
      </div>
      <div className="menuwrap">
        <button className="addsmall" style={{ height: "100%" }} onClick={() => setSortOpen(o => !o)}>
          Sort <ChevronDown size={11} />
        </button>
        <Menu open={sortOpen} onClose={() => setSortOpen(false)}>
          {SORTS.map(s => (
            <button key={s.id} className={`menu-item ${sort === s.id ? "on" : ""}`}
              onClick={() => { setSort(s.id); setSortOpen(false); }}>
              {s.label}{sort === s.id && <Check size={12} />}
            </button>
          ))}
        </Menu>
      </div>
    </div>
  );

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <HeaderShell
        glyph="シ"
        title={<>Sindria <em>List</em></>}
        sub={`${profileName || formatSlugName(profileSlug)} · reading index`}
        onBack={onSwitchProfile}
        mode="manga"
        onSwitchMode={onSwitchMode}
        theme={theme}
        onToggleTheme={onToggleTheme}
        shareLink={getProfileLink(profileSlug)}
        actions={
          <button className="iconbtn ghost" title="Settings" onClick={() => setSettings(true)}>
            <Settings size={14} />
          </button>
        }
        tabsRow={tabsRow}
      >
        <div className="searchbox">
          <Search size={13} className="lead" />
          <input ref={searchRef} value={search} onChange={e => setSearch(e.target.value)} placeholder="Search titles…" />
          {search
            ? <button className="clear" onClick={() => setSearch("")} aria-label="Clear search"><X size={12} /></button>
            : <span className="slash">/</span>}
        </div>
        <button className="btn btn-red desk-add" style={{ padding: "8px 14px" }} onClick={() => setModal("add")}>
          <Plus size={13} /> Add
        </button>
      </HeaderShell>

      <main className="appmain scroll" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div className="list-wrap">
          {!ready ? (
            <div className="spinner" />
          ) : (
            <>
              {entries.length > 0 && (
                <div className="statline">
                  <span><b>{counts.reading}</b> reading</span>
                  <span><b>{stats.chapters}</b> chapters logged</span>
                  <span><b>{counts.read}</b> finished</span>
                  {stats.avg && <span className="r">★ <b className="r">{stats.avg}</b> avg</span>}
                </div>
              )}
              {list.length === 0
                ? <EmptyState tab={tab} searching={!!search} />
                : list.map((item, i) => (
                    <MangaCard key={item.id} item={item} idx={i}
                      onUpdate={updateEntry} onDelete={removeEntry} onMoveRead={moveToRead}
                      onEdit={() => setModal({ edit: item })} />
                  ))}
              <p className="kbd-hint">/ search · 1–3 tabs · n add · esc close</p>
            </>
          )}
        </div>
      </main>

      <button className="fab" onClick={() => setModal("add")} aria-label="Add titles"><Plus size={22} /></button>

      {modal === "add" && <AddModal onClose={() => setModal(null)} onSaveAll={addMany} existing={entries} />}
      {modal && modal.edit && <EditModal initial={modal.edit} onClose={() => setModal(null)} onSave={editEntry} />}
      {settings && (
        <SettingsSheet
          onClose={() => setSettings(false)}
          entries={entries}
          setEntries={data => { setEntries(data); setSettings(false); }}
          profileSlug={profileSlug}
          profileName={profileName}
          onSwitchProfile={onSwitchProfile}
          onDeleteProfile={onDeleteProfile}
          showToast={showToast}
        />
      )}
    </div>
  );
}

/* ─────────────────────────── Expenses (ledger) ──────────────────────────── */
const EXPENSE_CATEGORIES = [
  { id: "housing",       label: "Housing",       emoji: "🏠", color: "#5A6B9E" },
  { id: "food",          label: "Food",          emoji: "🍔", color: "#B98A2F" },
  { id: "transport",     label: "Transport",     emoji: "🚗", color: "#3F6E8C" },
  { id: "health",        label: "Health",        emoji: "💊", color: "#4C8A5F" },
  { id: "shopping",      label: "Shopping",      emoji: "🛍️", color: "#B24A6E" },
  { id: "utilities",     label: "Utilities",     emoji: "⚡", color: "#6B4A8C" },
  { id: "entertainment", label: "Entertainment", emoji: "🎬", color: "#C06B2F" },
  { id: "savings",       label: "Savings",       emoji: "🏦", color: "#2F7A6B" },
  { id: "other",         label: "Other",         emoji: "📦", color: "#8A8375" },
];
function getCategoryDef(id) { return EXPENSE_CATEGORIES.find(c => c.id === id) || EXPENSE_CATEGORIES[EXPENSE_CATEGORIES.length - 1]; }

function FinanceRow({ item, type, onDelete, onEdit, idx }) {
  const cat = type === "expense" ? getCategoryDef(item.category) : null;
  const smallBtn = { width: 28, height: 28 };
  return (
    <div className="lrow rise" style={{ animationDelay: `${Math.min(idx, 10) * 25}ms` }}>
      <span className="lrow-emoji">{cat ? cat.emoji : "💰"}</span>
      <div className="lrow-main">
        <span className="lrow-label">{item.label || item.source || "—"}</span>
        <span className="lrow-cat">
          {cat && <i style={{ background: cat.color }} />}
          {cat ? cat.label : "Income"}{item.note ? ` · ${item.note}` : ""}
        </span>
      </div>
      <span className="leader" />
      <span className={`lrow-amt ${type === "income" ? "income" : ""}`}>
        {type === "income" ? "+" : "−"}{fmtCurrency(item.amount)}
      </span>
      <div className="lrow-acts">
        <button className="iconbtn ghost" style={smallBtn} title="Edit" onClick={onEdit}><Edit2 size={12} /></button>
        <button className="iconbtn ghost danger" style={smallBtn} title="Delete (undo available)" onClick={() => onDelete(item)}><Trash2 size={12} /></button>
      </div>
    </div>
  );
}

function FinanceModal({ type, initial, onClose, onSave }) {
  const [amount,   setAmount]   = useState(initial ? String(initial.amount) : "");
  const [label,    setLabel]    = useState(initial?.label || initial?.source || "");
  const [note,     setNote]     = useState(initial?.note || "");
  const [category, setCategory] = useState(initial?.category || "other");
  const [err,      setErr]      = useState("");

  const save = () => {
    const n = parseFloat(amount);
    if (isNaN(n) || n <= 0) { setErr("Enter a valid amount."); return; }
    if (!label.trim()) { setErr(type === "expense" ? "Enter a description." : "Enter a source."); return; }
    const base = { amount: n, note: note.trim(), ...(initial ? { id: initial.id, addedAt: initial.addedAt } : {}) };
    if (type === "expense") onSave({ ...base, label: label.trim(), category });
    else onSave({ ...base, source: label.trim() });
  };

  return (
    <Sheet
      title={`${initial ? "Edit" : "Add"} ${type === "expense" ? "expense" : "income"}`}
      sub={type === "expense" ? "支出 — money out" : "収入 — money in"}
      onClose={onClose}>
      <Field label={type === "expense" ? "Description *" : "Source *"}>
        <input className="inp" autoFocus placeholder={type === "expense" ? "e.g. Rent, groceries…" : "e.g. Salary, freelance…"}
          value={label} onChange={e => { setLabel(e.target.value); setErr(""); }}
          onKeyDown={e => e.key === "Enter" && save()} />
      </Field>
      <Field label="Amount *">
        <input className="inp" type="number" min="0" step="0.01" placeholder="0.00"
          value={amount} onChange={e => { setAmount(e.target.value); setErr(""); }}
          onKeyDown={e => e.key === "Enter" && save()} />
      </Field>
      {type === "expense" && (
        <Field label="Category">
          <div className="catgrid">
            {EXPENSE_CATEGORIES.map(c => (
              <button key={c.id} className={`catchip ${category === c.id ? "on" : ""}`}
                style={{ "--catc": c.color }} onClick={() => setCategory(c.id)}>
                <span>{c.emoji}</span>{c.label}
              </button>
            ))}
          </div>
        </Field>
      )}
      <Field label="Note (optional)">
        <input className="inp" placeholder="Any extra detail…" value={note} onChange={e => setNote(e.target.value)} />
      </Field>
      {err && <p className="form-err">{err}</p>}
      <button className={`btn btn-wide ${type === "expense" ? "btn-red" : "btn-green"}`} style={{ marginTop: 8 }} onClick={save}>
        {initial ? "Save changes" : `Add ${type === "expense" ? "expense" : "income"}`}
      </button>
    </Sheet>
  );
}

function ExpensesApp({ profileSlug, profileName, onSwitchProfile, onSwitchMode, theme, onToggleTheme, showToast }) {
  const [data,      setData]      = useState({});
  const [monthKey,  setMonthKey]  = useState(currentMonthKey());
  const [monthOpen, setMonthOpen] = useState(false);
  const [ready,     setReady]     = useState(false);
  const [modal,     setModal]     = useState(null); // "addExpense" | "editExpense" | "addIncome" | "editIncome"
  const [editItem,  setEditItem]  = useState(null);
  const canSaveRef = useRef(false);
  const storageKey = expensesKey(profileSlug);

  useEffect(() => {
    let cancelled = false; canSaveRef.current = false; setReady(false);
    (async () => {
      const d = await db.get(storageKey);
      if (!cancelled) { setData(d && typeof d === "object" ? d : {}); canSaveRef.current = true; setReady(true); }
    })();
    return () => { cancelled = true; canSaveRef.current = false; };
  }, [storageKey]);

  useEffect(() => {
    if (!ready || !canSaveRef.current) return;
    db.set(storageKey, data);
  }, [data, ready, storageKey]);

  const monthData     = data[monthKey] || { income: [], expenses: [] };
  const totalIncome   = monthData.income.reduce((s, i) => s + (i.amount || 0), 0);
  const totalExpenses = monthData.expenses.reduce((s, e) => s + (e.amount || 0), 0);
  const balance       = totalIncome - totalExpenses;
  const savingRate    = totalIncome > 0 ? ((balance / totalIncome) * 100).toFixed(0) : 0;
  const isCurrentMonth = monthKey === currentMonthKey();

  const updateMonth = (mk, updater) => {
    setData(prev => {
      const cur = prev[mk] || { income: [], expenses: [] };
      return { ...prev, [mk]: updater(cur) };
    });
  };

  const addExpense = (item) => { updateMonth(monthKey, m => ({ ...m, expenses: [{ id: uid(), addedAt: Date.now(), ...item }, ...m.expenses] })); setModal(null); };
  const addIncome  = (item) => { updateMonth(monthKey, m => ({ ...m, income:  [{ id: uid(), addedAt: Date.now(), ...item }, ...m.income] })); setModal(null); };
  const updateExpense = (item) => updateMonth(monthKey, m => ({ ...m, expenses: m.expenses.map(e => (e.id === item.id ? item : e)) }));
  const updateIncome  = (item) => updateMonth(monthKey, m => ({ ...m, income:  m.income.map(i => (i.id === item.id ? item : i)) }));

  const removeItem = (kind, item) => {
    const mk = monthKey;
    updateMonth(mk, m => ({ ...m, [kind]: m[kind].filter(x => x.id !== item.id) }));
    showToast(`Deleted “${item.label || item.source}”`, () =>
      updateMonth(mk, m => ({ ...m, [kind]: [item, ...m[kind]] })));
  };

  const shiftMonth = useCallback((dir) => {
    setMonthKey(prev => {
      const [y, m] = prev.split("-").map(Number);
      const d = new Date(y, m - 1 + dir, 1);
      const next = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      return dir > 0 && next > currentMonthKey() ? prev : next;
    });
  }, []);

  /* Keyboard shortcuts */
  useEffect(() => {
    const h = (e) => {
      if (modal) return;
      const t = e.target;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if (typing) return;
      if (e.key === "[") shiftMonth(-1);
      else if (e.key === "]") shiftMonth(1);
      else if (e.key === "n" || e.key === "N") setModal("addExpense");
      else if (e.key === "i" || e.key === "I") setModal("addIncome");
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [modal, shiftMonth]);

  const months = useMemo(() => {
    const set = new Set(
      Object.keys(data).filter(k => {
        const d = data[k];
        return d && ((d.income && d.income.length) || (d.expenses && d.expenses.length));
      })
    );
    set.add(currentMonthKey());
    set.add(monthKey);
    return [...set].sort().reverse();
  }, [data, monthKey]);

  const catBreakdown = useMemo(() => {
    const map = {};
    monthData.expenses.forEach(e => { map[e.category] = (map[e.category] || 0) + (e.amount || 0); });
    return Object.entries(map).sort((a, b) => b[1] - a[1]).map(([id, amount]) => ({ ...getCategoryDef(id), amount }));
  }, [monthData]);

  const elapsed  = isCurrentMonth ? new Date().getDate() : daysInMonth(monthKey);
  const dailyAvg = totalExpenses > 0 ? totalExpenses / Math.max(1, elapsed) : 0;
  const topCat   = catBreakdown[0];
  const usedPct  = totalIncome > 0 ? Math.min(100, (totalExpenses / totalIncome) * 100) : 0;
  const barColor = totalExpenses > totalIncome ? "var(--red)" : usedPct > 80 ? "var(--amber)" : "var(--green)";

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <HeaderShell
        glyph="¥"
        ledger
        title={<>Sindria <em className="green">Ledger</em></>}
        sub={`${profileName || formatSlugName(profileSlug)} · 家計簿 kakeibo`}
        onBack={onSwitchProfile}
        mode="expenses"
        onSwitchMode={onSwitchMode}
        theme={theme}
        onToggleTheme={onToggleTheme}
        shareLink={getProfileLink(profileSlug, "expenses")}
      >
        <div style={{ flex: 1 }} />
        <div className="monthnav">
          <button className="navbtn" onClick={() => shiftMonth(-1)} title="Previous month ( [ )"><ChevronLeft size={14} /></button>
          <div className="menuwrap">
            <button className="monthlabel" onClick={() => setMonthOpen(o => !o)} title="Jump to a month">
              <Calendar size={11} /> {monthLabel(monthKey)} <ChevronDown size={11} />
            </button>
            <Menu open={monthOpen} onClose={() => setMonthOpen(false)}>
              {months.map(k => (
                <button key={k} className={`menu-item ${k === monthKey ? "on" : ""}`}
                  onClick={() => { setMonthKey(k); setMonthOpen(false); }}>
                  {monthLabel(k)}{k === monthKey && <Check size={12} />}
                </button>
              ))}
            </Menu>
          </div>
          <button className="navbtn" disabled={isCurrentMonth} onClick={() => shiftMonth(1)} title="Next month ( ] )"><ChevronRight size={14} /></button>
        </div>
      </HeaderShell>

      <main className="appmain scroll">
        <div className="list-wrap">
          {!ready ? (
            <div className="spinner" />
          ) : (
            <>
              <div className="statgrid">
                <div className="stat">
                  <div className="stat-label"><TrendingUp size={11} style={{ color: "var(--green)" }} /> In</div>
                  <p className="stat-value pos">{fmtCurrency(totalIncome)}</p>
                </div>
                <div className="stat">
                  <div className="stat-label"><TrendingDown size={11} style={{ color: "var(--red)" }} /> Out</div>
                  <p className="stat-value">{fmtCurrency(totalExpenses)}</p>
                </div>
                <div className="stat span2">
                  <div className="stat-label">Net</div>
                  <p className={`stat-value ${balance >= 0 ? "pos" : "neg"}`}>{fmtCurrency(balance)}</p>
                  {totalIncome > 0 && <p className="stat-sub">{savingRate}% of income kept</p>}
                </div>
              </div>

              {(totalExpenses > 0 || totalIncome > 0) && (
                <div className="statline" style={{ borderBottom: "none", paddingBottom: 0 }}>
                  <span><b>{fmtCurrency(dailyAvg)}</b> / day avg</span>
                  {topCat && <span>top: <b>{topCat.label.toLowerCase()}</b></span>}
                  <span><b>{monthData.expenses.length + monthData.income.length}</b> entries</span>
                </div>
              )}

              {totalIncome > 0 && (
                <div className="panel">
                  <div className="panel-head">
                    <span className="microlabel">Budget used</span>
                    <span className="microlabel" style={{ color: totalExpenses / totalIncome > 0.9 ? "var(--red)" : undefined }}>
                      {((totalExpenses / totalIncome) * 100).toFixed(0)}%
                    </span>
                  </div>
                  <div className="bar"><div style={{ width: `${usedPct}%`, background: barColor }} /></div>
                  {totalExpenses > totalIncome && (
                    <p className="overbudget"><AlertCircle size={11} /> Over budget by {fmtCurrency(totalExpenses - totalIncome)}</p>
                  )}
                </div>
              )}

              {catBreakdown.length > 0 && (
                <div className="panel">
                  <div className="panel-head">
                    <span className="microlabel" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <BarChart2 size={11} /> By category
                    </span>
                  </div>
                  {catBreakdown.map(c => {
                    const pct = totalExpenses > 0 ? ((c.amount / totalExpenses) * 100).toFixed(0) : 0;
                    return (
                      <div key={c.id} className="catrow">
                        <div className="catrow-top">
                          <span className="catrow-name"><span>{c.emoji}</span>{c.label}</span>
                          <span className="catrow-amt">{fmtCurrency(c.amount)} <span>({pct}%)</span></span>
                        </div>
                        <div className="track"><div style={{ width: `${pct}%`, background: c.color }} /></div>
                      </div>
                    );
                  })}
                </div>
              )}

              <section className="ledger-sec">
                <div className="ledger-sec-head">
                  <span className="ledger-sec-title"><TrendingUp size={12} style={{ color: "var(--green)" }} /> Income — 収入</span>
                  <button className="addsmall income" onClick={() => setModal("addIncome")}><Plus size={11} /> Add</button>
                </div>
                {monthData.income.length === 0
                  ? <div className="ledger-empty">No income logged for {monthLabel(monthKey)}</div>
                  : <div className="panel" style={{ padding: "3px 14px" }}>
                      {monthData.income.map((item, i) => (
                        <FinanceRow key={item.id} item={item} type="income" idx={i}
                          onDelete={() => removeItem("income", item)}
                          onEdit={() => { setEditItem(item); setModal("editIncome"); }} />
                      ))}
                    </div>}
              </section>

              <section className="ledger-sec">
                <div className="ledger-sec-head">
                  <span className="ledger-sec-title"><TrendingDown size={12} style={{ color: "var(--red)" }} /> Expenses — 支出</span>
                  <button className="addsmall expense" onClick={() => setModal("addExpense")}><Plus size={11} /> Add</button>
                </div>
                {monthData.expenses.length === 0
                  ? <div className="ledger-empty">No expenses recorded for {monthLabel(monthKey)}</div>
                  : <div className="panel" style={{ padding: "3px 14px" }}>
                      {monthData.expenses.map((item, i) => (
                        <FinanceRow key={item.id} item={item} type="expense" idx={i}
                          onDelete={() => removeItem("expenses", item)}
                          onEdit={() => { setEditItem(item); setModal("editExpense"); }} />
                      ))}
                    </div>}
              </section>

              <p className="kbd-hint">[ and ] switch months · n expense · i income</p>
            </>
          )}
        </div>
      </main>

      <button className="fab ledger" onClick={() => setModal("addExpense")} aria-label="Add expense"><Plus size={22} /></button>

      {(modal === "addExpense" || modal === "editExpense") && (
        <FinanceModal
          type="expense"
          initial={modal === "editExpense" ? editItem : null}
          onClose={() => { setModal(null); setEditItem(null); }}
          onSave={modal === "addExpense" ? addExpense : (item) => { updateExpense(item); setModal(null); setEditItem(null); }}
        />
      )}
      {(modal === "addIncome" || modal === "editIncome") && (
        <FinanceModal
          type="income"
          initial={modal === "editIncome" ? editItem : null}
          onClose={() => { setModal(null); setEditItem(null); }}
          onSave={modal === "addIncome" ? addIncome : (item) => { updateIncome(item); setModal(null); setEditItem(null); }}
        />
      )}
    </div>
  );
}

/* ─────────────────────────────── Root ───────────────────────────────────── */
function SindriaListRoot() {
  const [profileSlug, setProfileSlug] = useState(() => getProfileSlugFromUrl());
  const [appMode,     setAppMode]     = useState(() => getModeFromUrl());
  const [profileName, setProfileName] = useState("");
  const [theme, toggleTheme] = useTheme();

  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const showToast = useCallback((msg, undo) => {
    clearTimeout(toastTimer.current);
    setToast({ id: uid(), msg, undo });
    toastTimer.current = setTimeout(() => setToast(null), 5200);
  }, []);
  const dismissToast = useCallback(() => { clearTimeout(toastTimer.current); setToast(null); }, []);

  useEffect(() => {
    const sync = () => { setProfileSlug(getProfileSlugFromUrl()); setAppMode(getModeFromUrl()); };
    window.addEventListener("popstate", sync); window.addEventListener("hashchange", sync);
    return () => { window.removeEventListener("popstate", sync); window.removeEventListener("hashchange", sync); };
  }, []);

  useEffect(() => {
    if (!profileSlug) { setProfileName(""); return; }
    (async () => {
      const profiles = await ensureProfile(profileSlug);
      const p = profiles.find(x => x.slug === profileSlug);
      setProfileName(p?.name || formatSlugName(profileSlug));
    })();
  }, [profileSlug]);

  const selectProfile = (slug, mode = "manga") => {
    setProfileInUrl(slug, mode);
    setProfileSlug(slug); setAppMode(mode);
  };
  const switchMode = (mode) => {
    if (mode === appMode) return;
    if (profileSlug) setProfileInUrl(profileSlug, mode, true);
    setAppMode(mode);
  };
  const leaveProfile = () => { setProfileInUrl(null); setProfileSlug(null); };
  const deleteCurrentProfile = async () => { if (profileSlug) await deleteProfile(profileSlug); leaveProfile(); };

  return (
    <>
      {!profileSlug ? (
        <ProfilePicker onSelect={selectProfile} theme={theme} onToggleTheme={toggleTheme} />
      ) : appMode === "expenses" ? (
        <ExpensesApp
          profileSlug={profileSlug} profileName={profileName}
          onSwitchProfile={leaveProfile} onSwitchMode={switchMode}
          theme={theme} onToggleTheme={toggleTheme} showToast={showToast}
        />
      ) : (
        <MangaApp
          profileSlug={profileSlug} profileName={profileName}
          onSwitchProfile={leaveProfile} onDeleteProfile={deleteCurrentProfile} onSwitchMode={switchMode}
          theme={theme} onToggleTheme={toggleTheme} showToast={showToast}
        />
      )}

      {toast && (
        <div className="toast" key={toast.id} role="status">
          <span className="toast-msg">{toast.msg}</span>
          {toast.undo && (
            <button className="toast-undo" onClick={() => { toast.undo(); dismissToast(); }}>Undo</button>
          )}
          <button className="toast-x" onClick={dismissToast} aria-label="Dismiss"><X size={12} /></button>
        </div>
      )}
    </>
  );
}

export default function MangaLog() { return <SindriaListRoot />; }
