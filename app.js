/* Haushalt – Erfassung und Budgetstand.
   Enthält keine Daten, keine Namen und keinen Schlüssel. Alles Persönliche liegt im privaten
   Datenspeicher (budgets.txt, buchungen/JJJJ-MM.csv) oder nur auf dem jeweiligen Handy. */
(function () {
  'use strict';

  var VERSION = '1.1.0';
  var API = 'https://api.github.com';
  var STORE = 'haushalt-app-v1';
  var KOPF = ['id', 'datum', 'betrag', 'kategorie', 'konto', 'notiz', 'erfasst_von', 'erfasst_am'];
  var STANDARD_KATEGORIEN = [
    'Lebensmittel', 'Drogerie & Haushalt', 'Tanken', 'Restaurant & Lieferdienst', 'Hobby & Sport',
    'Persönliches', 'Kinder', 'Ausflüge & Unternehmungen', 'Kleidung', 'Gesundheit & Apotheke',
    'Geschenke', 'Urlaub', 'Geld abheben', 'Sonstiges'
  ];
  var LISTE_ANFANG = 15;

  /* PURE-START */
  function parseBetrag(text) {
    if (typeof text !== 'string') return null;
    var t = text.trim().replace(/[\s€]/g, '');
    if (!t) return null;
    var hatKomma = t.indexOf(',') !== -1, hatPunkt = t.indexOf('.') !== -1;
    if (hatKomma && hatPunkt) t = t.replace(/\./g, '').replace(',', '.');
    else if (hatKomma) t = t.replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
    var n = Number(t);
    return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
  }
  function isoDatum(d) {
    function p(n) { return String(n).padStart(2, '0'); }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function csvFeld(v) {
    var s = v === null || v === undefined ? '' : String(v);
    return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function csvZeilen(text) {
    var zeilen = [], zeile = [], feld = '', inQ = false;
    text = String(text || '').replace(/^﻿/, '');
    function zeileFertig() {
      zeile.push(feld);
      feld = '';
      if (zeile.length > 1 || zeile[0] !== '') zeilen.push(zeile);
      zeile = [];
    }
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (inQ) {
        if (c === '"') {
          if (text[i + 1] === '"') { feld += '"'; i++; } else inQ = false;
        } else feld += c;
      } else if (c === '"') inQ = true;
      else if (c === ';') { zeile.push(feld); feld = ''; }
      else if (c === '\r' || c === '\n') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        zeileFertig();
      } else feld += c;
    }
    if (feld !== '' || zeile.length) zeileFertig();
    return zeilen;
  }
  function csvLesen(text) {
    var z = csvZeilen(text);
    if (!z.length) return [];
    var idx = {};
    z[0].forEach(function (k, i) { idx[k.trim()] = i; });
    if (idx.id === undefined || idx.betrag === undefined) {
      throw new Error('Die Buchungsdatei hat keine gültige Kopfzeile.');
    }
    return z.slice(1).map(function (r) {
      var b = {};
      KOPF.forEach(function (k) { b[k] = idx[k] === undefined ? '' : (r[idx[k]] || ''); });
      b.betrag = Number(String(b.betrag).replace(',', '.'));
      return b;
    }).filter(function (b) { return b.id && isFinite(b.betrag); });
  }
  function csvSchreiben(rows) {
    var out = [KOPF.join(';')];
    rows.forEach(function (b) {
      out.push(KOPF.map(function (k) {
        return csvFeld(k === 'betrag' ? Number(b.betrag).toFixed(2) : b[k]);
      }).join(';'));
    });
    return out.join('\r\n') + '\r\n';
  }
  function sortiere(rows) {
    return rows.slice().sort(function (a, b) {
      return String(a.datum).localeCompare(String(b.datum)) ||
        String(a.erfasst_am).localeCompare(String(b.erfasst_am));
    });
  }
  function wendeAn(rows, ops) {
    var neu = rows.slice();
    ops.forEach(function (op) {
      if (op.art === 'neu') {
        if (!neu.some(function (b) { return b.id === op.buchung.id; })) neu.push(op.buchung);
      } else if (op.art === 'weg') {
        neu = neu.filter(function (b) { return b.id !== op.id; });
      }
    });
    return sortiere(neu);
  }
  function parseBudgetCode(text) {
    var t = String(text || '').replace(/^﻿/, '').trim().replace(/^"+|"+$/g, '').replace(/\s*[\r\n]+\s*/g, '');
    if (!/^FB[12];/.test(t)) {
      throw new Error('budgets.txt enthält keinen Budget-Code. Er muss mit FB2; beginnen.');
    }
    var cfg = { kategorien: [], monate: {}, konten: [] };
    t.split(';').slice(1).forEach(function (teil) {
      teil = teil.trim();
      if (!teil) return;
      if (teil.indexOf('K=') === 0) {
        cfg.kategorien = teil.slice(2).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
        return;
      }
      var m = /^(\d{4}-\d{2}):(.*)$/.exec(teil);
      if (!m) throw new Error('Unbekannter Teil im Budget-Code: ' + teil.slice(0, 30));
      var eintraege = [];
      m[2].split(',').forEach(function (e) {
        e = e.trim();
        if (!e) return;
        var x = /^(.+)@(.+)=(-?\d+)$/.exec(e);
        if (!x) throw new Error('Unlesbarer Eintrag im Budget-Code: ' + e.slice(0, 30));
        var konto = x[2].trim();
        eintraege.push({ budget: x[1].trim(), konto: konto, betrag: Number(x[3]) / 100 });
        if (cfg.konten.indexOf(konto) === -1) cfg.konten.push(konto);
      });
      cfg.monate[m[1]] = eintraege;
    });
    if (!cfg.konten.length) throw new Error('Der Budget-Code enthält keine Konten mit Budget.');
    return cfg;
  }
  function budgetStand(rows, eintrag) {
    var ausgegeben = rows.reduce(function (s, b) {
      return b.konto === eintrag.konto ? s + Number(b.betrag) : s;
    }, 0);
    ausgegeben = Math.round(ausgegeben * 100) / 100;
    return {
      ausgegeben: ausgegeben,
      uebrig: Math.round((eintrag.betrag - ausgegeben) * 100) / 100,
      anteil: eintrag.betrag > 0 ? ausgegeben / eintrag.betrag : (ausgegeben > 0 ? 1 : 0)
    };
  }
  function utf8NachB64(s) {
    var bytes = new TextEncoder().encode(s), bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }
  function b64NachUtf8(b) {
    var bin = atob(String(b).replace(/\s/g, '')), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  /* PURE-END */

  /* ---------------- Speicher auf dem Handy ---------------- */
  function leer() {
    return {
      einstellungen: null, config: null, configFehler: null, monate: {}, warteschlange: [],
      zaehler: {}, letztesKonto: null, letzteSync: null, fehler: null
    };
  }
  var speicherOk = true;
  function laden() {
    try {
      var x = JSON.parse(localStorage.getItem(STORE));
      if (x && typeof x === 'object') {
        var s = leer();
        Object.keys(x).forEach(function (k) { s[k] = x[k]; });
        return s;
      }
    } catch (e) { speicherOk = false; }
    return leer();
  }
  var S = laden();
  function sichern() {
    try { localStorage.setItem(STORE, JSON.stringify(S)); speicherOk = true; }
    catch (e) { speicherOk = false; }
  }

  /* ---------------- Hilfen ---------------- */
  var eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
  var eurGanz = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  var tagFmt = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
  var monatFmt = new Intl.DateTimeFormat('de-DE', { month: 'long' });
  var zeitFmt = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
  var datumZeitFmt = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  function $(id) { return document.getElementById(id); }
  function el(tag, klasse, text) {
    var e = document.createElement(tag);
    if (klasse) e.className = klasse;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function neueId() {
    try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) { /* weiter */ }
    return 'b-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
  function tagVor(n) { var d = new Date(); d.setDate(d.getDate() - n); return isoDatum(d); }
  function alsDatum(iso) { var t = iso.split('-'); return new Date(+t[0], +t[1] - 1, +t[2]); }
  function aktuellerMonat() { return tagVor(0).slice(0, 7); }
  function monatName(monat) { return monatFmt.format(alsDatum(monat + '-01')); }
  function pfadMonat(monat) { return 'buchungen/' + monat + '.csv'; }
  function warte(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /* ---------------- GitHub ---------------- */
  function kodierePfad(p) { return p.split('/').map(encodeURIComponent).join('/'); }
  function gh(methode, pfad, body, erlaube404, einst) {
    var e = einst || S.einstellungen;
    var kopf = { 'Authorization': 'Bearer ' + e.token, 'Accept': 'application/vnd.github+json' };
    if (body) kopf['Content-Type'] = 'application/json';
    return fetch(API + '/repos/' + encodeURIComponent(e.owner) + '/' + encodeURIComponent(e.repo) + pfad, {
      method: methode,
      cache: 'no-store',
      headers: kopf,
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      if (r.status === 404 && erlaube404) return { status: 404, data: null };
      return r.json().catch(function () { return null; }).then(function (d) {
        if (!r.ok) {
          var err = new Error('GitHub ' + r.status);
          err.status = r.status;
          err.restAnfragen = r.headers.get('x-ratelimit-remaining');
          throw err;
        }
        return { status: r.status, data: d };
      });
    }, function () {
      var err = new Error('offline');
      err.offline = true;
      throw err;
    });
  }
  function dateiLesen(pfad, einst) {
    return gh('GET', '/contents/' + kodierePfad(pfad), null, true, einst).then(function (r) {
      if (r.status === 404 || !r.data) return null;
      if (r.data.type && r.data.type !== 'file') throw new Error(pfad + ' ist keine Datei.');
      return { text: b64NachUtf8(r.data.content || ''), sha: r.data.sha };
    });
  }
  /* Liest die Datei, wendet die Änderung an und schreibt sie zurück. Hat in der Zwischenzeit
     das andere Handy geschrieben, meldet GitHub einen Konflikt: dann von vorn, bis zu fünfmal. */
  function dateiAendern(pfad, aendern, nachricht) {
    var versuch = 0;
    function runde() {
      return dateiLesen(pfad).then(function (alt) {
        var neu = aendern(alt ? alt.text : null);
        if (alt && neu.text === alt.text) return { sha: alt.sha, wert: neu.wert };
        var body = { message: nachricht, content: utf8NachB64(neu.text) };
        if (alt) body.sha = alt.sha;
        return gh('PUT', '/contents/' + kodierePfad(pfad), body).then(function (r) {
          return { sha: r.data && r.data.content ? r.data.content.sha : null, wert: neu.wert };
        });
      }).catch(function (err) {
        if ((err.status === 409 || err.status === 422) && versuch < 4) {
          versuch++;
          return warte(300 * Math.pow(2, versuch)).then(runde);
        }
        throw err;
      });
    }
    return runde();
  }
  function meldung(err) {
    if (err.offline) return 'Keine Verbindung. Neue Buchungen bleiben auf dem Handy und werden später übertragen.';
    if (err.status === 401) return 'Der Zugangsschlüssel ist ungültig oder abgelaufen. Erzeuge einen neuen und trage ihn unter Einstellungen → Angaben ändern ein.';
    if (err.status === 403 && err.restAnfragen === '0') return 'GitHub begrenzt gerade die Anfragen. Bitte in einer Stunde erneut versuchen.';
    if (err.status === 403) return 'Der Schlüssel darf in diesem Datenspeicher nicht schreiben. Beim Schlüssel muss „Contents“ auf „Read and write“ stehen.';
    if (err.status === 404) return 'Datenspeicher nicht gefunden. Prüfe Benutzername und Speichername und ob der Schlüssel Zugriff auf diesen Speicher hat.';
    if (err.status === 409 || err.status === 422) return 'Beide Handys haben gleichzeitig gespeichert. Bitte auf ↻ tippen, die Buchung bleibt erhalten.';
    if (err.status) return 'GitHub meldet einen Fehler (' + err.status + '). Bitte später erneut versuchen.';
    return err.message || 'Unbekannter Fehler.';
  }

  /* ---------------- Abgleich ---------------- */
  var laeuft = null, nochmal = false, inArbeit = {}, status = 'ok';

  function sync() {
    if (!S.einstellungen) return Promise.resolve();
    if (laeuft) { nochmal = true; return laeuft; }
    status = 'laedt';
    zeigeStatus();
    laeuft = schieben().then(holen).then(function () {
      S.letzteSync = new Date().toISOString();
      S.fehler = null;
      status = 'ok';
    }).catch(function (err) {
      S.fehler = meldung(err);
      status = err.offline ? 'offline' : 'fehler';
    }).then(function () {
      sichern();
      laeuft = null;
      inArbeit = {};
      zeichneAlles();
      if (nochmal) { nochmal = false; return sync(); }
    });
    return laeuft;
  }
  function schieben() {
    var q = S.warteschlange.slice();
    if (!q.length) return Promise.resolve();
    var nachMonat = {};
    q.forEach(function (op) {
      inArbeit[op.opId] = true;
      (nachMonat[op.monat] = nachMonat[op.monat] || []).push(op);
    });
    var wer = S.einstellungen.geraet || 'Handy';
    return Object.keys(nachMonat).sort().reduce(function (p, monat) {
      return p.then(function () {
        var ops = nachMonat[monat];
        var neu = ops.filter(function (o) { return o.art === 'neu'; }).length;
        var weg = ops.length - neu;
        var teile = [];
        if (neu) teile.push(neu === 1 ? '1 Buchung' : neu + ' Buchungen');
        if (weg) teile.push(weg === 1 ? '1 Löschung' : weg + ' Löschungen');
        return dateiAendern(pfadMonat(monat), function (alterText) {
          var rows = wendeAn(alterText ? csvLesen(alterText) : [], ops);
          return { text: csvSchreiben(rows), wert: rows };
        }, teile.join(', ') + ' von ' + wer).then(function (erg) {
          var erledigt = {};
          ops.forEach(function (o) { erledigt[o.opId] = true; });
          S.warteschlange = S.warteschlange.filter(function (o) { return !erledigt[o.opId]; });
          S.monate[monat] = { rows: erg.wert, stand: new Date().toISOString() };
          sichern();
        });
      });
    }, Promise.resolve());
  }
  function holen() {
    var monat = aktuellerMonat();
    return Promise.all([dateiLesen('budgets.txt'), dateiLesen(pfadMonat(monat))]).then(function (e) {
      if (e[0]) {
        try { S.config = parseBudgetCode(e[0].text); S.configFehler = null; }
        catch (err) { S.configFehler = err.message; }
      } else {
        S.configFehler = 'Im Datenspeicher fehlt die Datei budgets.txt. Lege sie wie in der Anleitung beschrieben an.';
      }
      S.monate[monat] = { rows: e[1] ? csvLesen(e[1].text) : [], stand: new Date().toISOString() };
      Object.keys(S.monate).sort().slice(0, -3).forEach(function (m) { delete S.monate[m]; });
    });
  }

  /* ---------------- Buchen und Löschen ---------------- */
  function sichtbareBuchungen(monat) {
    var basis = (S.monate[monat] && S.monate[monat].rows) || [];
    var ops = S.warteschlange.filter(function (o) { return o.monat === monat; });
    var offen = {};
    ops.forEach(function (o) { if (o.art === 'neu') offen[o.buchung.id] = true; });
    return wendeAn(basis, ops).map(function (b) {
      var c = {};
      Object.keys(b).forEach(function (k) { c[k] = b[k]; });
      c.offen = !!offen[b.id];
      return c;
    });
  }
  function buchen(b) {
    S.warteschlange.push({ opId: neueId(), art: 'neu', monat: b.datum.slice(0, 7), buchung: b });
    S.zaehler[b.kategorie] = (S.zaehler[b.kategorie] || 0) + 1;
    S.letztesKonto = b.konto;
    sichern();
    zeichneAlles();
    sync();
  }
  function loeschen(id, monat) {
    var idx = -1;
    S.warteschlange.forEach(function (o, i) {
      if (o.art === 'neu' && o.buchung.id === id && !inArbeit[o.opId]) idx = i;
    });
    if (idx !== -1) S.warteschlange.splice(idx, 1);
    else S.warteschlange.push({ opId: neueId(), art: 'weg', monat: monat, id: id });
    sichern();
    zeichneAlles();
    sync();
  }

  /* ---------------- Ansichten ---------------- */
  var ansicht = 'haupt';
  function zeige(name) {
    ansicht = name;
    ['einrichtung', 'haupt', 'einstellungen'].forEach(function (n) { $(n).hidden = n !== name; });
    window.scrollTo(0, 0);
    zeichneAlles();
  }

  var auswahl = { kategorie: null, konto: null, erstattung: false };
  var listeAlle = false;

  function zeichneAlles() {
    if (ansicht === 'haupt') {
      zeigeStatus();
      zeichneBudgets();
      zeichneKonten();
      zeichneKategorien();
      zeichneListe();
    } else if (ansicht === 'einstellungen') {
      zeichneEinstellungen();
    }
  }
  function zeigeStatus() {
    var s = $('status');
    var n = S.warteschlange.length;
    s.className = 'status';
    if (status === 'laedt') s.textContent = 'Wird abgeglichen …';
    else if (status === 'offline') { s.className += ' offline'; s.textContent = n ? 'Offline · ' + n + ' warten' : 'Offline'; }
    else if (status === 'fehler') { s.className += ' fehler'; s.textContent = n ? 'Fehler · ' + n + ' warten' : 'Fehler'; }
    else { s.className += ' ok'; s.textContent = S.letzteSync ? 'Aktuell · ' + zeitFmt.format(new Date(S.letzteSync)) : 'Aktuell'; }
    var h = $('fehlerhinweis');
    var texte = [];
    if (S.fehler && status !== 'laedt') texte.push(S.fehler);
    if (!speicherOk) texte.push('Dieses Handy speichert gerade nichts dauerhaft. Bitte die App über das Symbol auf dem Home-Bildschirm öffnen.');
    h.hidden = !texte.length;
    h.textContent = texte.join(' ');
  }
  function monatsEintraege() {
    if (!S.config) return null;
    return S.config.monate[aktuellerMonat()] || null;
  }
  function zeichneBudgets() {
    var heute = new Date();
    var monat = aktuellerMonat();
    var tage = new Date(heute.getFullYear(), heute.getMonth() + 1, 0).getDate();
    var rest = tage - heute.getDate();
    $('budget-titel').textContent = 'Budgets im ' + monatName(monat);
    $('budget-tage').textContent = rest === 0 ? 'letzter Tag' : rest === 1 ? 'noch 1 Tag' : 'noch ' + rest + ' Tage';
    var liste = $('budgetliste');
    liste.textContent = '';
    var hinweis = $('budget-hinweis');
    var eintraege = monatsEintraege();
    var texte = [];
    if (S.configFehler) texte.push(S.configFehler);
    if (S.config && !eintraege) texte.push('Für ' + monatName(monat) + ' stehen keine Budgets in budgets.txt. Erzeuge den Budget-Code in Excel neu und ersetze den Inhalt von budgets.txt.');
    if (!S.config && !S.configFehler) texte.push('Budgets werden geladen …');
    hinweis.hidden = !texte.length;
    hinweis.textContent = texte.join(' ');
    if (!eintraege) return;
    var rows = sichtbareBuchungen(monat);
    eintraege.forEach(function (eintrag) {
      var st = budgetStand(rows, eintrag);
      var box = el('div', 'budget' + (st.uebrig < 0 ? ' ueber' : st.anteil >= 0.85 ? ' knapp' : ''));
      var kopf = el('div', 'zeile');
      var name = el('span', 'budget-name', eintrag.budget);
      name.appendChild(el('small', '', 'von ' + eurGanz.format(eintrag.betrag)));
      var uebrig = el('span', 'budget-rest', eur.format(Math.abs(st.uebrig)));
      uebrig.appendChild(el('small', '', st.uebrig < 0 ? 'überzogen' : 'übrig'));
      kopf.appendChild(name);
      kopf.appendChild(uebrig);
      var balken = el('div', 'balken');
      balken.setAttribute('role', 'img');
      balken.setAttribute('aria-label', eur.format(st.ausgegeben) + ' von ' + eurGanz.format(eintrag.betrag) + ' ausgegeben');
      var fuellung = el('div', 'fuellung');
      fuellung.style.width = Math.max(0, Math.min(1, st.anteil)) * 100 + '%';
      var strich = el('div', 'heute');
      strich.style.left = (heute.getDate() / tage) * 100 + '%';
      balken.appendChild(fuellung);
      balken.appendChild(strich);
      box.appendChild(kopf);
      box.appendChild(balken);
      liste.appendChild(box);
    });
  }
  function kontenListe() {
    if (!S.config) return [];
    var e = monatsEintraege();
    return e ? e.map(function (x) { return x.konto; }) : S.config.konten.slice();
  }
  function knopf(klasse, text, aktiv) {
    var k = el('button', klasse, text);
    k.type = 'button';
    k.setAttribute('aria-pressed', aktiv ? 'true' : 'false');
    return k;
  }
  function markiere(feld, name) {
    Array.prototype.forEach.call(feld.children, function (k) {
      k.setAttribute('aria-pressed', k.textContent === name ? 'true' : 'false');
    });
  }
  function zeichneKonten() {
    var feld = $('konten');
    var konten = kontenListe();
    if (auswahl.konto === null || konten.indexOf(auswahl.konto) === -1) {
      auswahl.konto = konten.indexOf(S.letztesKonto) !== -1 ? S.letztesKonto : (konten[0] || null);
    }
    feld.textContent = '';
    if (!konten.length) {
      feld.appendChild(el('span', 'klein', 'Konten erscheinen, sobald budgets.txt gelesen wurde.'));
      return;
    }
    konten.forEach(function (name) {
      var k = knopf('chip', name, auswahl.konto === name);
      k.addEventListener('click', function () {
        auswahl.konto = name;
        $('konto-fehler').textContent = '';
        markiere(feld, name);
        listeAlle = false;
        zeichneListe();
      });
      feld.appendChild(k);
    });
  }
  function kategorienListe() {
    var basis = S.config && S.config.kategorien.length ? S.config.kategorien : STANDARD_KATEGORIEN;
    return basis.slice().sort(function (a, b) {
      return (S.zaehler[b] || 0) - (S.zaehler[a] || 0) || basis.indexOf(a) - basis.indexOf(b);
    });
  }
  function zeichneKategorien() {
    var feld = $('kategorien');
    feld.textContent = '';
    kategorienListe().forEach(function (name) {
      var k = knopf('kachel', name, auswahl.kategorie === name);
      k.addEventListener('click', function () {
        auswahl.kategorie = name;
        $('kategorie-fehler').textContent = '';
        markiere(feld, name);
      });
      feld.appendChild(k);
    });
  }
  function zeichneListe() {
    var monat = aktuellerMonat();
    var liste = $('liste');
    liste.textContent = '';
    /* Die Übersicht folgt dem im Formular gewählten Konto. Ohne Konto (budgets.txt fehlt) alle Buchungen. */
    var konto = auswahl.konto;
    var alle = sichtbareBuchungen(monat).filter(function (b) { return !konto || b.konto === konto; }).reverse();
    $('liste-titel').textContent = konto ? 'Buchungen ' + konto : 'Buchungen';
    $('liste-leer').textContent = konto ? 'Noch keine Buchungen auf ' + konto + ' in diesem Monat.' : 'Noch keine Buchungen in diesem Monat.';
    var zeigen = listeAlle ? alle : alle.slice(0, LISTE_ANFANG);
    zeigen.forEach(function (b) {
      var li = el('li');
      li.appendChild(el('span', 'was', b.kategorie));
      li.appendChild(el('span', 'betrag', eur.format(b.betrag)));
      li.appendChild(el('span', 'meta', [tagFmt.format(alsDatum(b.datum)), konto ? '' : b.konto, b.erfasst_von, b.notiz].filter(Boolean).join(' · ')));
      var rechts = el('span', 'rechts');
      if (b.offen) rechts.appendChild(el('span', 'pille', 'wartet'));
      var weg = el('button', 'textknopf gefahr', 'Löschen');
      weg.type = 'button';
      weg.addEventListener('click', function () {
        if (weg.dataset.sicher === '1') { loeschen(b.id, monat); return; }
        weg.dataset.sicher = '1';
        weg.textContent = 'Wirklich löschen?';
        setTimeout(function () { weg.dataset.sicher = ''; weg.textContent = 'Löschen'; }, 4000);
      });
      rechts.appendChild(weg);
      li.appendChild(rechts);
      liste.appendChild(li);
    });
    $('liste-leer').hidden = alle.length > 0;
    var mehr = alle.length - zeigen.length;
    $('liste-mehr').hidden = mehr <= 0;
    $('liste-mehr').textContent = mehr > 0 ? 'Alle anzeigen (' + mehr + ' weitere)' : '';
    var summe = alle.reduce(function (s, b) { return s + Number(b.betrag); }, 0);
    $('monatssumme').textContent = monatName(monat) + ': ' + eur.format(summe);
  }

  /* ---------------- Formular ---------------- */
  function setzeDatum(iso) {
    $('datum').value = iso;
    $('heute').setAttribute('aria-pressed', iso === tagVor(0) ? 'true' : 'false');
    $('gestern').setAttribute('aria-pressed', iso === tagVor(1) ? 'true' : 'false');
  }
  var meldungsUhr = null;
  function melde(text, rueckgaengig) {
    var m = $('meldung');
    m.textContent = '';
    clearTimeout(meldungsUhr);
    if (!text) return;
    m.appendChild(el('span', '', text));
    if (rueckgaengig) {
      var k = el('button', 'textknopf', 'Rückgängig');
      k.type = 'button';
      k.addEventListener('click', function () { rueckgaengig(); melde('Buchung zurückgenommen.'); });
      m.appendChild(k);
    }
    meldungsUhr = setTimeout(function () { m.textContent = ''; }, 8000);
  }
  function formularEinrichten() {
    $('heute').addEventListener('click', function () { setzeDatum(tagVor(0)); });
    $('gestern').addEventListener('click', function () { setzeDatum(tagVor(1)); });
    $('datum').addEventListener('change', function () { setzeDatum($('datum').value || tagVor(0)); });
    $('erstattung').addEventListener('click', function () {
      auswahl.erstattung = !auswahl.erstattung;
      $('erstattung').setAttribute('aria-pressed', auswahl.erstattung ? 'true' : 'false');
    });
    $('betrag').addEventListener('input', function () { $('betrag-fehler').textContent = ''; });
    $('liste-mehr').addEventListener('click', function () { listeAlle = true; zeichneListe(); });
    $('formular').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var betrag = parseBetrag($('betrag').value);
      var ok = true;
      if (betrag === null) { $('betrag-fehler').textContent = 'Bitte einen Betrag größer als 0 eingeben, zum Beispiel 12,90.'; ok = false; }
      if (!auswahl.konto) { $('konto-fehler').textContent = 'Kein Konto verfügbar: budgets.txt fehlt oder ist leer.'; ok = false; }
      if (!auswahl.kategorie) { $('kategorie-fehler').textContent = 'Bitte eine Kategorie antippen.'; ok = false; }
      if (!ok) { if (betrag === null) $('betrag').focus(); return; }
      var b = {
        id: neueId(),
        datum: $('datum').value || tagVor(0),
        betrag: auswahl.erstattung ? -betrag : betrag,
        kategorie: auswahl.kategorie,
        konto: auswahl.konto,
        notiz: $('notiz').value.trim(),
        erfasst_von: S.einstellungen.geraet || '',
        erfasst_am: new Date().toISOString()
      };
      buchen(b);
      $('betrag').value = '';
      $('notiz').value = '';
      auswahl.kategorie = null;
      auswahl.erstattung = false;
      $('erstattung').setAttribute('aria-pressed', 'false');
      markiere($('kategorien'), null);
      var monat = b.datum.slice(0, 7);
      var zusatz = monat !== aktuellerMonat() ? ' (für ' + monatName(monat) + ')' : '';
      melde('Gespeichert: ' + eur.format(b.betrag) + ' · ' + b.kategorie + zusatz, function () { loeschen(b.id, monat); });
    });
  }

  /* ---------------- Einrichtung und Prüfung ---------------- */
  function pruefen(einst, ziel) {
    var liste = $(ziel);
    liste.textContent = '';
    function punkt(klasse, text) { liste.appendChild(el('li', klasse, text)); }
    punkt('', 'Prüfe Verbindung …');
    var ergebnis = { ok: false };
    return gh('GET', '', null, false, einst).then(function (r) {
      liste.textContent = '';
      if (r.data && r.data.private === false) {
        punkt('schlecht', 'Der Datenspeicher ist öffentlich. Stelle ihn auf GitHub unter Settings → Danger Zone auf privat, bevor du weitermachst.');
        return ergebnis;
      }
      punkt('gut', 'Datenspeicher gefunden und privat.');
      return dateiLesen('budgets.txt', einst).then(function (d) {
        if (!d) {
          punkt('warn', 'budgets.txt fehlt noch. Die App funktioniert, zeigt aber erst Budgets und Konten, wenn die Datei angelegt ist.');
        } else {
          try {
            var cfg = parseBudgetCode(d.text);
            punkt('gut', 'budgets.txt gelesen: ' + cfg.konten.length + ' Konten, ' + Object.keys(cfg.monate).length + ' Monate, ' + (cfg.kategorien.length || STANDARD_KATEGORIEN.length) + ' Kategorien.');
          } catch (err) {
            punkt('warn', err.message);
          }
        }
        ergebnis.ok = true;
        return ergebnis;
      });
    }).catch(function (err) {
      liste.textContent = '';
      punkt('schlecht', meldung(err));
      return ergebnis;
    });
  }
  function einrichtungZeigen(abbrechbar) {
    var e = S.einstellungen || {};
    $('e-owner').value = e.owner || '';
    $('e-repo').value = e.repo || 'finanz-daten';
    $('e-token').value = e.token || '';
    $('e-geraet').value = e.geraet || '';
    $('e-pruefung').textContent = '';
    $('e-abbrechen').hidden = !abbrechbar;
    zeige('einrichtung');
  }
  function einrichtungEinrichten() {
    $('e-token-zeigen').addEventListener('click', function () {
      var an = $('e-token').type === 'password';
      $('e-token').type = an ? 'text' : 'password';
      $('e-token-zeigen').textContent = an ? 'Schlüssel verbergen' : 'Schlüssel anzeigen';
      $('e-token-zeigen').setAttribute('aria-pressed', an ? 'true' : 'false');
    });
    $('e-abbrechen').addEventListener('click', function () { zeige('einstellungen'); });
    $('einrichtung-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var einst = {
        owner: $('e-owner').value.trim().replace(/^@/, ''),
        repo: $('e-repo').value.trim(),
        token: $('e-token').value.trim(),
        geraet: $('e-geraet').value.trim()
      };
      var liste = $('e-pruefung');
      liste.textContent = '';
      var fehlt = [];
      if (!einst.owner) fehlt.push('GitHub-Benutzername');
      if (!einst.repo) fehlt.push('Name des Datenspeichers');
      if (!einst.token) fehlt.push('Zugangsschlüssel');
      if (!einst.geraet) fehlt.push('wer dieses Handy nutzt');
      if (fehlt.length) { liste.appendChild(el('li', 'schlecht', 'Bitte ausfüllen: ' + fehlt.join(', ') + '.')); return; }
      if (!/^(github_pat_|ghp_)/.test(einst.token)) {
        liste.appendChild(el('li', 'schlecht', 'Das sieht nicht nach einem GitHub-Schlüssel aus. Er beginnt mit github_pat_.'));
        return;
      }
      $('e-speichern').disabled = true;
      pruefen(einst, 'e-pruefung').then(function (erg) {
        $('e-speichern').disabled = false;
        if (!erg.ok) return;
        var wechsel = !S.einstellungen || S.einstellungen.owner !== einst.owner || S.einstellungen.repo !== einst.repo;
        S.einstellungen = einst;
        if (wechsel) { S.config = null; S.configFehler = null; S.monate = {}; }
        S.fehler = null;
        sichern();
        zeige('haupt');
        sync();
      });
    });
  }

  /* ---------------- Einstellungen ---------------- */
  function zeichneEinstellungen() {
    var e = S.einstellungen || {};
    var dl = $('einst-daten');
    dl.textContent = '';
    var t = e.token || '';
    [
      ['Benutzername', e.owner || '–'],
      ['Datenspeicher', e.repo || '–'],
      ['Dieses Handy', e.geraet || '–'],
      ['Schlüssel', t ? t.slice(0, 15) + ' … ' + t.slice(-4) : '–'],
      ['Letzter Abgleich', S.letzteSync ? datumZeitFmt.format(new Date(S.letzteSync)) : 'noch nie'],
      ['Wartende Änderungen', String(S.warteschlange.length)]
    ].forEach(function (z) { dl.appendChild(el('dt', '', z[0])); dl.appendChild(el('dd', '', z[1])); });
    var w = $('einst-warnung');
    w.hidden = !S.warteschlange.length;
    w.textContent = S.warteschlange.length
      ? 'Achtung: ' + S.warteschlange.length + ' Änderung(en) sind noch nicht übertragen und gingen beim Abmelden verloren.'
      : '';
    $('einst-version').textContent = 'App-Version ' + VERSION;
  }
  function einstellungenEinrichten() {
    $('zu-einstellungen').addEventListener('click', function () { $('einst-pruefung').textContent = ''; zeige('einstellungen'); });
    $('zurueck').addEventListener('click', function () { zeige('haupt'); });
    $('einst-pruefen').addEventListener('click', function () { pruefen(S.einstellungen, 'einst-pruefung'); });
    $('einst-aendern').addEventListener('click', function () { einrichtungZeigen(true); });
    var abmelden = $('einst-abmelden');
    abmelden.addEventListener('click', function () {
      if (abmelden.dataset.sicher !== '1') {
        abmelden.dataset.sicher = '1';
        abmelden.textContent = 'Wirklich abmelden?';
        setTimeout(function () { abmelden.dataset.sicher = ''; abmelden.textContent = 'Abmelden'; }, 5000);
        return;
      }
      S = leer();
      try { localStorage.removeItem(STORE); } catch (e) { /* nichts */ }
      einrichtungZeigen(false);
    });
  }

  /* ---------------- Start ---------------- */
  function start() {
    formularEinrichten();
    einrichtungEinrichten();
    einstellungenEinrichten();
    setzeDatum(tagVor(0));
    $('aktualisieren').addEventListener('click', function () { sync(); });
    window.addEventListener('online', function () { sync(); });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible' || !S.einstellungen) return;
      if ($('heute').getAttribute('aria-pressed') === 'true' || !$('datum').value) setzeDatum(tagVor(0));
      var alt = S.letzteSync ? Date.now() - new Date(S.letzteSync).getTime() : Infinity;
      if (alt > 30000 || S.warteschlange.length) sync();
    });
    if (S.einstellungen) { zeige('haupt'); sync(); }
    else einrichtungZeigen(false);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch(function () { /* App läuft auch ohne */ });
    }
  }
  start();
})();
