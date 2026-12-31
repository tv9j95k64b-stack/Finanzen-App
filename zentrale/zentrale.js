/* Finanzzentrale: Oberfläche und Speicherung im privaten Datenspeicher.
   Enthält keine Daten, keine Namen und keinen Schlüssel. Vermögensdaten werden auf dem Gerät nicht zwischengespeichert. */
(() => {
'use strict';
const VERSION = '1.2.0', API = 'https://api.github.com', STORE = 'finanzzentrale-v1', APP = 'haushalt-app-v1';
const R = window.Rechnen, { plus, cent, summe, lies, klasse, giro, markt, istKind, faellig } = R;
const KLASSEN = { v: 'Verfügbar', a: 'Angelegt', g: 'Gebunden (Altersvorsorge)' };
const ARTEN = Object.keys(R.KLASSE), GEMEINSAM = 'Gemeinsam';

/* ---------- Kleine Helfer ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const zf = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 }), zf2 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eur = n => (Math.round(n) < 0 ? '−' : '') + zf.format(Math.abs(Math.round(n))) + ' €';
const vz = n => (Math.round(n) > 0 ? '+' : '') + eur(n);
const zahlText = n => n === null || n === undefined ? '' : (n % 1 ? zf2 : zf).format(n);
const genau = n => (n < 0 ? '−' : '') + zahlText(Math.abs(n)) + ' €', vzGenau = n => (n > 0 ? '+' : '') + genau(n);
const tag = m => new Date(+m.slice(0, 4), +m.slice(5, 7) - 1, +(m.slice(8) || 1));
const fmt = o => m => tag(m).toLocaleDateString('de-DE', o);
const mLang = fmt({ month: 'long', year: 'numeric' }), mName = fmt({ month: 'long' }), dat = fmt({ day: '2-digit', month: '2-digit', year: 'numeric' });
const mKurz = m => fmt({ month: 'short' })(m).replace('.', '');
const heute = () => { const d = new Date(), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
const einzig = l => [...new Set(l)];
const neueId = v => v + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const opt = (l, wert) => l.map(x => Array.isArray(x) ? x : [x, x]).map(([w, t]) => `<option value="${esc(w)}"${w === wert ? ' selected' : ''}>${esc(t)}</option>`).join('');
const chips = (n, name, l, wert) => `<div class="wahl" role="group" aria-label="${name}"><span>${name}</span>${l.map(([w, t]) => `<button type="button" class="chip" data-wahl="${n}" data-wert="${esc(w)}" aria-pressed="${w === wert}">${esc(t)}</button>`).join('')}</div>`;

/* ---------- Verbindung ---------- */
let E = null, dateien = new Map(), D = null, M = null, B = null, ladeFehler = null, geladen = 0, laeuft = null;
const leereAnsicht = () => ({ inhaber: 'Alle', gruppe: 'klasse', monat: null, konto: null, wertMonat: null, werte: {}, anfang: {}, start: null, fsaJahr: null, fsa: null, liste: null, uebergabe: '' });
let U = leereAnsicht();
function einstellungenLaden() {
  const lese = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const eigen = lese(STORE); if (eigen?.token) return eigen;
  const app = lese(APP)?.einstellungen;         // auf dem iPhone reicht die Verbindung der Haushalts-App
  return app?.token ? { ...app, ausApp: true } : null;
}
const pfadUrl = p => p.split('/').map(encodeURIComponent).join('/');
async function gh(methode, pfad, body, einst = E) {
  let r;
  try {
    r = await fetch(`${API}/repos/${encodeURIComponent(einst.owner)}/${encodeURIComponent(einst.repo)}${pfad}`, {
      method: methode, cache: 'no-store', body: body ? JSON.stringify(body) : undefined,
      headers: { Authorization: 'Bearer ' + einst.token, Accept: 'application/vnd.github+json', ...(body && { 'Content-Type': 'application/json' }) }
    });
  } catch { throw Object.assign(new Error('offline'), { offline: true }); }
  if (r.status === 404 && methode === 'GET' && pfad.startsWith('/contents')) return null;
  const d = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error('GitHub ' + r.status), { status: r.status, rest: r.headers.get('x-ratelimit-remaining') });
  return d;
}
const nachB64 = s => { const b = new TextEncoder().encode(s); let t = ''; for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(t); };
const vonB64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
async function dateiLesen(pfad, einst) {
  const d = await gh('GET', '/contents/' + pfadUrl(pfad), null, einst);
  return d && { text: vonB64(d.content || ''), sha: d.sha };
}
const ordner = async pfad => { const d = await gh('GET', '/contents' + (pfad && '/' + pfad)); return Array.isArray(d) ? d.filter(x => x.type === 'file') : []; };
/* Liest immer den neuesten Stand, ändert ihn und schreibt zurück. Kam ein anderes Gerät dazwischen, noch einmal von vorn. */
async function dateiAendern(pfad, aendern, nachricht) {
  for (let versuch = 0; ; versuch++) {
    const alt = await dateiLesen(pfad), text = aendern(alt ? alt.text : null);
    if (alt && alt.text === text) { dateien.set(pfad, alt); break; }
    try {
      const r = await gh('PUT', '/contents/' + pfadUrl(pfad), { message: `${nachricht} (${E.geraet || 'Finanzzentrale'})`, content: nachB64(text), ...(alt && { sha: alt.sha }) });
      dateien.set(pfad, { text, sha: r?.content?.sha ?? null }); break;
    } catch (e) {
      if ((e.status !== 409 && e.status !== 422) || versuch >= 4) throw e;
      await new Promise(f => setTimeout(f, 300 * 2 ** versuch));
    }
  }
  auswerten();
}
const tabelleAendern = (name, aendern, nachricht) => dateiAendern('vermoegen/' + name, t => R.tabelleSchreiben(name, aendern(R.tabelleLesen(name, t))), nachricht);
const stempel = () => ({ erfasst_von: E.geraet || '', erfasst_am: new Date().toISOString().slice(0, 19) + 'Z' });
function meldung(e) {
  if (e.offline) return 'Keine Verbindung zum Datenspeicher.';
  if (e.status === 401) return 'Der Zugangsschlüssel ist ungültig oder abgelaufen. Erzeuge einen neuen und trage ihn unter Einstellungen ein.';
  if (e.status === 403 && e.rest === '0') return 'GitHub begrenzt gerade die Anfragen. Bitte in einer Stunde erneut versuchen.';
  if (e.status === 403) return 'Der Schlüssel darf in diesem Datenspeicher nicht schreiben. Beim Schlüssel muss „Contents“ auf „Read and write“ stehen.';
  if (e.status === 404) return 'Datenspeicher nicht gefunden. Prüfe Benutzername und Speichername und ob der Schlüssel Zugriff auf diesen Speicher hat.';
  if (e.status === 409 || e.status === 422) return 'Ein anderes Gerät hat gleichzeitig gespeichert. Bitte noch einmal versuchen.';
  return e.status ? `GitHub meldet einen Fehler (${e.status}). Bitte später erneut versuchen.` : e.message;
}

/* ---------- Laden und Auswerten ---------- */
const OEFFENTLICH = 'Dieser Speicher ist öffentlich. Hier dürfen keine Finanzdaten liegen. Nötig ist der private Datenspeicher.';
const WURZEL = ['budgets.txt', 'uebertrag.txt', 'budgetverlauf.csv', 'plan.txt'], TABELLEN = ['positionen.csv', 'werte.csv', 'bewegungen.csv', 'freistellung.csv', 'planverlauf.csv'];
function lade() {
  if (laeuft || !E) return laeuft;
  status('Lädt …');
  laeuft = (async () => {
    try {
      const [r, w, v, b] = await Promise.all([gh('GET', ''), ordner(''), ordner('vermoegen'), ordner('buchungen')]);
      if (r?.private !== true) { dateien = new Map(); D = null; throw new Error(OEFFENTLICH); }
      const soll = [...w.filter(x => WURZEL.includes(x.name)).map(x => [x.name, x.sha]), ...v.filter(x => TABELLEN.includes(x.name)).map(x => ['vermoegen/' + x.name, x.sha]),
        ...b.filter(x => /^\d{4}-\d{2}\.csv$/.test(x.name)).map(x => ['buchungen/' + x.name, x.sha])];
      const neu = new Map();
      await Promise.all(soll.map(async ([p, sha]) => { const da = dateien.get(p); neu.set(p, da?.sha === sha ? da : await dateiLesen(p) || { text: '', sha }); }));
      dateien = neu; ladeFehler = null; geladen = Date.now(); auswerten();
      await planFesthalten().catch(() => {});    // gelingt beim nächsten Laden
    } catch (e) { ladeFehler = meldung(e); }
    laeuft = null;
    status(ladeFehler ? 'Nicht aktuell' : 'Stand ' + new Date(geladen).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }));
    const tippt = document.activeElement?.matches('main input, main textarea, main select');
    if (!(tippt && D) && !$('dialog').open) zeige();
  })();
  return laeuft;
}
function auswerten() {
  const t = p => dateien.get(p)?.text || '', fehler = [], versuch = (f, sonst) => { try { return f(); } catch (e) { fehler.push(e.message); return sonst; } };
  const tab = n => versuch(() => R.tabelleLesen(n, t('vermoegen/' + n)), []), wenn = (p, f, sonst) => dateien.has(p) ? versuch(() => f(t(p)), sonst) : sonst;
  const buchungen = {};
  dateien.forEach((x, p) => { const m = /^buchungen\/(.+)\.csv$/.exec(p); if (m) buchungen[m[1]] = versuch(() => R.buchungenLesen(x.text), []); });
  const planNeu = wenn('plan.txt', x => R.parsePlan(x), null);
  D = {
    heute: heute().slice(0, 7), positionen: tab('positionen.csv'), werte: tab('werte.csv'), bewegungen: tab('bewegungen.csv'), freistellung: tab('freistellung.csv'),
    plan: R.planMischen(R.planAusRows(tab('planverlauf.csv')), planNeu ? planNeu.monate : {}), planNeu, buchungen,
    config: wenn('budgets.txt', R.parseBudgetCode, null), uebertragAb: wenn('uebertrag.txt', R.parseUebertrag, null), budgetverlauf: wenn('budgetverlauf.csv', R.budgetverlaufLesen, {}), fehler
  };
  M = R.modell(D); B = R.budgets(D);
}
/* plan.txt verliert vergangene Monate, sobald ein neuer Export später beginnt. Deshalb werden alle Planmonate mitgeschrieben. */
async function planFesthalten() {
  if (!D.planNeu) return;
  const misch = rows => R.planZuRows(R.planMischen(R.planAusRows(rows), D.planNeu.monate)), alt = dateien.get('vermoegen/planverlauf.csv')?.text;
  if (alt === R.tabelleSchreiben('planverlauf.csv', misch(R.tabelleLesen('planverlauf.csv', alt)))) return;
  await tabelleAendern('planverlauf.csv', misch, 'Planwerte festgehalten');
}
const status = t => { $('status').textContent = t; };

/* ---------- Säulendiagramm: gestapelt oder nebeneinander, mit Tooltip und Tabelle ---------- */
const beob = new ResizeObserver(l => l.forEach(e => e.target._zeichne?.()));
function saeulen(ziel, { reihen, daten, stapel, hoehe = 250 }) {
  const box = $(ziel), viele = reihen.length > 1;
  box.innerHTML = `<div class="legende"${viele ? '' : ' hidden'}>${reihen.map(r => `<span><i class="punkt" style="background:var(${r.farbe})"></i>${r.name}</span>`).join('')}</div>
    <div class="bild"><svg role="img" aria-label="${reihen.map(r => r.name).join(', ')} je Monat, Werte in der Tabelle darunter"></svg><div class="tipp" hidden></div></div>
    <details><summary>Als Tabelle</summary><div class="scroll"><table><thead><tr><th>Monat</th>${reihen.map(r => `<th class="z">${r.name}</th>`).join('')}${stapel && viele ? '<th class="z">Gesamt</th>' : ''}</tr></thead><tbody>
    ${daten.map(d => `<tr><td>${mKurz(d.m)} ${d.m.slice(0, 4)}</td>${reihen.map(r => `<td class="z">${stapel ? eur(d[r.k]) : vz(d[r.k])}</td>`).join('')}${stapel && viele ? `<td class="z">${eur(summe(reihen, r => d[r.k]))}</td>` : ''}</tr>`).join('')}</tbody></table></div></details>`;
  const bild = box.querySelector('.bild'), svg = bild.querySelector('svg'), tipp = bild.querySelector('.tipp');
  bild._zeichne = () => {
    const W = bild.clientWidth, H = hoehe, L = 56, U = 24, O = 20;
    if (!W) return;
    const werte = daten.flatMap(d => stapel ? [summe(reihen, r => Math.max(0, d[r.k])), summe(reihen, r => Math.min(0, d[r.k]))] : reihen.map(r => d[r.k]));
    const max = Math.max(0, ...werte), min = Math.min(0, ...werte);
    const roh = (max - min) / 4 || 1, z = 10 ** Math.floor(Math.log10(roh)), s = [1, 2, 2.5, 5, 10].find(f => f * z >= roh) * z;
    const o = Math.max(s, Math.ceil(max / s) * s), u = Math.floor(min / s) * s;
    const y = v => O + (o - v) / (o - u) * (H - O - U), b = (W - L) / daten.length;
    let h = '';
    for (let v = u; v <= o + s / 2; v += s) h += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)" stroke-width="${Math.abs(v) < 1e-6 ? 1.5 : 1}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${zf.format(v).replace('-', '−')}</text>`;
    const saeule = (x, br, v0, v1, f, rund) => {
      const auf = v1 >= v0, a = y(Math.max(v0, v1)), e = y(Math.min(v0, v1)), ho = Math.max(0, e - a), r = rund ? Math.min(4, ho, br / 2) : 0;
      if (ho < 0.5) return '';
      return `<path fill="var(${f})" d="${auf ? `M${x},${e}V${a + r}q0,${-r} ${r},${-r}H${x + br - r}q${r},0 ${r},${r}V${e}Z` : `M${x},${a}V${e - r}q0,${r} ${r},${r}H${x + br - r}q${r},0 ${r},${-r}V${a}Z`}"/>`;
    };
    daten.forEach((d, i) => {
      const x = L + i * b;
      if (stapel) {
        const br = Math.min(24, b * 0.66), xx = x + (b - br) / 2, luecke = 2 / ((H - O - U) / (o - u));
        [1, -1].forEach(vzn => { let st = 0; const da = reihen.filter(r => d[r.k] * vzn > 0); da.forEach((r, n) => { h += saeule(xx, br, st + (n ? luecke * vzn : 0), st + d[r.k], r.farbe, n === da.length - 1); st += d[r.k]; }); });
        if (i === daten.length - 1) h += `<text class="stark" x="${Math.min(W, xx + br)}" y="${y(summe(reihen, r => Math.max(0, d[r.k]))) - 7}" text-anchor="end">${eur(summe(reihen, r => d[r.k]))}</text>`;
      } else {
        const br = Math.max(2, Math.min(16, (b * 0.76 - 2) / reihen.length)), xx = x + (b - (br + 2) * reihen.length + 2) / 2;
        reihen.forEach((r, n) => { h += saeule(xx + n * (br + 2), br, 0, d[r.k], r.farbe, true); });
      }
      if (b > 34 || (daten.length - 1 - i) % 2 === 0) h += `<text x="${x + b / 2}" y="${H - 6}" text-anchor="middle">${mKurz(d.m)}</text>`;
    });
    svg.setAttribute('height', H); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = h;
    bild.onpointermove = bild.onpointerdown = ev => {
      const px = ev.clientX - bild.getBoundingClientRect().left, i = Math.floor((px - L) / b), d = daten[i];
      if (!d) { tipp.hidden = true; return; }
      tipp.innerHTML = `<b>${mLang(d.m)}</b>${reihen.map(r => `<span><em><i class="punkt" style="background:var(${r.farbe})"></i>${r.name}</em> ${stapel ? eur(d[r.k]) : vz(d[r.k])}</span>`).join('')}`;
      tipp.hidden = false;
      const m = L + (i + 0.5) * b, tb = tipp.offsetWidth;
      tipp.style.left = Math.max(0, Math.min(W - tb, m + (m > W / 2 ? -tb - 16 : 16))) + 'px';
    };
    bild.onpointerleave = () => { tipp.hidden = true; };
  };
  beob.observe(bild); bild._zeichne();
}

/* ---------- Bausteine ---------- */
const name = id => D.positionen.find(p => p.id === id)?.name ?? 'gelöschte Position';
const letzte13 = () => M.monate.slice(-13);
const jahrVon = m => m.slice(0, 4);
const imJahr = () => M.monate.filter(m => m > M.basis && jahrVon(m) === jahrVon(M.jetzt));
const listeJetzt = () => M.haushalt.filter(p => M.sichtbar(p));
const offeneWerte = () => M.basis && M.jetzt > M.basis ? M.pos.filter(p => M.sichtbar(p) && faellig(p, M.jetzt) && M.wertIn(p.id, M.jetzt) === undefined) : [];
function bonZeilen(r, m) {
  const z = (f, t, w) => `<dt>${f ? `<i class="punkt" style="background:var(${f})"></i>` : ''}${t}</dt><dd>${vz(w)}</dd>`, wenn = (f, t, w) => Math.round(w) ? z(f, t, w) : '';
  return `<dl><dt>Ende ${mLang(plus(m, -1))}</dt><dd>${eur(r.vor)}</dd>${z('--k-spar', 'Sparleistung', r.spar + M.sparKinder(m))}${wenn('', 'davon ins Kindervermögen', -M.sparKinder(m))}${z('--k-wert', 'Wertentwicklung', r.wert)}${z('--k-rest', 'Rest auf Girokonten', r.giro)}
    ${wenn('--k-rest', 'Rückstellungen', r.rueck)}${wenn('--k-rest', 'Einmaliges', r.bew)}${wenn('--k-rest', 'Zinsen und Abgleich', r.abgl)}${wenn('', 'Neu aufgenommen', r.neu)}</dl>`;
}
function budgetBalken(z, m) {
  const an = z.frei > 0 ? Math.max(0, Math.min(1, z.aus / z.frei)) * 100 : z.aus > 0 ? 100 : 0, k = M.pos.find(p => p.konto === z.konto), x = k && M.lauf(k, m), h = heute();
  return `<div class="budget ${z.rest < 0 ? 'ueber' : ''}"><div class="zeile"><b>${esc(z.budget)}</b><span class="rest">${eur(Math.abs(z.rest))} <small>${z.rest < 0 ? 'überzogen' : 'übrig'}</small></span></div>
    <div class="balken"><i style="width:${an}%"></i>${m === h.slice(0, 7) ? `<u style="left:${h.slice(8) / R.letzterTag(m).slice(8) * 100}%" title="Heute"></u>` : ''}</div>
    <span class="klein">${eur(z.aus)} von ${eur(z.frei)}${z.ue ? `, darin ${vz(z.ue)} Übertrag` : ''}.${x && !x.basis ? ` Kontostand ${esc(k.name)}: ${eur(x.w)}` : ''}</span></div>`;
}
function aufgaben() {
  const l = R.pruefe(D, M).map(x => ({ ...x, text: x.monate ? `${x.text} ${x.monate.map(mLang).join(', ')}. Wähle in Excel im Blatt Budgetkapazität in B4 den ersten fehlenden Monat und übernimm den Plan erneut.` : x.ende ? `${x.text} ${mLang(x.ende)}. Übernimm ihn neu, damit die Kontostände weiterlaufen.` : x.text }));
  const o = offeneWerte();
  if (o.length) l.push({ text: `${o.length === 1 ? 'Ein Depotwert' : o.length + ' Depotwerte'} für ${mName(M.jetzt)} ${o.length === 1 ? 'fehlt' : 'fehlen'} noch. Bis dahin gilt der letzte Wert plus Einzahlungen.`, ziel: 'depotwerte', tat: 'Depotwerte eintragen' });
  const f = [...D.fehler.map(t => ({ text: t + ' Bitte nichts eintragen, bis das behoben ist.', schlecht: true })), ...l];
  return f.length ? `<ul class="offen">${f.map(x => `<li${x.schlecht ? ' class="rot"' : ''}><span>${esc(x.text)}</span>${x.ziel ? `<a class="textlink" href="#${x.ziel}">${x.tat}</a>` : ''}</li>`).join('')}</ul>` : '';
}

/* ---------- Erste Schritte ---------- */
function ersteSchritte() {
  const da = D.positionen.length, plan = Object.keys(D.plan).length, l = U.liste;
  const schritt = (fertig, titel, text, inhalt) => `<div class="schritt"><span class="nr${fertig ? ' fertig' : ''}" aria-hidden="true">${fertig ? '✓' : '○'}</span><div><h3>${titel}</h3><p class="klein">${text}</p>${inhalt}</div></div>`;
  return `<div class="karte"><h2>In drei Schritten startklar</h2>
    ${schritt(da, 'Kontenliste einlesen', da ? `${da} Positionen sind angelegt.` : 'Wähle die vorbereitete Datei positionen.csv. Sie enthält eure Konten und Depots ohne Beträge.', da ? '' : l
      ? `<table class="knapp"><tbody>${l.map(p => `<tr><td>${esc(p.name)}</td><td class="klein">${esc(p.institut)}</td><td class="klein">${esc(p.art)}</td></tr>`).join('')}</tbody></table><div class="zeile"><button type="button" class="haupt" data-tat="listeSpeichern">${l.length} Positionen anlegen</button><button type="button" class="textlink" data-tat="listeWeg">Andere Datei wählen</button></div>`
      : `<div class="zeile"><label class="zweit datei">Datei wählen<input type="file" id="k-datei" accept=".csv,text/csv"></label><button type="button" class="textlink" data-tat="neuePosition">Stattdessen von Hand anlegen</button></div>`)}
    ${schritt(plan, 'Plan aus Excel übernehmen', plan ? 'Der Plan ist da.' : 'Er liefert je Konto den Restbetrag und die Sparbeiträge.', plan ? '' : '<a class="zweit" href="#plan">Plan übernehmen</a>')}
    ${schritt(false, 'Anfangsstände eintragen', 'Einmal je Position der Stand am letzten Tag vor dem Start. Danach rechnen die Konten selbst weiter.', da ? '<a class="zweit" href="#anfang">Anfangsstände eintragen</a>' : '')}
    <p class="rot" id="k-fehler" role="alert"></p></div>`;
}

/* ---------- Bereiche ---------- */
function uebersicht() {
  const box = $('s-uebersicht'), h = D.heute, bud = B.monat(h), bKarte = `<div class="karte"><div class="zeile"><h2>Budgets im ${mName(h)}</h2><a class="textlink" href="#budget">Zum Budget</a></div>${bud.length ? bud.map(z => budgetBalken(z, h)).join('') + '<p class="klein">Der Strich zeigt den heutigen Tag im Monat.</p>' : '<p class="klein">Für diesen Monat gibt es noch keine Budgets.</p>'}</div>`;
  if (!M.basis) { box.innerHTML = (D.fehler.length ? aufgaben() : ersteSchritte()) + bKarte; return; }
  const m = M.jetzt, r = M.zerlege(m), start = m === M.basis, f = fsaStand(fsaJahr()), ki = M.kinder.filter(p => M.sichtbar(p));
  box.innerHTML = `${aufgaben()}
  <div class="zwei">
    <div class="bon"><div><h2>Gesamtvermögen</h2><p class="klein">${start ? 'Ausgangsstand Ende ' : 'laufend, '}${mLang(m)}</p></div><p class="gross">${eur(r.rein)}</p>
      ${start ? `<p class="klein">Ab ${mLang(M.erster)} rechnet die Zentrale weiter und zeigt hier, was das Vermögen verändert.</p>` : bonZeilen(r, m)}
      ${ki.length ? `<div class="neben"><span>Kindervermögen<br><span class="klein">nicht im Gesamtvermögen</span></span><b>${eur(summe(ki, p => M.lauf(p, m).w))}</b></div>` : ''}</div>
    <div class="karte"><h2>Verlauf nach Verfügbarkeit</h2><div id="c-verlauf"></div></div>
  </div>
  <div class="halb">${bKarte}
    <div class="karte"><div class="zeile"><h2>Freistellungsaufträge ${fsaJahr()}</h2><a class="textlink" href="#freistellung">Zu den Aufträgen</a></div>
      ${f.liste.length ? `<div class="budget ${f.frei < 0 ? 'ueber' : ''}"><div class="zeile"><b>Vergeben ${eur(f.v)}</b><span class="rest">${eur(Math.abs(f.frei))} <small>${f.frei < 0 ? 'zu viel' : 'frei'}</small></span></div><div class="balken"><i style="width:${Math.min(100, f.v / f.max * 100)}%"></i></div>
      <span class="klein">von ${eur(f.max)} gemeinsamem Sparer-Pauschbetrag</span></div>
      <table class="knapp"><tbody>${f.liste.map(x => `<tr><td>${esc(x.institut)}</td><td class="z">${eur(x.betrag)}</td></tr>`).join('')}</tbody></table>` : '<p class="klein">Noch keine Aufträge eingetragen.</p>'}</div>
  </div>`;
  saeulen('c-verlauf', { stapel: true, hoehe: 300, reihen: [{ k: 'v', name: 'Verfügbar', farbe: '--k-v' }, { k: 'a', name: 'Angelegt', farbe: '--k-a' }, { k: 'g', name: 'Gebunden', farbe: '--k-g' }], daten: letzte13().map(x => ({ m: x, ...M.zerlege(x) })) });
}

function vermoegen() {
  const box = $('s-vermoegen');
  if (!M.basis) { box.innerHTML = ersteSchritte(); return; }
  const m = M.jetzt, start = m === M.basis, inh = einzig(M.pos.map(p => p.inhaber)).sort((a, b) => (b === GEMEINSAM) - (a === GEMEINSAM) || a.localeCompare(b, 'de'));
  if (U.inhaber !== 'Alle' && !inh.includes(U.inhaber)) U.inhaber = 'Alle';
  const passt = p => U.inhaber === 'Alle' || p.inhaber === U.inhaber, alle = M.pos.filter(p => passt(p) && M.sichtbar(p)), pos = alle.filter(p => !istKind(p)), kind = alle.filter(istKind);
  const key = p => U.gruppe === 'klasse' ? KLASSEN[klasse(p)] : p[U.gruppe], folge = Object.values(KLASSEN);
  const gr = einzig(pos.map(key)).sort((a, b) => U.gruppe === 'klasse' ? folge.indexOf(a) - folge.indexOf(b) : a.localeCompare(b, 'de'));
  const x = Object.fromEntries(alle.map(p => [p.id, M.lauf(p, m)])), jahr = p => summe(imJahr(), y => M.lauf(p, y)?.wert || 0), diff = p => start ? 0 : x[p.id].w - x[p.id].vor;
  const kopf = (t, l, kl) => `<tr class="${kl}"><td>${t}</td><td class="z">${eur(summe(l, p => x[p.id].w))}</td><td class="z">${start ? '' : vz(summe(l, diff))}</td><td class="z breit">${!start && l.some(markt) ? vz(summe(l, jahr)) : ''}</td></tr>`;
  const zeile = p => `<tr><td><button type="button" class="textlink" data-tat="position" data-id="${esc(p.id)}">${esc(p.name)}</button><small>${esc([U.gruppe === 'institut' ? p.art : p.institut, p.zweck].filter(Boolean).join(' · '))}${x[p.id].auto ? ' <span class="pille">fortgeschrieben</span>' : ''}</small></td><td class="z">${eur(x[p.id].w)}</td><td class="z">${start ? '' : vz(diff(p))}</td><td class="z breit">${markt(p) && !start ? vz(jahr(p)) : ''}</td></tr>`;
  const tHead = `<thead><tr><th>Position</th><th class="z">Stand</th><th class="z">${start ? '' : 'zum Vormonat'}</th><th class="z breit">${start ? '' : 'Wertentwicklung ' + jahrVon(m)}</th></tr></thead>`;
  const ohne = D.positionen.filter(p => p.anfang === null), weg = M.pos.filter(p => !M.sichtbar(p));
  const knopfListe = l => l.map(p => `<button type="button" class="textlink" data-tat="bearbeiten" data-id="${esc(p.id)}">${esc(p.name)}</button>`).join(', ');
  box.innerHTML = `
  <div class="leiste">${inh.length > 1 ? chips('inhaber', 'Inhaber', ['Alle', ...inh].map(y => [y, y]), U.inhaber) : ''}
    ${chips('gruppe', 'Gruppieren', [['klasse', 'Verfügbarkeit'], ['institut', 'Institut'], ['inhaber', 'Inhaber']], U.gruppe)}
    <button type="button" class="zweit" data-tat="neuePosition">Position hinzufügen</button></div>
  <div class="karte"><div class="zeile"><h2>Konten, Depots und Vorsorge</h2>${start ? '' : '<a class="textlink" href="#depotwerte">Depotwerte eintragen</a>'}</div>
  <table>${tHead}${gr.map(g => { const l = pos.filter(p => key(p) === g); return `<tbody>${kopf(esc(g), l, 'gruppe')}${l.map(zeile).join('')}</tbody>`; }).join('')}<tbody>${kopf('Gesamtvermögen', pos, 'summe')}</tbody></table>
  <p class="klein">${start ? `Ausgangsstand Ende ${mLang(m)}.` : 'Konten rechnen sich aus Basisplan, Buchungen und Geldbewegungen. Ein Klick auf den Namen zeigt die Rechnung. Einnahmen und Fixkosten des laufenden Monats gelten ab dem 1. als gebucht, mitten im Monat kann der Stand bei der Bank deshalb abweichen.'}</p>
  ${ohne.length ? `<p class="klein">Noch ohne Anfangsstand: ${knopfListe(ohne)}</p>` : ''}${weg.length ? `<p class="klein">Beendet: ${knopfListe(weg)}</p>` : ''}</div>
  ${kind.length ? `<div class="karte"><div class="zeile"><h2>Kindervermögen</h2><span class="klein">zählt nicht zum Gesamtvermögen</span></div><table>${tHead}<tbody>${kind.map(zeile).join('')}</tbody></table></div>` : ''}
  ${start ? '' : `<div class="karte"><h2>Was hat das Vermögen verändert?</h2><div id="c-zerlegung"></div>
  <p class="klein">Übriges ist der Rest auf den Girokonten, dazu Rückstellungen, Einmaliges, Zinsen und Abgleich.${M.kinder.length ? ' Beiträge für die Kinder erhöhen nur das Kindervermögen und fehlen hier.' : ''}${U.inhaber !== 'Alle' ? ' Mit Inhaber-Filter zählen auch Umbuchungen zwischen euch dazu.' : ''}</p></div>`}`;
  if (!start) saeulen('c-zerlegung', { reihen: [{ k: 'spar', name: M.kinder.length ? 'Sparleistung ohne Kinder' : 'Sparleistung', farbe: '--k-spar' }, { k: 'wert', name: 'Wertentwicklung', farbe: '--k-wert' }, { k: 'rest', name: 'Übriges', farbe: '--k-rest' }], daten: letzte13().filter(y => y > M.basis).map(y => ({ m: y, ...M.zerlege(y, M.haushalt.filter(passt)) })) });
}

function geldfluss() {
  const box = $('s-geldfluss');
  if (!M.basis) { box.innerHTML = ersteSchritte(); return; }
  const start = M.jetzt === M.basis, pm = start ? M.erster : M.jetzt, mon = imJahr();
  const spar = M.pos.filter(p => !giro(p)).map(p => ({ p, je: M.planIn(p, pm), jahr: summe(mon.filter(m => m >= p.seit), m => M.planIn(p, m)) })).filter(x => x.je || x.jahr);
  const zaehlt = spar.filter(x => R.sparziel(x.p)).sort((a, b) => istKind(a.p) - istKind(b.p)), rueck = spar.filter(x => !R.sparziel(x.p));
  const zeile = x => `<tr><td><b>${esc(x.p.name)}</b><small>${esc(x.p.zweck)}${istKind(x.p) ? (x.p.zweck ? ', ' : '') + 'zählt zum Kindervermögen' : ''}</small></td><td class="z">${eur(x.je)}</td><td class="z">${eur(x.jahr)}</td></tr>`;
  const ziel = b => !b.von ? `Einnahme auf ${name(b.nach)}` : !b.nach ? `Bezahlt von ${name(b.von)}` : `${name(b.von)} → ${name(b.nach)}`;
  const l = D.bewegungen.slice().sort((a, b) => b.datum.localeCompare(a.datum) || b.erfasst_am.localeCompare(a.erfasst_am)), J = jahrVon(pm);
  const bewZeile = b => `<tr><td><b>${esc(b.art === 'abgleich' ? 'Zinsen und Abgleich' : b.text || 'Ohne Notiz')}</b><small>${dat(b.datum)} · ${esc(b.art === 'abgleich' ? name(b.nach) : ziel(b))}</small></td><td class="z">${b.art === 'abgleich' ? vzGenau(b.betrag) : (!b.von ? '+' : !b.nach ? '−' : '') + genau(b.betrag)}</td><td class="z"><button type="button" class="textlink" data-tat="bewWeg" data-id="${esc(b.id)}" aria-label="${esc(b.text || 'Eintrag')} löschen">Löschen</button></td></tr>`;
  const neu = l.filter(b => jahrVon(b.datum) >= J), alt = l.filter(b => jahrVon(b.datum) < J);
  box.innerHTML = `<div class="halb oben">
  <div class="karte"><div class="zeile"><h2>Sparbeiträge</h2><a class="textlink" href="#plan">Plan aus Excel übernehmen</a></div>
    ${spar.length ? `<table><thead><tr><th>Ziel</th><th class="z">im ${mName(pm)}</th><th class="z">${jahrVon(pm)} bisher</th></tr></thead><tbody>${zaehlt.map(zeile).join('')}
    <tr class="summe"><td>Sparleistung</td><td class="z">${eur(summe(zaehlt, x => x.je))}</td><td class="z">${eur(summe(zaehlt, x => x.jahr))}</td></tr></tbody>
    ${rueck.length ? `<tbody><tr class="gruppe"><td>Rückstellungen</td><td></td><td></td></tr>${rueck.map(zeile).join('')}</tbody>` : ''}
    </table>` : '<p>Im Plan stehen noch keine Sparbeiträge.</p>'}
    <p class="klein">Du pflegst Sparbeiträge nur im Basisplan in Excel. Sie erhöhen hier jeden Monat automatisch den Stand des Ziels. Ob ein Konto für Sparen oder Rückstellungen da ist, legst du in der Position fest.</p></div>
  <div class="karte"><div class="zeile"><h2>Umbuchungen und Einmaliges</h2>${start ? '' : '<button type="button" class="zweit" data-tat="neueBewegung">Bewegung erfassen</button>'}</div>
    ${start ? `<p>Bewegungen kannst du ab dem 1. ${mLang(M.erster)} erfassen.</p>` : neu.length ? `<table><tbody>${neu.map(bewZeile).join('')}</tbody></table>` : `<p>In ${J} gibt es noch keine Einträge.</p>`}
    ${alt.length ? `<details><summary>Frühere Jahre</summary><table><tbody>${alt.map(bewZeile).join('')}</tbody></table></details>` : ''}
    <p class="rot" id="w-fehler" role="alert"></p>
    <p class="klein">Hierher gehört nur, was weder im Basisplan noch in der Haushalts-App steht. Budgets bleiben unberührt.</p></div></div>`;
}

function budget() {
  const h = D.heute, mon = einzig([h, ...Object.keys(D.buchungen), ...Object.keys(D.budgetverlauf)]).filter(m => m <= h).sort().reverse();
  const m = mon.includes(U.monat) ? U.monat : h, l = B.monat(m), konten = einzig([...l.map(e => e.konto), ...(D.buchungen[m] || []).map(b => b.konto)]), box = $('s-budget');
  const wahlMonat = `<div class="leiste"><label class="wahl"><span>Monat</span><select class="eingabe schmal" id="bm">${opt(mon.map(x => [x, mLang(x)]), m)}</select></label></div>`;
  const k = konten.includes(U.konto) ? U.konto : konten[0], budName = c => l.find(e => e.konto === c)?.budget || c;
  if (!k) { box.innerHTML = wahlMonat + '<div class="karte"><p>Für diesen Monat gibt es weder Budgets noch Buchungen.</p></div>'; return; }
  const jeKat = x => { const o = {}; (D.buchungen[x] || []).filter(b => b.konto === k).forEach(b => { const c = b.kategorie || 'Ohne Kategorie'; o[c] = (o[c] || 0) + b.betrag; }); return o; };
  const vor = Object.keys(D.buchungen).filter(x => x < m).sort().slice(-12), summeVor = {}; vor.forEach(x => Object.entries(jeKat(x)).forEach(([c, w]) => { summeVor[c] = (summeVor[c] || 0) + w; }));
  const jetzt = jeKat(m), kat = einzig([...Object.keys(jetzt), ...Object.keys(summeVor)]).map(n => ({ n, w: jetzt[n] || 0, d: vor.length ? (summeVor[n] || 0) / vor.length : 0 })).filter(x => x.w || x.d >= 0.5).sort((a, b) => b.w - a.w || b.d - a.d);
  const max = Math.max(1, ...kat.map(x => Math.max(x.w, x.d))), kto = M.pos.find(p => p.konto === k), reihe = mon.filter(x => x <= m).slice(0, 12).reverse().map(x => ({ x, z: B.monat(x).find(e => e.konto === k) }));
  box.innerHTML = `${wahlMonat}
  <div class="karte"><div class="zeile"><h2>Budgets im ${mName(m)}</h2><span class="klein">${m === h ? 'läuft noch' : 'abgeschlossen'}</span></div>${l.length ? l.map(z => budgetBalken(z, m)).join('') : '<p class="klein">Für diesen Monat sind keine Budgets bekannt.</p>'}</div>
  ${konten.length > 1 ? `<div class="leiste">${chips('konto', 'Budget', konten.map(c => [c, budName(c)]), k)}</div>` : ''}
  <div class="halb">
    <div class="karte"><h2>Wohin das Geld ging</h2>${kat.length ? kat.map(x => `<div class="kat"><span>${esc(x.n)}</span><div class="bahn"><i style="width:${Math.max(0, x.w) / max * 100}%"></i>${x.d > 0 ? `<u style="left:${x.d / max * 100}%"></u>` : ''}</div><span class="z">${eur(x.w)}</span></div>`).join('') : '<p class="klein">Noch keine Buchungen.</p>'}
      ${vor.length && kat.length ? `<p class="klein">Der Strich zeigt den Durchschnitt ${vor.length === 1 ? 'des Vormonats' : `der ${vor.length} Vormonate`}.</p>` : ''}</div>
    <div class="karte"><h2>Übertrag von Monat zu Monat</h2><table class="dicht"><thead><tr><th>Monat</th><th class="z">Budget</th><th class="z">Übertrag</th><th class="z">Ausgaben</th><th class="z">Rest</th><th class="z breit">Kontostand</th></tr></thead><tbody>
      ${reihe.map(({ x, z }) => { const s = kto && M.lauf(kto, x); return `<tr><td>${mKurz(x)} ${x.slice(2, 4)}</td><td class="z">${z ? eur(z.betrag) : '–'}</td><td class="z">${z && z.ue ? vz(z.ue) : ''}</td><td class="z">${eur(B.ausgaben(k, x))}</td><td class="z ${z && z.rest < 0 ? 'rot' : ''}">${z ? eur(z.rest) : '–'}</td><td class="z breit">${s ? eur(s.w) : '–'}</td></tr>`; }).join('')}</tbody></table>
      <p class="klein">Buchungen und Budgets kommen aus der Haushalts-App, hier wird nichts eingetragen.${D.uebertragAb ? '' : ' Der Monatsübertrag ist dort noch nicht eingeschaltet.'}</p></div>
  </div>`;
}

/* ---------- Freistellungsaufträge ---------- */
const fsaRows = j => D.freistellung.filter(r => r.jahr === String(j) && r.art === 'auftrag');
function fsaJahr() {
  if (U.fsaJahr) return U.fsaJahr;
  const j = D.heute.slice(0, 4), n = String(+j + 1);
  return D.heute.slice(5) === '12' && !fsaRows(j).length ? n : j;
}
const proPerson = j => D.freistellung.find(r => r.jahr === String(j) && r.art === 'pauschbetrag')?.betrag ?? 1000;   // Stand 2026, je Jahr änderbar
function fsaStand(j) { const liste = fsaRows(j).filter(r => r.betrag), v = summe(liste, r => r.betrag), max = proPerson(j) * 2; return { liste, v, max, frei: max - v }; }
const MIT_ERTRAG = ['Tagesgeld', 'Festgeld', 'Depot', 'Beteiligung'];
const aktive = () => D.positionen.filter(p => p.anfang === null || M.sichtbar(p));
function fsaEntwurf(j, quelle = j) {
  const alt = fsaRows(quelle), inst = einzig([...aktive().filter(p => MIT_ERTRAG.includes(p.art)).map(p => p.institut), ...alt.map(r => r.institut)]).sort((a, b) => a.localeCompare(b, 'de'));
  return {
    jahr: j, neu: quelle !== j, pp: zahlText(proPerson(quelle)),
    rows: inst.flatMap(i => {
      const da = alt.filter(r => r.institut === i), inh = einzig(aktive().filter(p => p.institut === i).map(p => p.inhaber));
      return da.length ? da.map(r => ({ institut: i, von: r.von, betrag: zahlText(r.betrag), genutzt: quelle === j ? zahlText(r.genutzt) : '' })) : [{ institut: i, von: inh.length === 1 ? inh[0] : GEMEINSAM, betrag: '', genutzt: '' }];
    })
  };
}
function freistellung() {
  const j = fsaJahr(), akt = D.heute.slice(0, 4), jahre = einzig([akt, String(+akt + 1), ...D.freistellung.map(r => r.jahr)]).sort();
  if (U.fsa?.jahr !== j) U.fsa = fsaEntwurf(j);
  const f = U.fsa, personen = [GEMEINSAM, ...einzig([...D.positionen.map(p => p.inhaber), ...f.rows.map(r => r.von)]).filter(x => x && x !== GEMEINSAM)], vorjahr = String(+j - 1);
  $('s-freistellung').innerHTML = `
  <div class="leiste">${chips('fsaJahr', 'Jahr', jahre.map(x => [x, x]), j)}${!fsaRows(j).length && fsaRows(vorjahr).length ? `<button type="button" class="zweit" data-tat="fsaVorjahr">Aufträge aus ${vorjahr} übernehmen</button>` : ''}</div>
  <div class="karte"><div class="zeile"><h2>Sparer-Pauschbetrag ${j}</h2><label class="wahl"><span>je Person in €</span><input class="eingabe zahl schmal" id="f-pp" inputmode="numeric" value="${esc(f.pp)}"></label></div>
    <div id="f-kopf"></div><ul class="meldungen" id="f-meldungen" aria-live="polite"></ul></div>
  <div class="karte"><h2>Aufträge je Institut</h2>
    ${f.rows.length ? `<table class="fsa"><thead><tr><th>Institut</th><th>Gilt für</th><th>Auftrag von</th><th class="z">Erteilt in €</th><th class="z">Davon genutzt in €</th></tr></thead><tbody>
    ${f.rows.map((r, n) => `<tr><td><b>${esc(r.institut)}</b></td><td class="klein">${aktive().filter(p => p.institut === r.institut).map(p => esc(p.name)).join(', ') || 'keine laufende Position'}</td>
      <td data-l="Auftrag von"><select class="eingabe" data-f="${n}" data-k="von" aria-label="Auftrag von, ${esc(r.institut)}">${opt(personen, r.von)}</select></td>
      ${[['betrag', 'Erteilt in €'], ['genutzt', 'Davon genutzt in €']].map(([k, t]) => `<td data-l="${t}"><input class="eingabe zahl" data-f="${n}" data-k="${k}" inputmode="decimal" autocomplete="off" aria-label="${t}, ${esc(r.institut)}" value="${esc(r[k])}"></td>`).join('')}</tr>`).join('')}
    </tbody></table>` : '<p>Sobald Konten oder Depots angelegt sind, erscheinen hier ihre Institute.</p>'}
    <div class="zeile"><p class="rot" id="f-fehler" role="alert"></p><button type="button" class="haupt" id="f-ok" data-tat="fsaSpeichern">Aufträge speichern</button></div>
    <p class="klein">Ein Auftrag gilt immer für alle Konten und Depots bei einem Institut. „Genutzt“ ist freiwillig und hilft beim Umverteilen. Die Institute kommen aus eurer Kontenliste. Der Pauschbetrag von 1.000 € je Person ist der Stand 2026, prüfe ihn beim Jahreswechsel.</p></div>`;
  fsaPruefen();
}
function fsaWerte() {
  const falsch = t => { const w = lies(t); return Number.isNaN(w) || w < 0; }, f = U.fsa;
  return { ok: !falsch(f.pp) && !f.rows.some(r => falsch(r.betrag) || falsch(r.genutzt)), pp: Math.max(0, lies(f.pp) || 0), rows: f.rows.map(r => ({ ...r, betrag: lies(r.betrag) || 0, genutzt: lies(r.genutzt) })) };
}
function fsaPruefen() {
  const { ok, pp, rows } = fsaWerte(), v = summe(rows, r => r.betrag), max = pp * 2, frei = max - v, l = [];
  $('f-kopf').innerHTML = `<div class="budget ${frei < 0 ? 'ueber' : ''}"><div class="zeile"><b>${eur(v)} von ${eur(max)} vergeben</b><span class="rest">${eur(Math.abs(frei))} <small>${frei < 0 ? 'zu viel' : 'frei'}</small></span></div>
    <div class="fsa-balken">${rows.filter(x => x.betrag > 0).map(x => `<i style="width:${x.betrag / Math.max(v, max) * 100}%" title="${esc(x.institut)}: ${eur(x.betrag)}"></i>`).join('')}</div></div>`;
  if (!ok) l.push(['schlecht', 'Mindestens eine Eingabe ist keine gültige Zahl.']);
  if (frei < 0) l.push(['schlecht', `Zusammen ${eur(-frei)} über dem Pauschbetrag von ${eur(max)}. Bitte einen Auftrag senken.`]);
  einzig(rows.map(r => r.von)).filter(p => p !== GEMEINSAM).forEach(p => { const s = summe(rows.filter(r => r.von === p), r => r.betrag); if (s > pp) l.push(['schlecht', `Einzelaufträge von ${p}: ${eur(s)}. Erlaubt sind höchstens ${eur(pp)} je Person.`]); });
  if (!l.length && v) l.push(['gut', 'Alle Aufträge liegen innerhalb der Grenzen.']);
  rows.filter(x => x.genutzt > x.betrag * 0.9 && x.betrag > 0).forEach(x => l.push(['warn', `${x.institut}: fast ausgeschöpft, ${eur(x.genutzt)} von ${eur(x.betrag)} genutzt.`]));
  einzig(rows.map(r => r.institut)).filter(i => !rows.some(r => r.institut === i && r.betrag)).forEach(i => l.push(['warn', `${i}: kein Auftrag. Fallen dort Zinsen oder Erträge an, wird Abgeltungsteuer einbehalten.`]));
  $('f-meldungen').innerHTML = l.map(([k, t]) => `<li class="${k}">${esc(t)}</li>`).join('');
  $('f-ok').disabled = !ok || !U.fsa.neu;
}

/* ---------- Depotwerte ---------- */
const wertMonate = () => M.monate.filter(m => m > M.basis).slice(-3).reverse();
const wertMonat = () => wertMonate().includes(U.wertMonat) ? U.wertMonat : M.jetzt;
function depotwerte() {
  const box = $('s-depotwerte');
  if (!M.basis) { box.innerHTML = ersteSchritte(); return; }
  if (M.jetzt === M.basis) { box.innerHTML = `<div class="karte"><h2>Depotwerte</h2><p>Der erste Depotwert ist im ${mLang(M.erster)} an der Reihe. Bis dahin gelten die Anfangsstände.</p></div>`; return; }
  const m = wertMonat(), da = M.pos.filter(p => markt(p) && M.sichtbar(p, m)), basis = M.vorschau(m, Object.fromEntries(da.map(p => [p.id, null])));
  box.innerHTML = `<div class="zeile"><h2>Depotwerte ${mLang(m)}</h2>${chips('wertMonat', 'Monat', wertMonate().map(x => [x, x === D.heute ? mName(x) + ' (läuft)' : mName(x)]), m)}</div>
  <div class="abschluss"><div class="karte eng"><p class="klein">Diese Werte hängen vom Markt ab, deshalb kann die Zentrale sie nicht selbst rechnen. Was du leer lässt, wird fortgeschrieben.</p>
    ${da.length ? da.map(p => { const x = M.lauf(p, m, basis), d = U.werte[p.id] ?? zahlText(M.wertIn(p.id, m)), dazu = cent(x.plan + x.bew + x.neu); return `<div class="stand"><div><b>${esc(p.name)}</b><span class="klein">${esc(p.institut)}, zuletzt ${eur(x.vor)}${dazu ? `, seitdem ${vz(dazu)} eingezahlt` : ''}${istKind(p) ? ', Kindervermögen' : ''}${faellig(p, m) ? '' : p.rhythmus === 'quartal' ? ', diesen Monat nicht nötig' : ', freiwillig'}</span></div>
      <label>${m === D.heute ? 'Wert heute' : 'Wert Ende ' + mName(m)} in €<input class="eingabe zahl" data-w="${esc(p.id)}" inputmode="decimal" autocomplete="off" value="${esc(d)}"></label></div>`; }).join('') : '<p>Es gibt noch keine Depots oder Verträge.</p>'}
  </div><div class="bon"><div id="a-bon"></div><button type="button" class="haupt" id="a-ok" data-tat="werteSpeichern">Werte speichern</button><p class="rot" id="a-fehler" role="alert"></p></div></div>`;
  werteRechnen();
}
function werteNeu() { const neu = {}; let falsch = 0; Object.entries(U.werte).forEach(([id, t]) => { const w = lies(t); if (Number.isNaN(w)) falsch++; else neu[id] = w; }); return { neu, falsch }; }
function werteRechnen() {
  const m = wertMonat(), { neu, falsch } = werteNeu(), r = M.zerlege(m, M.haushalt, M.vorschau(m, neu)), soll = M.pos.filter(p => M.sichtbar(p, m) && faellig(p, m)), hat = p => (p.id in neu ? neu[p.id] : M.wertIn(p.id, m) ?? null) !== null;
  document.querySelectorAll('[data-w]').forEach(i => i.classList.toggle('falsch', Number.isNaN(lies(i.value))));
  $('a-bon').innerHTML = `<h2>Gesamtvermögen</h2><p class="klein">${soll.filter(hat).length} von ${soll.length} Werten eingetragen</p><p class="gross">${eur(r.rein)}</p>${bonZeilen(r, m)}${falsch ? `<p class="rot">${falsch === 1 ? 'Eine Eingabe ist' : falsch + ' Eingaben sind'} keine Zahl.</p>` : ''}`;
  $('a-ok').disabled = !!falsch || !Object.keys(neu).length;
}

/* ---------- Anfangsstände ---------- */
function anfang() {
  const box = $('s-anfang');
  if (!D.positionen.length) { box.innerHTML = ersteSchritte(); return; }
  const h = D.heute, vorschlag = D.positionen.map(p => p.seit).sort()[0], mon = einzig([...R.von_bis(plus(h, -2), plus(h, 1)), vorschlag]).sort(), s = M.erster || (mon.includes(U.start) ? U.start : vorschlag);
  const l = D.positionen.filter(p => p.anfang === null || p.seit === s);
  box.innerHTML = `<h2>Anfangsstände</h2><div class="abschluss"><div class="karte eng">
    ${M.erster ? '' : `<label class="wahl"><span>Die Rechnung beginnt mit</span><select class="eingabe schmal" id="a-start">${opt(mon.map(m => [m, mLang(m)]), s)}</select></label>`}
    <p>Trag je Position den Stand vom <b>${dat(R.letzterTag(plus(s, -1)))}</b> ein, am besten aus dem Kontoauszug. Was du noch nicht weißt, lässt du leer und holst es später nach.</p>
    ${l.map(p => `<div class="stand"><div><b>${esc(p.name)}</b><span class="klein">${esc(p.institut)}${istKind(p) ? ', Kindervermögen' : ''}</span></div><label>Stand in €<input class="eingabe zahl" data-s="${esc(p.id)}" inputmode="decimal" autocomplete="off" value="${esc(U.anfang[p.id] ?? zahlText(p.anfang))}"></label></div>`).join('')}
  </div><div class="bon"><div id="s-bon"></div><button type="button" class="haupt" id="s-ok" data-tat="anfangSpeichern" data-monat="${s}">Anfangsstände speichern</button><p class="rot" id="s-fehler" role="alert"></p></div></div>`;
  anfangRechnen();
}
function anfangRechnen() {
  const f = [...document.querySelectorAll('[data-s]')].map(i => { const w = lies(i.value); i.classList.toggle('falsch', Number.isNaN(w)); return { w, p: D.positionen.find(p => p.id === i.dataset.s) }; }), ok = f.filter(x => x.w !== null && !Number.isNaN(x.w)), falsch = f.length - ok.length - f.filter(x => x.w === null).length;
  $('s-bon').innerHTML = `<h2>Gesamtvermögen zum Start</h2><p class="klein">${ok.length} von ${f.length} Ständen eingetragen</p><p class="gross">${eur(summe(ok.filter(x => !istKind(x.p)), x => x.w))}</p>${ok.some(x => istKind(x.p)) ? `<p class="klein">Dazu Kindervermögen ${eur(summe(ok.filter(x => istKind(x.p)), x => x.w))}</p>` : ''}${falsch ? `<p class="rot">${falsch === 1 ? 'Eine Eingabe ist' : falsch + ' Eingaben sind'} keine Zahl.</p>` : ''}`;
  $('s-ok').disabled = !!falsch || !Object.keys(U.anfang).length;
}

/* ---------- Plan aus Excel ---------- */
function plan() {
  $('s-plan').innerHTML = `<div class="karte"><h2>Plan aus Excel übernehmen</h2>
    <p>Öffne in deinem Basisplan das Blatt „Übergabe“, kopiere die hellblaue Zelle und füge sie hier ein. Nötig ist das nach jeder Änderung am Basisplan und spätestens alle zwölf Monate.</p>
    <label class="klein">Text aus Excel<textarea class="eingabe" id="p-text" rows="4" spellcheck="false" autocomplete="off">${esc(U.uebergabe)}</textarea></label>
    <div id="p-vorschau"></div><p class="rot" id="p-fehler" role="alert"></p></div>
    <p class="klein">Übertragen werden je Konto nur der Restbetrag oder Sparbeitrag im Monat, die Budgets und die Kategorien. Einkommen und einzelne Fixkosten bleiben in Excel.</p>`;
  planVorschau();
}
function planVorschau() {
  const box = $('p-vorschau'); $('p-fehler').textContent = '';
  if (!U.uebergabe.trim()) { box.innerHTML = D.planNeu ? `<p class="klein">Der aktuelle Plan reicht von ${mLang(Object.keys(D.planNeu.monate).sort()[0])} bis ${mLang(Object.keys(D.planNeu.monate).sort().at(-1))}.</p>` : ''; return; }
  let u; try { u = R.uebergabeLesen(U.uebergabe); } catch (e) { box.innerHTML = ''; $('p-fehler').textContent = e.message; return; }
  const p = u.plan && R.parsePlan(u.plan), mon = p ? Object.keys(p.monate).sort() : [], m = mon.find(x => x >= (M.erster && M.erster > D.heute ? M.erster : D.heute)) || mon.at(-1);
  const gleich = (a, b) => a && b && a.trim() === b.trim(), alt = x => p && D.plan[x], posZu = k => D.positionen.find(q => q.konto === k);
  const zurueck = mon.filter(x => x < D.heute && M.basis && x > M.basis && alt(x) && JSON.stringify(Object.entries(alt(x)).sort()) !== JSON.stringify(Object.entries(p.monate[x]).sort()));
  box.innerHTML = `${p ? `<table><thead><tr><th>Konto</th><th class="z">bisher</th><th class="z">neu ab ${mKurz(m)} ${m.slice(0, 4)}</th></tr></thead><tbody>${p.konten.filter(k => p.monate[m][k] || alt(m)?.[k] || !posZu(k)).map(k => { const a = alt(m)?.[k], n = p.monate[m][k] || 0, q = posZu(k); return `<tr><td>${esc(q ? q.name : k)}${q ? (q.name !== k ? `<small>in Excel „${esc(k)}“</small>` : '') : D.positionen.length ? '<small class="rot">keine Position mit diesem Konto</small>' : ''}</td><td class="z">${a === undefined ? '' : eur(a)}</td><td class="z">${a !== undefined && a !== n ? `<b>${eur(n)}</b>` : eur(n)}</td></tr>`; }).join('')}</tbody></table>
    <p class="klein">Reicht von ${mLang(mon[0])} bis ${mLang(mon.at(-1))}. Konten ohne Betrag sind ausgeblendet.</p>` : ''}
    <ul class="meldungen">${zurueck.length ? `<li class="warn">Der Text ändert auch abgeschlossene Monate: ${zurueck.map(mName).join(', ')}. Die Kontostände werden ab dort neu gerechnet.</li>` : ''}
    ${!p ? '<li class="warn">Der Text enthält nur die Budgets, nicht den Plan. Nimm die Zelle aus dem Blatt „Übergabe“.</li>' : ''}
    <li class="${u.budgets ? 'gut' : 'warn'}">${!u.budgets ? 'Der Text enthält keine Budgets. budgets.txt bleibt, wie sie ist.' : gleich(u.budgets, dateien.get('budgets.txt')?.text) ? 'Die Budgets für die Handys bleiben unverändert.' : 'Die Budgets für die Handys (budgets.txt) werden mit aktualisiert.'}</li></ul>
    <button type="button" class="haupt" data-tat="planSpeichern">Plan übernehmen</button>`;
}

/* ---------- Einrichtung und Einstellungen ---------- */
const SCHLUESSEL = 'https://github.com/settings/personal-access-tokens/new?name=Finanzzentrale&expires_in=365&contents=write';
function einrichtung() {
  const e = E && !E.ausApp ? E : {};
  $('s-einrichtung').innerHTML = `<form class="karte schmalbox" id="e-form" novalidate><h2>Mit dem Datenspeicher verbinden</h2>
    <p class="klein">Einmal je Gerät. Die Angaben bleiben nur in diesem Browser.</p>
    <label>GitHub-Benutzername<input class="eingabe" id="e-owner" autocomplete="off" autocapitalize="none" spellcheck="false" value="${esc(e.owner)}"></label>
    <label>Name des privaten Datenspeichers<input class="eingabe" id="e-repo" autocomplete="off" autocapitalize="none" spellcheck="false" value="${esc(e.repo)}" placeholder="derselbe wie in der Haushalts-App"></label>
    <label>Zugangsschlüssel für dieses Gerät<input class="eingabe" id="e-token" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_…"></label>
    <p class="klein"><a href="${SCHLUESSEL}" target="_blank" rel="noreferrer noopener">Schlüssel auf GitHub erzeugen</a>. Name, Laufzeit und Recht sind dort vorausgefüllt. Wähle unter „Repository access“ nur den Datenspeicher aus.</p>
    <label>Wer nutzt dieses Gerät?<input class="eingabe" id="e-geraet" autocomplete="off" maxlength="20" value="${esc(e.geraet)}" placeholder="z. B. dein Vorname"></label>
    <p class="rot" id="e-fehler" role="alert"></p><div class="zeile"><button type="submit" class="haupt" id="e-ok">Verbinden</button>${E ? '<a class="textlink" href="#einstellungen">Abbrechen</a>' : ''}</div></form>`;
}
async function verbinden() {
  const w = id => $(id).value.trim(), e = { owner: w('e-owner').replace(/^@/, ''), repo: w('e-repo'), token: w('e-token'), geraet: w('e-geraet') }, sag = t => { $('e-fehler').textContent = t; };
  if (Object.values(e).some(x => !x)) return sag('Bitte alle vier Felder ausfüllen.');
  if (!/^(github_pat_|ghp_)/.test(e.token)) return sag('Das sieht nicht nach einem GitHub-Schlüssel aus. Er beginnt mit github_pat_.');
  sag(''); $('e-ok').disabled = true;
  try {
    const r = await gh('GET', '', null, e);
    if (r?.private !== true) return sag(OEFFENTLICH);
    localStorage.setItem(STORE, JSON.stringify(e));
    E = e; dateien = new Map(); D = null; U = leereAnsicht(); location.hash = 'uebersicht'; zeige(); lade();
  } catch (x) { sag(meldung(x)); } finally { if ($('e-ok')) $('e-ok').disabled = false; }
}
function einstellungen() {
  const t = E.token;
  $('s-einstellungen').innerHTML = `<div class="karte schmalbox"><h2>Einstellungen</h2>
    <dl class="rechnung">${[['Benutzername', E.owner], ['Datenspeicher', E.repo], ['Dieses Gerät', E.geraet || '–'], ['Schlüssel', t.slice(0, 11) + '…' + t.slice(-4)], ['Version', VERSION]].map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>
    ${E.ausApp ? '<p class="klein">Dieses Gerät nutzt die Verbindung der Haushalts-App. Ändern und abmelden kannst du dort.</p>' : '<div class="zeile"><a class="zweit" href="#einrichtung">Verbindung ändern</a><button type="button" class="zweit gefahr" data-tat="abmelden">Abmelden</button></div>'}</div>
    <div class="karte schmalbox"><h2>Pflege</h2><p><a class="textlink" href="#plan">Plan aus Excel übernehmen</a></p><p><a class="textlink" href="#anfang">Anfangsstände ansehen und ändern</a></p>
    <p class="klein">Jede Änderung bleibt in der Historie des Datenspeichers auf GitHub erhalten und lässt sich dort zurückholen.</p></div>`;
}

/* ---------- Dialoge ---------- */
const auf = html => { $('dialog-inhalt').innerHTML = html; if (!$('dialog').open) $('dialog').showModal(); };
const kopfzeile = (t, zu = 'Schließen') => `<div class="zeile"><h2>${esc(t)}</h2><button type="button" class="textlink" data-tat="zu">${zu}</button></div>`;
/* Abgleich gegen das letzte Monatsende, bei Tagesgeld auch gegen heute. Mitten im Monat wäre ein Girokonto nicht vergleichbar. */
function abgleichZeiten(p) {
  const l = [], vor = plus(M.jetzt, -1);
  if (M.jetzt === M.basis || p.seit > M.jetzt) return l;
  if (!giro(p)) l.push([heute(), 'heute']);
  if (vor > M.basis && vor >= p.seit) l.push([R.letzterTag(vor), 'am ' + dat(R.letzterTag(vor))]);
  return l;
}
function dialogPosition(id) {
  const p = D.positionen.find(x => x.id === id), m = M.jetzt, x = M.lauf(p, m), ms = M.monate.filter(y => M.lauf(p, y)).slice(-13), zeiten = markt(p) ? [] : abgleichZeiten(p);
  const z = (t, w) => `<dt>${t}</dt><dd>${w}</dd>`, wenn = (t, w) => w ? z(t, vzGenau(w)) : '';
  auf(`${kopfzeile(p.name)}
    <p class="klein">${esc([p.institut, p.art, p.inhaber, p.zweck].filter(Boolean).join(' · '))}${p.rhythmus === 'quartal' ? ' · Wert alle drei Monate' : ''}${istKind(p) ? ' · Kindervermögen' : ''}</p>
    <dl class="rechnung">${x.basis ? '' : `${x.neu ? z('Neu aufgenommen mit', genau(x.neu)) : z('Ende ' + mLang(plus(m, -1)), genau(x.vor))}${wenn(giro(p) ? 'Einnahmen abzüglich Fixkosten und Sparen' : 'Sparbeitrag', x.plan)}${wenn('Ausgaben aus der Haushalts-App', -x.aus)}${wenn('Umbuchungen und Einmaliges', x.bew)}${wenn('Zinsen und Abgleich', x.abgl)}${wenn('Wertentwicklung', x.wert)}`}
      <dt class="summe">${x.basis ? 'Ende ' + mLang(m) : x.auto ? 'Heute, fortgeschrieben' : 'Heute'}</dt><dd class="summe">${genau(x.w)}</dd></dl>
    ${zeiten.length ? `<div class="abgleich"><label class="klein">Echter Stand laut Bank in € (freiwillig)<input class="eingabe zahl" id="g-wert" inputmode="decimal" autocomplete="off"></label>
      <label class="klein">Stand<select class="eingabe" id="g-wann">${opt(zeiten)}</select></label><button type="button" class="zweit" data-tat="abgleichen" data-id="${esc(p.id)}">Abgleichen</button></div>
      <p class="klein" id="g-text" role="status">Eine Abweichung, etwa durch Zinsen oder eine vergessene Buchung, wird als „Zinsen und Abgleich“ gebucht.</p>` : giro(p) && !x.basis ? `<p class="klein">Mit dem echten Kontostand abgleichen kannst du ab ${mLang(plus(M.erster > p.seit ? M.erster : p.seit, 1))}, immer zum letzten Monatsende.</p>` : ''}
    <div id="c-pos"></div><div><button type="button" class="zweit" data-tat="bearbeiten" data-id="${esc(p.id)}">Position bearbeiten</button></div>`);
  if (ms.length > 1) saeulen('c-pos', { stapel: true, hoehe: 180, reihen: [{ k: 'w', name: 'Stand', farbe: '--k-' + klasse(p) }], daten: ms.map(y => ({ m: y, w: M.lauf(p, y).w })) });
}
function dialogBearbeiten(id) {
  const alt = D.positionen.find(x => x.id === id), h = D.heute, erst = M.erster || D.positionen.map(p => p.seit).sort()[0], std = erst ? (erst > h ? erst : h) : h;
  const p = alt || { name: '', institut: '', art: 'Depot', inhaber: GEMEINSAM, zweck: '', rhythmus: 'monat', konto: '', kind: '', seit: std, anfang: 0 };
  const konten = einzig([...(D.planNeu ? D.planNeu.konten : []), ...(D.config ? D.config.konten : []), p.konto]).filter(Boolean), monate = einzig([...R.von_bis(erst && erst < plus(h, -12) ? erst : plus(h, -12), plus(h, 1)), p.seit]).sort();
  const benutzt = alt && (D.werte.some(w => w.position === id) || D.bewegungen.some(b => b.von === id || b.nach === id)), x = alt && M.lauf(alt, M.jetzt), leer = x && Math.abs(x.w) < 0.005;
  const daten = k => `<datalist id="l-${k}">${einzig([...(k === 'inhaber' ? [GEMEINSAM] : []), ...D.positionen.map(q => q[k])]).map(i => `<option value="${esc(i)}">`).join('')}</datalist>`;
  auf(`${kopfzeile(alt ? 'Position bearbeiten' : 'Position hinzufügen', 'Abbrechen')}
    <div class="felder"><label>Bezeichnung<input class="eingabe" id="n-name" value="${esc(p.name)}" placeholder="z. B. Altersvorsorgedepot"></label>
    <label>Institut<input class="eingabe" id="n-institut" list="l-institut" value="${esc(p.institut)}">${daten('institut')}</label>
    <label>Art<select class="eingabe" id="n-art">${opt(ARTEN, p.art)}</select></label>
    <label>Inhaber<input class="eingabe" id="n-inhaber" list="l-inhaber" value="${esc(p.inhaber)}">${daten('inhaber')}</label>
    <label>Zweck<input class="eingabe" id="n-zweck" value="${esc(p.zweck)}"></label>
    <label>Zählt zum<select class="eingabe" id="n-kind">${opt([['', 'Gesamtvermögen'], ['ja', 'Kindervermögen']], p.kind)}</select></label>
    <label id="n-bei">Beiträge zählen als<select class="eingabe" id="n-beitrag">${opt([['', 'Sparleistung'], ['rueckstellung', 'Rückstellung']], p.beitrag || '')}</select></label>
    <label>Konto in Excel<select class="eingabe" id="n-konto">${opt([['', 'kommt dort nicht vor'], ...konten], p.konto)}</select></label>
    <label id="n-rhy">Wert eintragen<select class="eingabe" id="n-rhythmus">${opt([['monat', 'jeden Monat'], ['quartal', 'alle drei Monate'], ['nie', 'nicht erinnern']], p.rhythmus || 'monat')}</select></label>
    <label>Rechnet mit ab<select class="eingabe" id="n-seit">${opt(monate.map(m => [m, mLang(m)]), p.seit)}</select></label>
    <label><span id="n-anfangText"></span><input class="eingabe zahl" id="n-anfang" inputmode="decimal" autocomplete="off" value="${esc(zahlText(p.anfang))}"></label></div>
    <p class="klein">Kommt das Geld von einem eurer Konten, lass den Stand auf 0 und erfasse eine Umbuchung. Sparbeiträge trägst du im Basisplan ein, dort muss das Konto in den Stammdaten stehen.</p>
    <p class="rot" id="n-fehler" role="alert"></p><div class="zeile"><button type="button" class="haupt" data-tat="positionSpeichern" data-id="${esc(id || '')}">Speichern</button>
    ${alt ? `<span class="klein">${alt.bis ? '<button type="button" class="textlink" data-tat="wiederauf" data-id="' + esc(id) + '">Wieder aufnehmen</button>' : leer && benutzt ? '<button type="button" class="textlink" data-tat="beenden" data-id="' + esc(id) + '">Position beenden</button>' : ''}
      ${!benutzt ? `<button type="button" class="textlink rot" data-tat="positionWeg" data-id="${esc(id)}">Löschen</button>` : !leer ? 'Beenden geht, sobald der Stand 0 ist.' : ''}</span>` : ''}</div>`);
  bearbeitenFolge();
}
function bearbeitenFolge() { $('n-anfangText').textContent = `Stand am ${dat(R.letzterTag(plus($('n-seit').value, -1)))} in €`; $('n-rhy').hidden = !markt({ art: $('n-art').value }); $('n-bei').hidden = giro({ art: $('n-art').value }); }
function dialogBewegung() {
  const p = M.pos.filter(x => M.sichtbar(x)).map(x => [x.id, x.name]), tagesgeld = M.pos.find(x => x.art === 'Tagesgeld' && M.sichtbar(x));
  auf(`${kopfzeile('Bewegung erfassen', 'Abbrechen')}
    <div class="felder"><label>Betrag in €<input class="eingabe zahl" id="b-betrag" inputmode="decimal" autocomplete="off"></label>
    <label>Datum<input class="eingabe" id="b-datum" type="date" value="${heute()}" min="${M.erster}-01" max="${heute()}"></label>
    <label>Von<select class="eingabe" id="b-von">${opt([...p, ['', 'Von außen (Einnahme)']], tagesgeld?.id)}</select></label>
    <label>Nach<select class="eingabe" id="b-nach">${opt([['', 'Bezahlt (Ausgabe)'], ...p])}</select></label>
    <label class="ganz">Wofür<input class="eingabe" id="b-text" maxlength="80" placeholder="z. B. Kfz-Versicherung, Jahresbeitrag"></label></div>
    <p class="klein" id="b-folge" role="status"></p><p class="rot" id="n-fehler" role="alert"></p><button type="button" class="haupt" data-tat="bewSpeichern">Speichern</button>`);
  folge(); $('b-betrag').focus();
}
function folge() {
  const v = $('b-von').value, n = $('b-nach').value, w = lies($('b-betrag').value), b = w > 0 ? genau(w) : 'den Betrag';
  $('b-folge').textContent = v === n ? 'Bitte zwei verschiedene Seiten wählen.' : !v ? `${name(n)} steigt um ${b}. Zählt als Einmaliges, nicht als Sparleistung.`
    : !n ? `${name(v)} sinkt um ${b}. Der Umweg über das Girokonto muss nicht erfasst werden, das Budget bleibt unberührt.` : `${name(v)} sinkt und ${name(n)} steigt um ${b}. Zählt weder als Ausgabe noch als Sparleistung.`;
}

/* ---------- Aktionen ---------- */
async function speichere(knopf, fehlerId, arbeit, danach) {
  const text = knopf.textContent, sag = t => { if ($(fehlerId)) $(fehlerId).textContent = t; };
  knopf.disabled = true; knopf.textContent = 'Speichert …'; sag('');
  try { await arbeit(); status('Gespeichert'); danach?.(); }
  catch (e) { sag('Nicht gespeichert. ' + meldung(e)); }
  if (knopf.isConnected) { knopf.disabled = false; knopf.textContent = text; }
}
/* Zweiter Klick bestätigt */
function sicher(knopf, frage) {
  if (knopf.dataset.sicher) return true;
  const alt = knopf.textContent; knopf.dataset.sicher = '1'; knopf.textContent = frage;
  setTimeout(() => { delete knopf.dataset.sicher; if (knopf.textContent === frage) knopf.textContent = alt; }, 5000);
  return false;
}
const zu = () => { $('dialog').close(); zeige(); };
const TATEN = {
  zu: () => $('dialog').close(),
  position: b => dialogPosition(b.dataset.id),
  bearbeiten: b => dialogBearbeiten(b.dataset.id),
  neuePosition: () => dialogBearbeiten(null),
  neueBewegung: dialogBewegung,
  listeWeg: () => { U.liste = null; zeige(); },
  listeSpeichern: b => speichere(b, 'k-fehler', () => tabelleAendern('positionen.csv', da => { if (da.length) throw new Error('Es gibt schon eine Kontenliste. Bitte die Seite neu laden.'); return U.liste; }, 'Kontenliste angelegt'), () => { U.liste = null; zeige(); }),
  positionSpeichern(b) {
    const f = k => $('n-' + k).value.trim(), a = lies(f('anfang')), id = b.dataset.id || neueId('p'), sag = t => { $('n-fehler').textContent = t; };
    const p = Object.fromEntries(['name', 'institut', 'art', 'inhaber', 'zweck', 'kind', 'konto', 'rhythmus', 'seit', 'beitrag'].map(k => [k, f(k)]));
    if (!p.name || !p.institut || !p.inhaber) return sag('Bitte Bezeichnung, Institut und Inhaber angeben.');
    if (Number.isNaN(a)) return sag('Der Stand ist keine Zahl.');
    const da = p.konto && D.positionen.find(q => q.konto === p.konto && q.id !== id); if (da) return sag(`Das Konto „${p.konto}“ gehört schon zu „${da.name}“.`);
    if (D.bewegungen.some(x => (x.von === id || x.nach === id) && x.datum.slice(0, 7) < p.seit) || D.werte.some(x => x.position === id && x.monat < p.seit)) return sag(`Vor ${mLang(p.seit)} gibt es schon Einträge zu dieser Position. Wähle einen früheren Monat.`);
    if (!markt(p)) p.rhythmus = '';
    if (giro(p)) p.beitrag = '';
    speichere(b, 'n-fehler', () => tabelleAendern('positionen.csv', l => { const neu = { id, bis: '', ...l.find(x => x.id === id), ...p, anfang: a }; return l.some(x => x.id === id) ? l.map(x => x.id === id ? neu : x) : [...l, neu]; }, b.dataset.id ? 'Position geändert' : 'Position angelegt'), zu);
  },
  beenden: b => speichere(b, 'n-fehler', () => tabelleAendern('positionen.csv', l => l.map(x => x.id === b.dataset.id ? { ...x, bis: plus(M.jetzt, -1) } : x), 'Position beendet'), zu),
  wiederauf: b => speichere(b, 'n-fehler', () => tabelleAendern('positionen.csv', l => l.map(x => x.id === b.dataset.id ? { ...x, bis: '' } : x), 'Position wieder aufgenommen'), zu),
  positionWeg: b => { if (sicher(b, 'Wirklich löschen?')) speichere(b, 'n-fehler', () => tabelleAendern('positionen.csv', l => l.filter(x => x.id !== b.dataset.id), 'Position gelöscht'), zu); },
  bewSpeichern(b) {
    const betrag = lies($('b-betrag').value), von = $('b-von').value, nach = $('b-nach').value, datum = $('b-datum').value, sag = t => { $('n-fehler').textContent = t; };
    if (!(betrag > 0)) return sag('Bitte einen Betrag über 0 eingeben.');
    if (von === nach) return sag('Von und Nach müssen verschieden sein.');
    if (!R.istDatum(datum) || datum > heute() || datum < M.erster + '-01') return sag(`Bitte ein Datum zwischen dem ${dat(M.erster + '-01')} und heute wählen.`);
    const spaet = [von, nach].map(id => D.positionen.find(p => p.id === id)).find(p => p && p.seit > datum.slice(0, 7)); if (spaet) return sag(`„${spaet.name}“ rechnet erst ab ${mLang(spaet.seit)} mit.`);
    const neu = { id: neueId('b'), datum, von, nach, betrag, text: $('b-text').value.trim(), art: 'bewegung', ...stempel() };
    speichere(b, 'n-fehler', () => tabelleAendern('bewegungen.csv', l => [...l.filter(x => x.id !== neu.id), neu], 'Bewegung erfasst'), zu);
  },
  bewWeg: b => { if (sicher(b, 'Wirklich?')) speichere(b, 'w-fehler', () => tabelleAendern('bewegungen.csv', l => l.filter(x => x.id !== b.dataset.id), 'Bewegung gelöscht'), zeige); },
  abgleichen(b) {
    const p = D.positionen.find(x => x.id === b.dataset.id), w = lies($('g-wert').value), datum = $('g-wann').value, sag = t => { $('g-text').textContent = t; };
    if (w === null || Number.isNaN(w)) return sag('Bitte den Stand als Zahl eingeben.');
    const diff = cent(w - M.lauf(p, datum.slice(0, 7)).w); if (!diff) return sag('Der Stand stimmt genau.');
    const neu = { id: neueId('b'), datum, von: '', nach: p.id, betrag: diff, text: '', art: 'abgleich', ...stempel() };
    speichere(b, 'g-text', () => tabelleAendern('bewegungen.csv', l => [...l.filter(x => x.id !== neu.id), neu], 'Kontostand abgeglichen'), () => { zeige(); dialogPosition(p.id); sag(`Abgeglichen, ${vzGenau(diff)} gebucht.`); });
  },
  werteSpeichern(b) {
    const { neu } = werteNeu(), m = wertMonat(), s = stempel(), n = Object.values(neu).filter(x => x !== null).length;
    speichere(b, 'a-fehler', () => tabelleAendern('werte.csv', l => [...l.filter(r => !(r.monat === m && r.position in neu)), ...Object.entries(neu).filter(([, w]) => w !== null).map(([position, wert]) => ({ position, monat: m, wert, ...s }))].sort((a, c) => a.monat.localeCompare(c.monat) || a.position.localeCompare(c.position)), `Depotwerte ${m}: ${n}`), () => { U.werte = {}; location.hash = 'uebersicht'; });
  },
  anfangSpeichern(b) {
    const neu = Object.fromEntries(Object.entries(U.anfang).map(([id, t]) => [id, lies(t)])), s = b.dataset.monat;
    speichere(b, 's-fehler', () => tabelleAendern('positionen.csv', l => l.map(p => p.id in neu ? { ...p, anfang: neu[p.id], seit: s } : p.anfang === null ? { ...p, seit: s } : p), 'Anfangsstände eingetragen'), () => { U.anfang = {}; location.hash = 'uebersicht'; });
  },
  fsaVorjahr: () => { U.fsa = fsaEntwurf(fsaJahr(), String(+fsaJahr() - 1)); freistellung(); },
  fsaSpeichern(b) {
    const { pp, rows } = fsaWerte(), jahr = U.fsa.jahr;
    speichere(b, 'f-fehler', () => tabelleAendern('freistellung.csv', l => [...l.filter(r => r.jahr !== jahr), { jahr, art: 'pauschbetrag', institut: '', von: '', betrag: pp, genutzt: null }, ...rows.filter(r => r.betrag || r.genutzt).map(r => ({ jahr, art: 'auftrag', institut: r.institut, von: r.von, betrag: r.betrag, genutzt: r.genutzt }))], `Freistellungsaufträge ${jahr}`), () => { U.fsa = null; freistellung(); });
  },
  planSpeichern(b) {
    const u = R.uebergabeLesen(U.uebergabe);
    speichere(b, 'p-fehler', async () => {
      if (u.plan) { await dateiAendern('plan.txt', () => u.plan + '\n', 'Plan aus Excel übernommen'); await planFesthalten(); }
      if (u.budgets && (dateien.get('budgets.txt')?.text || '').trim() !== u.budgets) await dateiAendern('budgets.txt', () => u.budgets + '\n', 'Budgets aus Excel übernommen');
    }, () => { U.uebergabe = ''; location.hash = M.basis ? 'geldfluss' : 'uebersicht'; });
  },
  abmelden(b) { if (!sicher(b, 'Wirklich abmelden?')) return; localStorage.removeItem(STORE); E = einstellungenLaden(); dateien = new Map(); D = null; U = leereAnsicht(); location.hash = ''; zeige(); lade(); }
};

/* ---------- Bedienung ---------- */
const SICHTEN = { uebersicht, vermoegen, geldfluss, budget, freistellung, depotwerte, anfang, plan, einstellungen, einrichtung };
let aktuell = '';
const ungespeichert = () => Object.keys(U.werte).length || Object.keys(U.anfang).length || U.fsa?.neu || U.uebergabe.trim();
function zeige() {
  const wunsch = location.hash.slice(1), n = !E ? 'einrichtung' : Object.hasOwn(SICHTEN, wunsch) ? wunsch : 'uebersicht', ohneDaten = !D && n !== 'einrichtung' && n !== 'einstellungen';
  document.body.classList.toggle('ohne', !E);
  Object.keys(SICHTEN).forEach(k => { const zu = ohneDaten || k !== n; $('s-' + k).hidden = zu; if (zu) $('s-' + k).textContent = ''; });
  document.querySelectorAll('nav a').forEach(a => a.hash === '#' + n ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('hinweis').hidden = !ohneDaten && !ladeFehler; $('hinweis').textContent = ladeFehler ? ladeFehler + (D ? ' Angezeigt wird der zuletzt geladene Stand.' : '') : 'Daten werden geladen …';
  $('zur-app').hidden = !(E && localStorage.getItem(APP));
  if (!ohneDaten) SICHTEN[n]();
  if (aktuell && aktuell !== n) scrollTo(0, 0);
  aktuell = n;
}
addEventListener('hashchange', () => { if ($('dialog').open) $('dialog').close(); zeige(); });
addEventListener('beforeunload', ev => { if (ungespeichert()) ev.preventDefault(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - geladen > 60000) lade(); });
addEventListener('online', () => lade());
document.addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  const { tat, wahl, wert } = b.dataset;
  if (b.id === 'neu-laden') lade();
  else if (tat) TATEN[tat](b);
  else if (wahl) {
    if (wahl === 'wertMonat') U.werte = {};
    if (wahl === 'fsaJahr') U.fsa = null;
    U[wahl] = wert; zeige();
    [...document.querySelectorAll(`[data-wahl="${wahl}"]`)].find(x => x.dataset.wert === wert)?.focus({ preventScroll: true });
  }
});
document.addEventListener('input', ev => {
  const e = ev.target, d = e.dataset;
  if (d.w) { U.werte[d.w] = e.value; werteRechnen(); }
  else if (d.s) { U.anfang[d.s] = e.value; anfangRechnen(); }
  else if (e.id === 'p-text') { U.uebergabe = e.value; planVorschau(); }
  else if (e.id === 'bm') { U.monat = e.value; budget(); $('bm').focus(); }
  else if (e.id === 'a-start') { U.start = e.value; anfang(); }
  else if (['b-von', 'b-nach', 'b-betrag'].includes(e.id)) folge();
  else if (e.id === 'n-seit' || e.id === 'n-art') bearbeitenFolge();
  else if (d.f || e.id === 'f-pp') {
    if (d.f) U.fsa.rows[d.f][d.k] = e.value; else U.fsa.pp = e.value;
    U.fsa.neu = true; if (d.k !== 'von') { const w = lies(e.value); e.classList.toggle('falsch', Number.isNaN(w) || w < 0); }
    fsaPruefen();
  }
});
document.addEventListener('change', async ev => {
  if (ev.target.id !== 'k-datei' || !ev.target.files[0]) return;
  try {
    const l = R.tabelleLesen('positionen.csv', await ev.target.files[0].text());
    if (!l.length) throw new Error('Die Datei enthält keine Positionen.');
    if (einzig(l.map(p => p.id)).length !== l.length) throw new Error('In der Datei kommt eine Kennung doppelt vor.');
    U.liste = l; zeige();
  } catch (e) { $('k-fehler').textContent = e.message; }
});
document.addEventListener('submit', ev => { ev.preventDefault(); if (ev.target.id === 'e-form') verbinden(); });

E = einstellungenLaden();
zeige(); lade();
})();
