const CLIENT_ID = "310921051091-ap90s5sbnrs3tiot3ch2u0c3dqqqge6n.apps.googleusercontent.com";
const SPREADSHEET_ID = "1q6S5KIsAQb1h_vx993VSZ1PwAxO_ezEv2cgdsEe-nqY";
const SCOPE = "https://www.googleapis.com/auth/spreadsheets";

let accessToken = null;
let tokenClient = null;
let transactions = [];
let contentsMap = new Map();
let categories = [];
let activeTx = null;

const el = (id) => document.getElementById(id);

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

function setStatus(msg) { el("status").textContent = msg || ""; }

function initAuth() {
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: CLIENT_ID,
    scope: SCOPE,
    callback: async (resp) => {
      if (resp.error) { setStatus(`OAuth-Fehler: ${resp.error}`); return; }
      accessToken = resp.access_token;
      setStatus("");
      await loadUserInfo();
      await loadAllData();
    },
  });
}

async function loadUserInfo() {
  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.ok) {
    const info = await res.json();
    el("user-email").textContent = info.email || "Angemeldet";
  }
}

async function sheetsFetch(path, init = {}) {
  if (!accessToken) { tokenClient.requestAccessToken({ prompt: "consent" }); throw new Error("Login erforderlich"); }
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (res.status === 401) { accessToken = null; tokenClient.requestAccessToken({ prompt: "" }); throw new Error("Token abgelaufen – bitte erneut anmelden"); }
  if (!res.ok) throw new Error(`Sheets API ${res.status}: ${await res.text()}`);
  return res.json();
}

async function loadAllData() {
  setStatus("Lade Daten...");
  const ranges = ["Transaktionen!A:I", "Inhalte!A:B", "Kategorien!A:C"].map((r) => `ranges=${encodeURIComponent(r)}`).join("&");
  const data = await sheetsFetch(`/values:batchGet?${ranges}`);
  const [txVr, inhVr, katVr] = data.valueRanges || [];

  const txRows = txVr?.values || [];
  const headers = (txRows[0] || []).map(String);
  const idx = (name) => headers.indexOf(name);
  const iMsg = idx("message_id"), iDat = idx("datum"), iBet = idx("betrag"), iEmp = idx("empfaenger"), iKat = idx("kategorie"), iKom = idx("kommentar");
  const cell = (r, i) => (i >= 0 && i < r.length ? String(r[i]) : "");

  transactions = txRows.slice(1).map((r, i) => ({
    rowNumber: i + 2,
    messageId: cell(r, iMsg), datum: cell(r, iDat), betrag: cell(r, iBet),
    empfaenger: cell(r, iEmp), kategorie: cell(r, iKat), kommentar: cell(r, iKom),
  })).reverse();

  contentsMap = new Map((inhVr?.values || []).slice(1).filter((r) => r[0]).map((r) => [String(r[0]), String(r[1] || "")]));
  categories = (katVr?.values || []).slice(1).filter((r) => r[0] && String(r[0]).trim()).map((r) => ({
    name: String(r[0]), defaultAdmin: String(r[1] || ""), color: String(r[2] || "#64748b"),
  }));

  renderFilters();
  renderTable();
  setStatus("");
}

function colorFor(name) { return categories.find((c) => c.name === name)?.color || "#64748b"; }

function renderFilters() {
  const current = el("filter-kat").value;
  el("filter-kat").innerHTML = `<option value="">Alle (${transactions.length})</option>` +
    categories.map((c) => `<option value="${c.name}">${c.name}</option>`).join("");
  el("filter-kat").value = categories.some((c) => c.name === current) ? current : "";
}

function renderTable() {
  const filter = el("filter-kat").value;
  const rows = filter ? transactions.filter((t) => t.kategorie === filter) : transactions;
  const tbody = el("tx-body");
  tbody.innerHTML = "";
  for (const tx of rows) {
    const tr = document.createElement("tr");
    const bg = tx.kategorie ? colorFor(tx.kategorie) : "#cbd5e1";
    const fg = tx.kategorie ? "#fff" : "#0f172a";
    tr.innerHTML = `<td>${tx.datum.slice(0, 10)}</td><td>${tx.empfaenger}</td>` +
      `<td><span class="badge" style="background:${bg};color:${fg};">${tx.kategorie || "Offen"}</span></td>` +
      `<td style="text-align:right;">${tx.betrag}</td>`;
    tr.onclick = () => openDetail(tx);
    tbody.appendChild(tr);
  }
}

function openDetail(tx) {
  activeTx = tx;
  el("dlg-title").textContent = tx.empfaenger || "Unbekannt";
  el("dlg-meta").textContent = `${tx.datum} • ${tx.betrag}`;
  el("dlg-comment").textContent = tx.kommentar ? `Kommentar: ${tx.kommentar}` : "";
  el("dlg-raw").textContent = contentsMap.get(tx.messageId) || "Kein Rohtext vorhanden.";
  const sel = el("dlg-kat");
  sel.innerHTML = `<option value="">-- Keine Kategorie --</option>` +
    categories.map((c) => `<option value="${c.name}">${c.name}</option>`).join("");
  sel.value = categories.some((c) => c.name === tx.kategorie) ? tx.kategorie : "";
  el("detail-dlg").showModal();
}

el("btn-login").onclick = () => { if (!tokenClient) initAuth(); tokenClient.requestAccessToken({ prompt: "" }); };
el("btn-refresh").onclick = () => loadAllData().catch((e) => setStatus(e.message));
el("filter-kat").onchange = renderTable;
el("dlg-close").onclick = () => el("detail-dlg").close();
el("dlg-kat").onchange = async (e) => {
  if (!activeTx) return;
  const newKat = e.target.value;
  activeTx.kategorie = newKat;
  renderTable();
  const range = `Transaktionen!F${activeTx.rowNumber}`;
  await sheetsFetch(`/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`, {
    method: "PUT", body: JSON.stringify({ range, values: [[newKat]] }),
  }).catch((err) => setStatus(err.message));
};
el("btn-new-kat").onclick = async () => {
  const name = prompt("Name der neuen Kategorie:");
  if (!name || !name.trim()) return;
  const admin = prompt("Default Admin (optional):") || "";
  const color = prompt("Hex-Farbe (z. B. #2563eb):") || "#2563eb";
  const item = { name: name.trim(), defaultAdmin: admin.trim(), color: color.trim() };
  categories.push(item);
  renderFilters();
  await sheetsFetch(`/values/${encodeURIComponent("Kategorien!A:C")}:append?valueInputOption=USER_ENTERED`, {
    method: "POST", body: JSON.stringify({ values: [[item.name, item.defaultAdmin, item.color]] }),
  }).catch((err) => setStatus(err.message));
};

window.addEventListener("load", () => {
  const timer = setInterval(() => {
    if (window.google?.accounts?.oauth2) { clearInterval(timer); initAuth(); }
  }, 100);
});