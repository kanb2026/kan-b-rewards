import { useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";
import "./App.css";

const SPIN_DURATION = 8;
const DEFAULTS = [
  { name: "5% DISCOUNT", icon: "🎁", chance: 10, enabled: true },
  { name: "WATER BOTTLE", icon: "🥤", chance: 20, enabled: true },
  { name: "10% DISCOUNT", icon: "💰", chance: 10, enabled: true },
  { name: "KAN-B T-SHIRT", icon: "👕", chance: 20, enabled: true },
  { name: "WALL CLOCK", icon: "🕒", chance: 15, enabled: true },
  { name: "BETTER LUCK NEXT TIME", icon: "🍀", chance: 25, enabled: true },
];
const toOffer = (r) => ({ id: r.id, name: r.name, icon: r.icon || "🎁", chance: Number(r.weight), enabled: !!r.enabled });
const toHistory = (r) => { const d = new Date(r.created_at); return { id: r.id, name: r.prize_name, icon: r.rewards?.icon || "🎁", date: d.toLocaleDateString(), time: d.toLocaleTimeString(), createdAt: r.created_at }; };

export default function App() {
  const [offers, setOffers] = useState([]);
  const [history, setHistory] = useState([]);
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [winner, setWinner] = useState(null);
  const [showLogin, setShowLogin] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const audioRef = useRef(null);
  const nodesRef = useRef([]);
  const rotationRef = useRef(0);
  const pendingRef = useRef(null);
  const timerRef = useRef(null);
  const completedRef = useRef(false);
  const today = new Date().toLocaleDateString();
  const todayHistory = history.filter((x) => x.date === today);

  async function loadOffers() {
    const { data, error } = await supabase.from("rewards").select("*").order("created_at");
    if (error) throw error;
    setOffers((data || []).map(toOffer));
  }
  async function loadHistory() {
    const { data, error } = await supabase.from("spins").select("id,prize_name,created_at,rewards(icon)").order("created_at", { ascending: false }).limit(500);
    if (error) throw error;
    setHistory((data || []).map(toHistory));
  }
  async function checkAdmin(session) {
    if (!session?.user) { setIsAdmin(false); return; }
    const { data, error } = await supabase.rpc("is_admin");
    setIsAdmin(!error && data === true);
  }
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [{ data: auth }, rewards, spins] = await Promise.all([
          supabase.auth.getSession(),
          supabase.from("rewards").select("*").order("created_at"),
          supabase.from("spins").select("id,prize_name,created_at,rewards(icon)").order("created_at", { ascending: false }).limit(500),
        ]);
        if (!active) return;
        if (rewards.error) throw rewards.error;
        if (spins.error) throw spins.error;
        setOffers((rewards.data || []).map(toOffer));
        setHistory((spins.data || []).map(toHistory));
        await checkAdmin(auth.session);
      } catch (e) { if (active) setMessage(`Database connection error: ${e.message}`); }
      finally { if (active) setLoading(false); }
    })();
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => checkAdmin(session));
    return () => {
      active = false;
      listener.subscription.unsubscribe();
      if (timerRef.current) clearTimeout(timerRef.current);
      nodesRef.current.forEach((n) => { try { n.stop(); } catch {} });
      if (audioRef.current) audioRef.current.close().catch(() => {});
    };
  }, []);

  function audio() {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    if (!audioRef.current) audioRef.current = new C();
    if (audioRef.current.state === "suspended") audioRef.current.resume().catch(() => {});
    return audioRef.current;
  }
  function tick(ctx, at, freq, vol) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "square"; o.frequency.setValueAtTime(freq, at);
    g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(vol, at + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.045);
    o.connect(g); g.connect(ctx.destination); o.start(at); o.stop(at + 0.05); nodesRef.current.push(o);
  }
  function playSpinSound() {
    if (!soundEnabled) return;
    try { const ctx = audio(); if (!ctx) return; let elapsed = 0; while (elapsed < SPIN_DURATION - 0.08) { const p = elapsed / SPIN_DURATION; tick(ctx, ctx.currentTime + 0.04 + elapsed, 1050 - p * 420, 0.065 - p * 0.018); elapsed += 0.075 + Math.pow(p, 2.5) * 0.48; } } catch (e) { console.log(e); }
  }
  function stopSpinSound() { nodesRef.current.forEach((n) => { try { n.stop(); } catch {} }); nodesRef.current = []; }
  function playWinnerSound() {
    if (!soundEnabled) return;
    try { const ctx = audio(); if (!ctx) return; [523.25,659.25,783.99,1046.5].forEach((f,i) => { const o=ctx.createOscillator(),g=ctx.createGain(),t=ctx.currentTime+i*.16; o.type="sine";o.frequency.setValueAtTime(f,t);g.gain.setValueAtTime(.0001,t);g.gain.linearRampToValueAtTime(.12,t+.03);g.gain.exponentialRampToValueAtTime(.0001,t+.42);o.connect(g);g.connect(ctx.destination);o.start(t);o.stop(t+.45); }); } catch (e) { console.log(e); }
  }
  async function finishSpin() {
    if (completedRef.current || !pendingRef.current) return;
    completedRef.current = true;
    const selected = pendingRef.current; pendingRef.current = null;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null; stopSpinSound(); setWinner(selected); setSpinning(false); playWinnerSound();
    try { await loadHistory(); } catch (e) { setMessage(`History refresh failed: ${e.message}`); }
  }
  function onWheelEnd(e) { if (e.target === e.currentTarget && e.propertyName === "transform" && spinning) finishSpin(); }
  async function spinWheel() {
    if (spinning || loading) return;
    setMessage("");
    if (!offers.some((o) => o.enabled && o.chance > 0)) { setMessage("Please enable at least one offer with a winning weight."); return; }
    setWinner(null); setSpinning(true); completedRef.current = false; playSpinSound();
    try {
      const { data, error } = await supabase.rpc("spin_reward");
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      const selected = offers.find((o) => o.name === row?.prize_name);
      if (!selected) throw new Error("Prize returned by database is missing from wheel settings.");
      pendingRef.current = selected;
      const index = offers.findIndex((o) => o.id === selected.id), segment = 360 / offers.length;
      const target = (360 - index * segment) % 360, current = rotationRef.current % 360;
      const next = rotationRef.current + 8 * 360 + ((target - current + 360) % 360);
      rotationRef.current = next; setRotation(next);
      timerRef.current = setTimeout(finishSpin, SPIN_DURATION * 1000 + 1000);
    } catch (e) { stopSpinSound(); setSpinning(false); pendingRef.current = null; setMessage(`Spin failed: ${e.message}`); }
  }
  async function loginAdmin() {
    setLoginError("");
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) { setLoginError(error.message); return; }
    const { data, error: adminError } = await supabase.rpc("is_admin");
    if (adminError || data !== true) { await supabase.auth.signOut(); setLoginError("This account is not registered as a KAN-B admin."); return; }
    setIsAdmin(true); setShowLogin(false); setEmail(""); setPassword(""); setShowSettings(true);
  }
  async function logoutAdmin() { await supabase.auth.signOut(); setIsAdmin(false); setShowSettings(false); setShowHistory(false); }
  function updateOffer(id, field, value) { setOffers((old) => old.map((o) => o.id === id ? { ...o, [field]: value } : o)); }
  async function saveOffers() {
    if (!isAdmin) return; setSaving(true); setMessage("");
    try {
      for (const o of offers) { const { error } = await supabase.from("rewards").update({ name:o.name, icon:o.icon, weight:Number(o.chance), enabled:o.enabled }).eq("id",o.id); if (error) throw error; }
      await loadOffers(); setMessage("Prize settings saved for all devices.");
    } catch (e) { setMessage(`Could not save settings: ${e.message}`); }
    finally { setSaving(false); }
  }
  async function resetHistory() {
    if (!isAdmin || !window.confirm("Delete all winner history for every device?")) return;
    const { error } = await supabase.from("spins").delete().neq("id", "00000000-0000-0000-0000-000000000000");
    if (error) setMessage(`Could not reset history: ${error.message}`); else { setHistory([]); setWinner(null); setMessage("Winner history cleared."); }
  }
  function resetOffers() {
    if (!isAdmin || !window.confirm("Restore all six default offers? Click Save Cloud Settings afterwards.")) return;
    setOffers((old) => old.map((o,i) => ({ ...o, ...DEFAULTS[i] })));
  }

  return <div className="app-shell">
    <header className="top-header"><div className="header-brand"><span className="header-logo">KAN-B</span><span className="header-subtitle">REWARDS</span></div><div className="header-actions">
      <button className={`header-button sound-button ${soundEnabled ? "sound-on" : "sound-off"}`} onClick={() => setSoundEnabled((v) => !v)}>{soundEnabled ? "🔊 SOUND ON" : "🔇 SOUND OFF"}</button>
      {isAdmin ? <><button className="header-button" onClick={() => setShowSettings(!showSettings)}>⚙️ OFFERS</button><button className="header-button" onClick={() => setShowHistory(!showHistory)}>📊 REPORT</button><button className="header-button logout-button" onClick={logoutAdmin}>LOGOUT</button></> : <button className="header-button" onClick={() => setShowLogin(true)}>🔐 ADMIN LOGIN</button>}
    </div></header>
    <main className="main-content">
      <section className="premium-brand"><div className="brand-line"/><h1>KAN-B</h1><h2>DOORS AND HARDWARES</h2><p>PREMIUM QUALITY • TRUST • REWARDS</p><div className="brand-line"/></section>
      <section className="hero"><div className="hero-tag">SPECIAL CUSTOMER REWARDS</div><h2>SPIN &amp; WIN</h2><p>Spin the wheel and win exciting rewards!</p></section>
      {message && <p className="settings-note" role="status">{message}</p>}
      {loading ? <p className="empty-message">Loading KAN-B REWARDS...</p> : <section className="game-layout">
        <div className="wheel-area"><div className="pointer">▼</div><div className={`wheel ${spinning ? "wheel-spinning" : ""}`} style={{ transform:`rotate(${rotation}deg)` }} onTransitionEnd={onWheelEnd}>
          {offers.map((o,i) => <div className={`wheel-segment segment-${i}`} key={o.id}><div className="segment-content"><span className="segment-icon">{o.enabled ? o.icon : "🔒"}</span><span className="segment-name">{o.name}</span></div></div>)}
          <div className="wheel-center"><span>KAN-B</span><small>SPIN</small></div></div>
          <button className="spin-button" onClick={spinWheel} disabled={spinning || loading}>{spinning ? "SPINNING..." : "SPIN NOW"}</button><p className="spin-note">Good luck! Try your chance.</p>
        </div>
        <aside className="reward-panel"><h3>🎁 AVAILABLE REWARDS</h3>{offers.filter((o) => o.enabled).map((o) => <div className="reward-item" key={o.id}><span className="reward-icon">{o.icon}</span><span>{o.name}</span></div>)}{offers.every((o) => !o.enabled) && <p className="empty-message">No active offers available.</p>}<div className="reward-footer"><span>Today's Winners</span><strong>{todayHistory.length}</strong></div></aside>
      </section>}
      {isAdmin && <section className="admin-dashboard"><div className="dashboard-card"><span>Today's Winners</span><strong>{todayHistory.length}</strong></div><div className="dashboard-card"><span>Total Winners</span><strong>{history.length}</strong></div><div className="dashboard-card"><span>Active Offers</span><strong>{offers.filter((o) => o.enabled).length}</strong></div></section>}
      {isAdmin && showSettings && <section className="admin-section"><div className="section-heading"><div><h3>⚙️ OFFER SETTINGS</h3><p>Edit prize name, icon, winning weight and status.</p></div><button className="close-button" onClick={() => setShowSettings(false)}>✕</button></div>
        <div className="offer-editor-list">{offers.map((o,i) => <div className="offer-editor" key={o.id}><div className="offer-editor-top"><strong>OFFER {i+1}</strong><label className="toggle-label"><input type="checkbox" checked={o.enabled} onChange={(e) => updateOffer(o.id,"enabled",e.target.checked)}/><span>{o.enabled ? "Enabled" : "Disabled"}</span></label></div><div className="editor-fields"><label>Icon / Emoji<input value={o.icon} onChange={(e) => updateOffer(o.id,"icon",e.target.value)} maxLength={8}/></label><label>Offer Name<input value={o.name} onChange={(e) => updateOffer(o.id,"name",e.target.value)}/></label><label>Winning Weight<input type="number" min="0" value={o.chance} onChange={(e) => updateOffer(o.id,"chance",Math.max(0,Number(e.target.value)))}/></label></div></div>)}</div>
        <p className="settings-note">Winning weights are proportional. They do not need to add up to 100. An offer with weight 0 will not be selected.</p><button className="secondary-button" onClick={resetOffers}>RESTORE DEFAULT OFFERS</button>{" "}<button className="primary-button" style={{width:"auto",padding:"12px 18px"}} onClick={saveOffers} disabled={saving}>{saving ? "SAVING..." : "SAVE CLOUD SETTINGS"}</button>
      </section>}
      {isAdmin && showHistory && <section className="admin-section"><div className="section-heading"><div><h3>📊 WINNER REPORT</h3><p>Today's winners and complete winner history.</p></div><button className="close-button" onClick={() => setShowHistory(false)}>✕</button></div>
        <div className="report-summary"><div><span>Today</span><strong>{todayHistory.length}</strong></div><div><span>All Time</span><strong>{history.length}</strong></div></div><div className="history-table-wrap"><table className="history-table"><thead><tr><th>Prize</th><th>Date</th><th>Time</th></tr></thead><tbody>{history.map((h) => <tr key={h.id}><td>{h.icon} {h.name}</td><td>{h.date}</td><td>{h.time}</td></tr>)}</tbody></table>{history.length===0 && <p className="empty-message">No winners recorded yet.</p>}</div><button className="danger-button" onClick={resetHistory}>RESET WINNER HISTORY</button>
      </section>}
    </main>
    <footer className="footer"><strong>KAN-B DOORS AND HARDWARES</strong><span>Customer Rewards Program</span></footer>
    {showLogin && <div className="modal-overlay"><div className="modal-box login-box"><button className="modal-close" onClick={() => {setShowLogin(false);setEmail("");setPassword("");setLoginError("");}}>✕</button><div className="modal-icon">🔐</div><h2>ADMIN LOGIN</h2><p>Enter your admin email and password.</p><input className="pin-input" type="email" placeholder="Admin email" value={email} onChange={(e)=>setEmail(e.target.value)} autoComplete="username"/><input className="pin-input" type="password" placeholder="Admin password" value={password} onChange={(e)=>setPassword(e.target.value)} onKeyDown={(e)=>{if(e.key==="Enter")loginAdmin();}} autoComplete="current-password"/>{loginError && <p className="login-error">{loginError}</p>}<button className="primary-button" onClick={loginAdmin}>LOGIN</button></div></div>}
    {winner && <div className="modal-overlay winner-overlay"><div className="modal-box winner-box"><div className="confetti-layer" aria-hidden="true">{Array.from({length:32},(_,i)=><span className="confetti-piece" key={i} style={{"--piece":i,"--delay":`${(i%8)*.08}s`}}/>)}</div><div className="winner-confetti">🎉 ✨ 🎉</div><div className="winner-icon">{winner.icon}</div><p>CONGRATULATIONS!</p><h2>{winner.name}</h2><p className="winner-caption">You have won a reward!</p><button className="primary-button" onClick={()=>setWinner(null)}>THANK YOU</button></div></div>}
  </div>;
}
