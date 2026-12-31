/* Finanzzentrale: Dateiformate und Rechenregeln, ohne Oberfläche und ohne Netz.
   Enthält keine Daten, keine Namen und keinen Schlüssel. Budgetlogik wie in der Haushalts-App (app.js). */
(function (ziel) {
'use strict';

/* ---------- Grundlagen ---------- */
const cent = n => Math.round(n * 100) / 100;
const summe = (liste, f) => liste.reduce((s, x) => s + f(x), 0);
const istMonat = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
const istDatum = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
function plus(monat, n) {
  const [j, k] = monat.split('-').map(Number), t = j * 12 + k - 1 + n;
  return Math.floor(t / 12) + '-' + String(t % 12 + 1).padStart(2, '0');
}
function von_bis(a, b) { const l = []; for (let m = a; m <= b; m = plus(m, 1)) l.push(m); return l; }
function letzterTag(monat) { const [j, k] = monat.split('-').map(Number); return monat + '-' + String(new Date(j, k, 0).getDate()).padStart(2, '0'); }
/* Deutsche Eingabe: leer = null, unlesbar = NaN */
function lies(t) {
  t = String(t ?? '').trim().replace(/[\s€]/g, '').replace('−', '-');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  return /^-?\d+(\.\d{1,2})?$/.test(t) ? Number(t) : NaN;
}

/* ---------- CSV: Semikolon, Dezimalpunkt ---------- */
const csvFeld = v => { const s = v === null || v === undefined ? '' : String(v); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
function csvZeilen(text) {
  const zeilen = []; let zeile = [], feld = '', inQ = false;
  text = String(text || '').replace(/^\uFEFF/, '');
  const fertig = () => { zeile.push(feld); feld = ''; if (zeile.length > 1 || zeile[0] !== '') zeilen.push(zeile); zeile = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) { if (c === '"') { if (text[i + 1] === '"') { feld += '"'; i++; } else inQ = false; } else feld += c; }
    else if (c === '"') inQ = true;
    else if (c === ';') { zeile.push(feld); feld = ''; }
    else if (c === '\r' || c === '\n') { if (c === '\r' && text[i + 1] === '\n') i++; fertig(); }
    else feld += c;
  }
  if (feld !== '' || zeile.length) fertig();
  return zeilen;
}
/* Unbekannte Spalten und unlesbare Zahlen werden gemeldet statt still übergangen, damit nichts überschrieben wird. */
const ZAHL = ['anfang', 'wert', 'betrag', 'genutzt'];
const TABELLEN = {
  'positionen.csv': ['id', 'name', 'institut', 'art', 'inhaber', 'zweck', 'rhythmus', 'konto', 'kind', 'seit', 'anfang', 'bis', 'beitrag'],
  'werte.csv': ['position', 'monat', 'wert', 'erfasst_von', 'erfasst_am'],
  'bewegungen.csv': ['id', 'datum', 'von', 'nach', 'betrag', 'text', 'art', 'erfasst_von', 'erfasst_am'],
  'freistellung.csv': ['jahr', 'art', 'institut', 'von', 'betrag', 'genutzt'],
  'planverlauf.csv': ['monat', 'konto', 'betrag']
};
const FREIWILLIG = ['beitrag'];                    // darf in älteren Dateien fehlen
function tabelleLesen(name, text) {
  const spalten = TABELLEN[name], z = csvZeilen(text);
  if (!z.length) return [];
  const kopf = z[0].map(k => k.trim());
  if (spalten.some(s => !kopf.includes(s) && !FREIWILLIG.includes(s))) throw new Error(`${name} hat keine gültige Kopfzeile.`);
  return z.slice(1).filter(f => f.some(x => x.trim())).map((f, i) => {
    const r = {};
    spalten.forEach(s => {
      const t = (f[kopf.indexOf(s)] ?? '').trim();
      if (!ZAHL.includes(s)) { r[s] = t; return; }
      r[s] = t === '' ? null : Number(t.replace(',', '.'));
      if (Number.isNaN(r[s])) throw new Error(`${name}, Zeile ${i + 2}: „${t}“ ist keine Zahl.`);
    });
    const monat = name === 'positionen.csv' ? r.seit : r.monat;
    if (monat !== undefined && !istMonat(monat)) throw new Error(`${name}, Zeile ${i + 2}: „${monat}“ ist kein Monat.`);
    if (r.datum !== undefined && !istDatum(r.datum)) throw new Error(`${name}, Zeile ${i + 2}: „${r.datum}“ ist kein Datum.`);
    if (name === 'positionen.csv' && (!r.id || !r.name)) throw new Error(`${name}, Zeile ${i + 2}: Kennung oder Bezeichnung fehlt.`);
    return r;
  });
}
function tabelleSchreiben(name, rows) {
  const spalten = TABELLEN[name];
  return [spalten.join(';'), ...rows.map(r => spalten.map(s => csvFeld(ZAHL.includes(s) && r[s] !== null && r[s] !== undefined ? r[s].toFixed(2) : r[s])).join(';'))].join('\r\n') + '\r\n';
}
function buchungenLesen(text) {
  const z = csvZeilen(text);
  if (!z.length) return [];
  const kopf = z[0].map(k => k.trim());
  if (!kopf.includes('id') || !kopf.includes('betrag')) throw new Error('Eine Buchungsdatei hat keine gültige Kopfzeile.');
  return z.slice(1).map(f => Object.fromEntries(kopf.map((k, i) => [k, k === 'betrag' ? Number(String(f[i] || '').replace(',', '.')) : f[i] || '']))).filter(b => b.id && Number.isFinite(b.betrag));
}

/* ---------- Texte aus Excel ---------- */
const putzen = t => String(t || '').replace(/^\uFEFF/, '').trim().replace(/^"+|"+$/g, '').replace(/\s*[\r\n]+\s*/g, '');
function parsePlan(text) {
  const t = putzen(text), monate = {}, konten = [];
  if (!/^PL1;/.test(t)) throw new Error('Der Plan muss mit PL1; beginnen.');
  t.split(';').slice(1).map(x => x.trim()).filter(Boolean).forEach(teil => {
    const m = /^(\d{4}-\d{2}):(.*)$/.exec(teil);
    if (!m || !istMonat(m[1])) throw new Error('Unbekannter Teil im Plan: ' + teil.slice(0, 30));
    monate[m[1]] = {};
    m[2].split(',').map(x => x.trim()).filter(Boolean).forEach(e => {
      const x = /^(.+)=(-?\d+)$/.exec(e);
      if (!x) throw new Error('Unlesbarer Eintrag im Plan: ' + e.slice(0, 30));
      const k = x[1].trim();
      if (k in monate[m[1]]) throw new Error(`Das Konto „${k}“ steht doppelt in den Stammdaten.`);
      monate[m[1]][k] = Number(x[2]) / 100;
      if (!konten.includes(k)) konten.push(k);
    });
  });
  if (!konten.length) throw new Error('Der Plan enthält keine Konten.');
  return { monate, konten };
}
function parseBudgetCode(text) {
  const t = putzen(text);
  if (!/^FB[12];/.test(t)) throw new Error('budgets.txt enthält keinen Budget-Code. Er muss mit FB2; beginnen.');
  const cfg = { kategorien: [], monate: {}, konten: [] };
  t.split(';').slice(1).map(x => x.trim()).filter(Boolean).forEach(teil => {
    if (teil.startsWith('K=')) { cfg.kategorien = teil.slice(2).split(',').map(s => s.trim()).filter(Boolean); return; }
    const m = /^(\d{4}-\d{2}):(.*)$/.exec(teil);
    if (!m) throw new Error('Unbekannter Teil im Budget-Code: ' + teil.slice(0, 30));
    cfg.monate[m[1]] = m[2].split(',').map(e => e.trim()).filter(Boolean).map(e => {
      const x = /^(.+)@(.+)=(-?\d+)$/.exec(e);
      if (!x) throw new Error('Unlesbarer Eintrag im Budget-Code: ' + e.slice(0, 30));
      const konto = x[2].trim();
      if (!cfg.konten.includes(konto)) cfg.konten.push(konto);
      return { budget: x[1].trim(), konto, betrag: Number(x[3]) / 100 };
    });
  });
  if (!cfg.konten.length) throw new Error('Der Budget-Code enthält keine Konten mit Budget.');
  return cfg;
}
/* Die Übergabezelle enthält beide Teile, getrennt durch |. Ein einzelner Teil geht auch. */
function uebergabeLesen(text) {
  const t = putzen(text), i = t.search(/\|\s*FB[12];/), erg = { plan: null, budgets: null };
  const teile = i >= 0 ? [t.slice(0, i), t.slice(i + 1)] : [t];
  teile.map(x => x.trim()).forEach(x => {
    if (/^PL1;/.test(x)) { parsePlan(x); erg.plan = x; }
    else if (/^FB[12];/.test(x)) { parseBudgetCode(x); erg.budgets = x; }
    else throw new Error('Das ist nicht der Text aus dem Blatt Übergabe. Er beginnt mit PL1;');
  });
  return erg;
}
function parseUebertrag(text) {
  const m = /^UE1;(aus|\d{4}-(?:0[1-9]|1[0-2]))$/.exec(putzen(text));
  if (!m) throw new Error('uebertrag.txt ist nicht lesbar.');
  return m[1] === 'aus' ? null : m[1];
}
function budgetverlaufLesen(text) {
  const z = csvZeilen(text), v = {};
  if (z.length && z[0].map(k => k.trim()).join(';') !== 'monat;budget;konto;betrag') throw new Error('budgetverlauf.csv hat keine gültige Kopfzeile.');
  z.slice(1).forEach(f => { (v[f[0]] = v[f[0]] || []).push({ budget: f[1], konto: f[2], betrag: Number(f[3]) }); });
  return v;
}

/* Planverlauf: jeder Monat, der je im Plan stand. Der neueste Plan gilt für alle Monate, die er enthält;
   ältere Monate bleiben, auch wenn der nächste Export aus Excel erst später beginnt. */
function planAusRows(rows) { const p = {}; rows.forEach(r => { (p[r.monat] = p[r.monat] || {})[r.konto] = r.betrag; }); return p; }
function planMischen(alt, neu) { return { ...alt, ...neu }; }
function planZuRows(p) { return Object.keys(p).sort().flatMap(monat => Object.entries(p[monat]).map(([konto, betrag]) => ({ monat, konto, betrag }))); }

/* ---------- Vermögen ---------- */
const KLASSE = { Girokonto: 'v', Tagesgeld: 'v', Festgeld: 'v', Depot: 'a', Beteiligung: 'a', Altersvorsorge: 'g', Altersvorsorgedepot: 'g' };
const klasse = p => KLASSE[p.art] || 'v';
const giro = p => p.art === 'Girokonto';
const markt = p => klasse(p) !== 'v';             // Wert hängt vom Markt ab und wird eingetragen
const sparziel = p => !giro(p) && p.beitrag !== 'rueckstellung'; // Beiträge zählen zur Sparleistung, wenn das Konto nicht für Rückstellungen da ist
const istKind = p => p.kind === 'ja';
const faellig = (p, m) => markt(p) && p.rhythmus !== 'nie' && (p.rhythmus !== 'quartal' || Number(m.slice(5)) % 3 === 0);

/* d: positionen, werte, bewegungen, plan {monat:{konto:betrag}}, buchungen {monat:[...]}, heute 'JJJJ-MM'.
   seit = erster gerechneter Monat, anfang = Stand am Ende des Vormonats. */
function modell(d) {
  const pos = d.positionen.filter(p => p.anfang !== null);
  const basis = pos.length ? plus(pos.map(p => p.seit).sort()[0], -1) : null;
  const jetzt = basis === null ? null : (basis > d.heute ? basis : d.heute);
  const monate = basis === null ? [] : von_bis(basis, jetzt);
  const bew = {}, aus = {};
  const merke = (o, id, m, n) => { const k = id + '|' + m; o[k] = (o[k] || 0) + n; };
  d.bewegungen.forEach(b => {
    const m = b.datum.slice(0, 7), art = b.art === 'abgleich' ? 'a' : 'b';
    if (b.nach) merke(bew, art + b.nach, m, b.betrag);
    if (b.von) merke(bew, art + b.von, m, -b.betrag);
  });
  Object.entries(d.buchungen).forEach(([m, rows]) => rows.forEach(r => merke(aus, r.konto, m, r.betrag)));
  const werteVon = {}; d.werte.forEach(w => { if (w.wert !== null) werteVon[w.position + '|' + w.monat] = w.wert; });
  const plan = (p, m) => (p.konto && d.plan[m] && d.plan[m][p.konto]) || 0;

  function reihe(p, werte) {
    const r = {}; let w = null;
    monate.forEach(m => {
      if (m === basis && p.seit === plus(basis, 1)) { w = p.anfang; r[m] = { w, vor: 0, plan: 0, aus: 0, bew: 0, abgl: 0, wert: 0, neu: 0, basis: true }; return; }
      if (m < p.seit) return;
      const x = { vor: w ?? 0, neu: w === null ? p.anfang : 0, plan: plan(p, m), aus: (p.konto && aus[p.konto + '|' + m]) || 0, bew: bew['b' + p.id + '|' + m] || 0, abgl: bew['a' + p.id + '|' + m] || 0, wert: 0 };
      x.w = cent(x.vor + x.neu + x.plan - x.aus + x.bew + x.abgl);
      const e = werte[p.id + '|' + m];
      if (markt(p)) { if (e === undefined) x.auto = true; else { x.wert = cent(e - x.w); x.w = e; } }
      w = x.w; r[m] = x;
    });
    return r;
  }
  const reihen = werte => Object.fromEntries(pos.map(p => [p.id, reihe(p, werte)]));
  const alle = reihen(werteVon);
  const lauf = (p, m, q = alle) => (q[p.id] && q[p.id][m]) || null;
  /* Beendete Positionen rechnen weiter mit und verschwinden nur aus den Listen, solange ihr Stand 0 ist. */
  const sichtbar = (p, m = jetzt) => { const x = lauf(p, m); return !!x && (!p.bis || m <= p.bis || Math.abs(x.w) >= 0.005); };
  const haushalt = pos.filter(p => !istKind(p)), kinder = pos.filter(istKind);
  function zerlege(m, liste = haushalt, q = alle) {
    const r = { rein: 0, vor: 0, spar: 0, rueck: 0, giro: 0, wert: 0, bew: 0, abgl: 0, neu: 0, v: 0, a: 0, g: 0 };
    liste.forEach(p => {
      const x = lauf(p, m, q); if (!x) return;
      r.rein += x.w; r[klasse(p)] += x.w; r.vor += x.vor; r.wert += x.wert; r.bew += x.bew; r.abgl += x.abgl; r.neu += x.neu;
      if (giro(p)) r.giro += x.plan - x.aus; else { r[sparziel(p) ? 'spar' : 'rueck'] += x.plan; r.giro -= x.aus; }
    });
    Object.keys(r).forEach(k => { r[k] = cent(r[k]); });
    r.rest = cent(r.giro + r.rueck + r.bew + r.abgl);
    return r;
  }
  /* Beiträge ins Kindervermögen: Teil der Sparleistung, aber nicht des Gesamtvermögens */
  const sparKinder = m => cent(summe(kinder.filter(sparziel), p => (lauf(p, m) || { plan: 0 }).plan));
  /* Vorschau: dieselbe Rechnung mit anderen Werten für einen Monat ({id: zahl|null}) */
  function vorschau(monat, neu) {
    const w = { ...werteVon };
    Object.entries(neu).forEach(([id, n]) => { if (n === null) delete w[id + '|' + monat]; else w[id + '|' + monat] = n; });
    return reihen(w);
  }
  const wertIn = (id, m) => werteVon[id + '|' + m];
  return { pos, basis, jetzt, erster: basis && plus(basis, 1), monate, haushalt, kinder, lauf, sichtbar, zerlege, sparKinder, vorschau, wertIn, planIn: plan };
}

/* ---------- Budgets, Regeln wie in der Haushalts-App ---------- */
function budgets(d) {
  const plan = d.config ? d.config.monate : {}, start = d.uebertragAb;
  const eintraege = m => (m < d.heute && d.budgetverlauf[m]) || plan[m] || d.budgetverlauf[m] || [];
  const ausgaben = (konto, m) => cent(summe((d.buchungen[m] || []).filter(b => b.konto === konto), b => b.betrag));
  function stand(e, m, ue) {
    const aus = ausgaben(e.konto, m), frei = cent(e.betrag + (ue || 0));
    return { budget: e.budget, konto: e.konto, betrag: e.betrag, ue: ue || 0, aus, frei, rest: cent(frei - aus) };
  }
  /* Übertrag in den Monat m, je Konto. Monate ohne bekannte Budgets zählen nicht mit. */
  function uebertrag(m) {
    const erg = {};
    if (start) for (let x = start; x < m; x = plus(x, 1)) eintraege(x).forEach(e => { erg[e.konto] = stand(e, x, erg[e.konto]).rest; });
    return erg;
  }
  const monat = m => { const u = uebertrag(m); return eintraege(m).map(e => stand(e, m, u[e.konto])); };
  return { monat, ausgaben, eintraege };
}

/* ---------- Was fehlt oder nicht zusammenpasst ---------- */
function pruefe(d, M) {
  const l = [], akt = d.positionen, konten = new Set(akt.map(p => p.konto).filter(Boolean));
  const liste = x => x.map(y => `„${y}“`).join(', ');
  if (M.basis === null) return l;
  const ohne = akt.filter(p => p.anfang === null);
  if (ohne.length) l.push({ text: `Ohne Anfangsstand und deshalb noch nicht mitgerechnet: ${liste(ohne.map(p => p.name))}.`, ziel: 'anfang', tat: 'Anfangsstand eintragen' });
  const planMonate = Object.keys(d.plan).sort(), gerechnet = M.monate.slice(1);
  if (!planMonate.length) l.push({ text: 'Es fehlt noch der Plan aus Excel. Ohne ihn ändern sich die Kontostände nur durch Buchungen und Bewegungen.', ziel: 'plan', tat: 'Plan übernehmen' });
  else {
    const luecken = gerechnet.filter(m => !d.plan[m]);
    if (luecken.length) l.push({ monate: luecken, text: 'Im Plan aus Excel fehlt', ziel: 'plan', tat: 'Plan übernehmen' });
    else if (planMonate[planMonate.length - 1] <= plus(M.jetzt, 1)) l.push({ ende: planMonate[planMonate.length - 1], text: 'Der Plan aus Excel endet mit', ziel: 'plan', tat: 'Plan übernehmen' });
    const m = d.plan[M.jetzt] ? M.jetzt : planMonate.find(x => x > M.jetzt) || planMonate[planMonate.length - 1];
    const fremd = Object.keys(d.plan[m]).filter(k => d.plan[m][k] && !konten.has(k));
    if (fremd.length) l.push({ text: `Im Plan stehen Beträge für ${liste(fremd)}, dazu gibt es hier keine Position.`, ziel: 'vermoegen', tat: 'Position anlegen' });
    const los = M.pos.filter(p => giro(p) && M.sichtbar(p) && !(p.konto in d.plan[m]));
    if (los.length) l.push({ text: `${liste(los.map(p => p.name))}: Das Konto kommt im Plan aus Excel nicht vor. Prüfe in der Position den Namen unter „Konto in Excel“.`, ziel: 'vermoegen', tat: 'Zu den Positionen' });
  }
  const gebucht = new Set(gerechnet.flatMap(m => (d.buchungen[m] || []).map(b => b.konto)));
  const fremdB = [...gebucht].filter(k => !konten.has(k));
  if (fremdB.length) l.push({ text: `In der Haushalts-App gibt es Buchungen auf ${liste(fremdB)}, dazu gibt es hier keine Position.`, ziel: 'vermoegen', tat: 'Position anlegen' });
  const doppelt = [...konten].filter(k => akt.filter(p => p.konto === k).length > 1);
  if (doppelt.length) l.push({ text: `${liste(doppelt)} ist mehreren Positionen zugeordnet und wird deshalb doppelt gezählt.`, ziel: 'vermoegen', tat: 'Zu den Positionen' });
  return l;
}

ziel.Rechnen = { cent, summe, istMonat, istDatum, plus, von_bis, letzterTag, lies, csvZeilen, tabelleLesen, tabelleSchreiben, buchungenLesen, parsePlan, parseBudgetCode, uebergabeLesen, parseUebertrag, budgetverlaufLesen, planAusRows, planMischen, planZuRows, KLASSE, klasse, giro, markt, sparziel, istKind, faellig, modell, budgets, pruefe };
if (typeof module !== 'undefined') module.exports = ziel.Rechnen;
})(typeof window === 'undefined' ? globalThis : window);
