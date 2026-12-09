(() => {
  const COLORS = ['c2410c', '0f766e', '7c3aed', 'be185d', '1d4ed8', '4d7c0f', '262626'];
  const EMOJIS = ['☕', '🍕', '🍦', '🥐', '✂️', '🍔', '⭐', '🧁'];
  const TOKEN_KEY = 'fid.token';

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const initials = (n) => n.trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '?';
  const fmt = (t) => new Date(t).toLocaleString('es-PE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  let sessionToken = null;
  try { sessionToken = localStorage.getItem(TOKEN_KEY); } catch {}

  const S = { program: null, customers: [], wallets: {}, tab: 'clientes', query: '', stats: null };

  /* ---------- API ---------- */
  async function api(method, url, body) {
    const res = await fetch('/api' + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && sessionToken) { logout(); throw new Error('Sesión vencida'); }
    if (!res.ok) throw new Error(data.error || 'Algo salió mal');
    return data;
  }

  function setSession(token) {
    sessionToken = token;
    try { token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY); } catch {}
  }
  function logout() { setSession(null); closeSheet(false); show('auth'); }

  function toast(msg) {
    const el = $('#toast'); el.textContent = msg; el.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('show'), 1800);
  }

  /* ---------- Pantallas: login ↔ app ---------- */
  function show(which) {
    $('#auth').hidden = which !== 'auth';
    $('#app').hidden = which !== 'app';
    $('#nav').hidden = which !== 'app';
  }

  let registering = false;
  function setMode(reg) {
    registering = reg;
    $('#nameWrap').hidden = !reg;
    $('#authSub').textContent = reg ? 'Crea la cuenta de tu negocio' : 'Ingresa a tu negocio';
    $('#authBtn').textContent = reg ? 'Crear cuenta' : 'Ingresar';
    $('#switchTxt').textContent = reg ? '¿Ya tienes cuenta?' : '¿Primera vez?';
    $('#switchBtn').textContent = reg ? 'Ingresar' : 'Crear cuenta';
    $('#aPass').autocomplete = reg ? 'new-password' : 'current-password';
    $('#authErr').textContent = '';
  }
  $('#switchBtn').onclick = () => setMode(!registering);
  $('#authForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#authBtn'); btn.disabled = true; $('#authErr').textContent = '';
    try {
      const body = { email: $('#aEmail').value, password: $('#aPass').value };
      if (registering) body.name = $('#aName').value;
      const r = await api('POST', registering ? '/auth/register' : '/auth/login', body);
      setSession(r.token);
      $('#aPass').value = '';
      await boot();
    } catch (err) {
      $('#authErr').textContent = err.message;
    } finally { btn.disabled = false; }
  });

  async function boot() {
    if (!sessionToken) return show('auth');
    try {
      const [me, list] = await Promise.all([api('GET', '/me'), api('GET', '/customers')]);
      S.program = me.program; S.wallets = me.wallets; S.customers = list.customers;
      show('app'); render();
    } catch (e) {
      if (sessionToken) { toast(e.message); }
    }
  }

  /* ---------- Render ---------- */
  const brand = () => '#' + S.program.color;
  function shade(hex, amt) {
    const n = parseInt(hex, 16), f = (v) => Math.max(0, Math.min(255, v + amt));
    return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(f).map((v) => v.toString(16).padStart(2, '0')).join('');
  }

  function applyTheme() {
    document.documentElement.style.setProperty('--brand', brand());
    document.querySelector('meta[name=theme-color]').content = brand();
    $('#logo').textContent = S.program.emoji;
    $('#hTitle').textContent = S.program.name;
    $('#hSub').textContent = `${S.program.goal} sellos = ${S.program.reward}`;
    document.querySelectorAll('nav button').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === S.tab));
  }

  function cardHTML(c, pop) {
    const g = S.program.goal, n = Math.min(c.stamps, g), ready = c.stamps >= g;
    let dots = '';
    for (let i = 0; i < g; i++) dots += `<div class="stamp ${i < n ? 'on' : ''} ${pop === i ? 'pop' : ''}">${i < n ? esc(S.program.emoji) : ''}</div>`;
    return `<div class="card ${ready ? 'ready' : ''}" style="background:linear-gradient(135deg, ${brand()}, ${shade(S.program.color, -28)})">
      <div class="top"><div><div class="biz">${esc(S.program.name)}</div><div class="who">${esc(c.name)}</div></div>
      <div class="count">${n} / ${g}</div></div>
      <div class="stamps">${dots}</div>
      <div class="reward">${ready ? '🎉 ¡Premio listo! ' : '🎁 '}${esc(S.program.reward)}</div></div>`;
  }

  async function render() {
    applyTheme();
    const v = $('#view');
    if (S.tab === 'clientes') v.innerHTML = viewClientes();
    else if (S.tab === 'resumen') { v.innerHTML = '<div class="empty">Cargando…</div>'; try { S.stats = await api('GET', '/stats'); } catch {} if (S.tab === 'resumen') v.innerHTML = viewResumen(); }
    else v.innerHTML = viewPrograma();
    bind();
  }

  function viewClientes() {
    const q = S.query.trim().toLowerCase(), g = S.program.goal;
    const list = S.customers
      .filter((c) => !q || c.name.toLowerCase().includes(q) || c.phone.replace(/\s/g, '').includes(q.replace(/\s/g, '')))
      .sort((a, b) => (b.stamps >= g) - (a.stamps >= g) || a.name.localeCompare(b.name));
    const items = list.map((c) => {
      const ready = c.stamps >= g, pct = Math.min(100, (c.stamps / g) * 100);
      return `<button class="item" data-open="${c.id}">
        <div class="avatar">${esc(initials(c.name))}</div>
        <div style="flex:1;min-width:0"><div class="name">${esc(c.name)}</div>
          <div class="sub">${esc(c.phone || 'Sin teléfono')} · ${Math.min(c.stamps, g)}/${g} sellos</div>
          <div class="bar"><i style="width:${pct}%"></i></div></div>
        ${ready ? '<span class="badge">Premio 🎁</span>' : ''}</button>`;
    }).join('');
    return `<div class="row">
        <div class="grow"><input type="search" id="q" placeholder="Buscar por nombre o teléfono" value="${esc(S.query)}"></div>
        <button class="btn ghost" id="scan" aria-label="Escanear QR">📷</button>
        <button class="btn" id="addC">+ Cliente</button></div>
      <div class="list">${items || `<div class="empty"><div class="big">🪪</div><p>${S.customers.length ? 'No hay resultados.' : 'Todavía no hay clientes.<br>Agrega el primero para darle su tarjeta.'}</p></div>`}</div>`;
  }

  function viewResumen() {
    const s = S.stats; if (!s) return '<div class="empty">No se pudo cargar el resumen.</div>';
    const g = S.program.goal;
    const lbl = { stamp: 'Sello sumado', redeem: 'Premio canjeado', undo: 'Sello quitado' };
    return `<div class="stats">
        <div class="stat"><b>${s.customers}</b><span>Clientes</span></div>
        <div class="stat"><b>${s.stamps}</b><span>Sellos entregados</span></div>
        <div class="stat"><b>${s.redeemed}</b><span>Premios canjeados</span></div>
        <div class="stat"><b>${s.pending}</b><span>Premios por canjear</span></div></div>
      <h2>Mejores clientes</h2>
      <div class="panel">${s.top.length ? s.top.map((c) => `<div class="row" style="padding:6px 0"><div class="avatar" style="width:34px;height:34px;font-size:13px">${esc(initials(c.name))}</div><div class="grow"><b>${esc(c.name)}</b></div><span>${Math.min(c.stamps, g)}/${g}</span></div>`).join('') : '<span style="color:var(--muted)">Sin datos aún.</span>'}</div>
      <h2>Actividad reciente</h2>
      <div class="panel"><ul class="hist" style="max-height:none">${s.recent.length ? s.recent.map((h) => `<li><span><b>${esc(h.name)}</b> · ${lbl[h.type] || ''}</span><span>${fmt(h.at)}</span></li>`).join('') : '<li>Sin actividad.</li>'}</ul></div>`;
  }

  function viewPrograma() {
    const p = S.program;
    const w = S.wallets;
    const wl = (on, name) => `<li>${on ? '✅' : '⚪️'} ${name}: ${on ? 'activo' : 'sin configurar en el servidor'}</li>`;
    return `<div class="panel">
        <label style="margin-top:0">Nombre del negocio</label>
        <input type="text" id="pName" value="${esc(p.name)}" maxlength="40">
        <label>Premio</label>
        <input type="text" id="pReward" value="${esc(p.reward)}" maxlength="60">
        <label>Sellos para ganar el premio</label>
        <input type="number" id="pGoal" min="3" max="20" value="${p.goal}">
        <label>Ícono del sello (en esta app)</label>
        <div class="emojis">${EMOJIS.map((e) => `<button class="em" data-emoji="${e}" aria-pressed="${p.emoji === e}">${e}</button>`).join('')}</div>
        <label>Color</label>
        <div class="swatches">${COLORS.map((c) => `<button class="sw" data-color="${c}" style="background:#${c}" aria-pressed="${p.color === c}" aria-label="Color #${c}"></button>`).join('')}</div></div>
      <h2>Vista previa</h2>
      <div id="preview">${cardHTML({ name: 'Nombre del cliente', stamps: Math.ceil(p.goal / 2) })}</div>
      <h2>Wallets</h2>
      <div class="panel"><ul style="margin:0;padding-left:18px;line-height:1.8;font-size:14px">${wl(w.apple, 'Apple Wallet')}${wl(w.google, 'Google Wallet')}</ul></div>
      <h2>Cuenta</h2>
      <div class="panel">
        <button class="btn ghost block" id="logout">Cerrar sesión</button>
        <button class="btn danger block" id="wipe" style="margin-top:10px">Borrar todos los clientes</button></div>`;
  }

  /* ---------- Eventos ---------- */
  const saveProgram = debounce(async (patch) => {
    try { S.program = (await api('PUT', '/program', patch)).program; applyTheme(); refreshPreview(); } catch (e) { toast(e.message); }
  }, 500);
  function refreshPreview() { const p = $('#preview'); if (p) p.innerHTML = cardHTML({ name: 'Nombre del cliente', stamps: Math.ceil(S.program.goal / 2) }); }

  function bind() {
    const q = $('#q');
    if (q) q.addEventListener('input', (e) => {
      S.query = e.target.value; const pos = e.target.selectionStart; render();
      const n = $('#q'); n.focus(); n.setSelectionRange(pos, pos);
    });
    if ($('#addC')) $('#addC').onclick = openNew;
    if ($('#scan')) $('#scan').onclick = openScanner;
    document.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => openCustomer(Number(b.dataset.open))));

    const live = (id, key, after) => { const el = $(id); if (el) el.addEventListener('input', (e) => { S.program[key] = e.target.value; after?.(); saveProgram({ [key]: e.target.value }); }); };
    live('#pName', 'name', () => { $('#hTitle').textContent = S.program.name; refreshPreview(); });
    live('#pReward', 'reward', () => { $('#hSub').textContent = `${S.program.goal} sellos = ${S.program.reward}`; refreshPreview(); });
    const pg = $('#pGoal');
    if (pg) pg.addEventListener('change', async (e) => {
      const n = Math.max(3, Math.min(20, parseInt(e.target.value, 10) || 10)); e.target.value = n;
      try { S.program = (await api('PUT', '/program', { goal: n })).program; render(); } catch (err) { toast(err.message); }
    });
    document.querySelectorAll('[data-emoji]').forEach((b) => (b.onclick = async () => { try { S.program = (await api('PUT', '/program', { emoji: b.dataset.emoji })).program; render(); } catch (e) { toast(e.message); } }));
    document.querySelectorAll('[data-color]').forEach((b) => (b.onclick = async () => { try { S.program = (await api('PUT', '/program', { color: b.dataset.color })).program; render(); } catch (e) { toast(e.message); } }));
    if ($('#logout')) $('#logout').onclick = logout;
    if ($('#wipe')) $('#wipe').onclick = openWipe;
  }

  document.querySelectorAll('nav button').forEach((b) => (b.onclick = () => { S.tab = b.dataset.tab; render(); window.scrollTo(0, 0); }));

  /* ---------- Hoja modal ---------- */
  const overlay = $('#overlay'), sheet = $('#sheet');
  let onClose = null;
  function openSheet(html) { sheet.innerHTML = html; overlay.classList.add('open'); }
  function closeSheet(rerender = true) {
    stopScanner();
    overlay.classList.remove('open'); sheet.innerHTML = '';
    if (rerender && S.program) render();
  }
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeSheet(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && overlay.classList.contains('open')) closeSheet(); });

  function upsert(c) {
    const i = S.customers.findIndex((x) => x.id === c.id);
    if (i >= 0) S.customers[i] = c; else S.customers.push(c);
  }

  function openNew() {
    openSheet(`<div class="handle"></div><h2 style="margin-top:0">Nuevo cliente</h2>
      <label>Nombre</label><input type="text" id="nName" placeholder="Ej: Ana García" maxlength="60" autocomplete="off">
      <label>Teléfono (opcional)</label><input type="tel" id="nPhone" placeholder="Ej: 999 123 456" maxlength="25">
      <p class="err" id="nErr"></p>
      <div class="actions"><button class="btn ghost" id="cancel">Cancelar</button><button class="btn" id="save">Crear tarjeta</button></div>`);
    $('#cancel').onclick = () => closeSheet();
    const go = async () => {
      const name = $('#nName').value.trim();
      if (!name) { $('#nErr').textContent = 'Pon el nombre del cliente'; $('#nName').focus(); return; }
      try {
        const r = await api('POST', '/customers', { name, phone: $('#nPhone').value });
        upsert(r.customer); toast('Tarjeta creada'); openCustomer(r.customer.id, undefined, r.history);
      } catch (e) { $('#nErr').textContent = e.message; }
    };
    $('#save').onclick = go;
    ['nName', 'nPhone'].forEach((id) => $('#' + id).addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }));
    setTimeout(() => $('#nName').focus(), 50);
  }

  async function openCustomer(id, pop, history) {
    let c = S.customers.find((x) => x.id === id);
    if (!c) return closeSheet();
    if (!history) { try { const r = await api('GET', `/customers/${id}`); c = r.customer; history = r.history; upsert(c); } catch (e) { toast(e.message); return; } }
    const g = S.program.goal, ready = c.stamps >= g;
    const lbl = { stamp: '+1 sello', redeem: 'Premio canjeado', undo: '−1 sello' };
    const wa = `https://wa.me/?text=${encodeURIComponent(`Hola ${c.name}! Esta es tu tarjeta de fidelidad de ${S.program.name}: ${c.link}`)}`;
    openSheet(`<div class="handle"></div>${cardHTML(c, pop)}
      <div class="actions">
        <button class="btn wide" id="stamp" ${ready ? 'disabled' : ''}>＋ Sumar sello ${esc(S.program.emoji)}</button>
        ${ready ? `<button class="btn ok wide" id="redeem">🎁 Canjear: ${esc(S.program.reward)}</button>` : ''}
        <button class="btn ghost" id="undo" ${c.stamps <= 0 ? 'disabled' : ''}>− Quitar sello</button>
        <button class="btn ghost" id="close">Cerrar</button></div>
      <div class="panel digital" style="margin-top:16px">
        <img src="/api/cards/${c.token}/qr.svg" alt="Código QR de la tarjeta">
        <div class="txt"><b>Tarjeta digital</b><br>El cliente la guarda en Apple Wallet o Google Wallet desde este link.
          <div class="btns"><button class="btn ghost" id="copy">Copiar link</button><a class="btn ghost" href="${wa}" target="_blank" rel="noopener">WhatsApp</a></div></div></div>
      <p style="font-size:13px;color:var(--muted);margin:14px 2px 0">${esc(c.phone || 'Sin teléfono')} · Premios canjeados: <b>${c.redeemed}</b></p>
      <ul class="hist">${history.length ? history.map((h) => `<li><span>${lbl[h.type]}</span><span>${fmt(h.at)}</span></li>`).join('') : '<li>Sin movimientos.</li>'}</ul>
      <div id="delBox" style="margin-top:14px"><button class="btn danger block" id="del">Eliminar cliente</button></div>`);

    const act = (path, okMsg, popIdx) => async () => {
      try {
        const r = await api('POST', `/customers/${id}/${path}`);
        upsert(r.customer); const msg = okMsg(r.customer); if (msg) toast(msg);
        openCustomer(id, popIdx?.(r.customer), r.history);
      } catch (e) { toast(e.message); }
    };
    $('#close').onclick = () => closeSheet();
    $('#stamp').onclick = act('stamp', (x) => (x.stamps >= g ? '🎉 ¡Completó la tarjeta!' : 'Sello sumado'), (x) => x.stamps - 1);
    $('#undo').onclick = act('undo', () => '');
    if ($('#redeem')) $('#redeem').onclick = act('redeem', () => 'Premio canjeado 🎁');
    $('#copy').onclick = async () => { try { await navigator.clipboard.writeText(c.link); toast('Link copiado'); } catch { toast(c.link); } };
    $('#del').onclick = () => {
      $('#delBox').innerHTML = `<p style="margin:0 0 10px;font-size:14px">¿Eliminar a <b>${esc(c.name)}</b>? Su tarjeta digital dejará de funcionar. No se puede deshacer.</p>
        <div class="actions" style="margin-top:0"><button class="btn ghost" id="no">Cancelar</button><button class="btn" id="yes" style="background:var(--danger)">Sí, eliminar</button></div>`;
      $('#no').onclick = () => openCustomer(id, undefined, history);
      $('#yes').onclick = async () => {
        try { await api('DELETE', `/customers/${id}`); S.customers = S.customers.filter((x) => x.id !== id); toast('Cliente eliminado'); closeSheet(); } catch (e) { toast(e.message); }
      };
    };
  }

  function openWipe() {
    openSheet(`<div class="handle"></div><h2 style="margin-top:0">¿Borrar todos los clientes?</h2>
      <p style="color:var(--muted)">Se eliminarán ${S.customers.length} tarjetas y su historial. Las tarjetas ya guardadas en las wallets dejarán de actualizarse. No se puede deshacer.</p>
      <div class="actions"><button class="btn ghost" id="no">Cancelar</button><button class="btn" id="yes" style="background:var(--danger)">Borrar todo</button></div>`);
    $('#no').onclick = () => closeSheet();
    $('#yes').onclick = async () => { try { await api('DELETE', '/customers'); S.customers = []; toast('Datos borrados'); closeSheet(); } catch (e) { toast(e.message); } };
  }

  /* ---------- Escáner de QR ---------- */
  let stream = null, scanning = false;
  function stopScanner() {
    scanning = false;
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
  }

  async function handleCode(code) {
    try {
      const r = await api('GET', `/customers/lookup?code=${encodeURIComponent(code)}`);
      upsert(r.customer); stopScanner(); openCustomer(r.customer.id, undefined, r.history);
      return true;
    } catch (e) { toast(e.message); return false; }
  }

  async function openScanner() {
    openSheet(`<div class="handle"></div><h2 style="margin-top:0">Escanear tarjeta</h2>
      <div class="scan" id="scanBox"><video id="vid" playsinline muted></video><div class="frame"></div></div>
      <p id="scanMsg" style="font-size:13px;color:var(--muted);margin:10px 2px">Apunta la cámara al QR de la tarjeta del cliente.</p>
      <label>O pega el código / link</label>
      <div class="row"><div class="grow"><input type="text" id="manual" placeholder="https://…/c/…"></div><button class="btn" id="go">Buscar</button></div>
      <div class="actions"><button class="btn ghost wide" id="cancel">Cerrar</button></div>`);
    $('#cancel').onclick = () => closeSheet();
    $('#go').onclick = () => { const v = $('#manual').value.trim(); if (v) handleCode(v); };

    if (!navigator.mediaDevices?.getUserMedia) {
      $('#scanBox').hidden = true;
      $('#scanMsg').textContent = 'La cámara solo funciona con HTTPS. Pega el código a mano.';
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    } catch {
      $('#scanBox').hidden = true;
      $('#scanMsg').textContent = 'No pude usar la cámara (permiso denegado). Pega el código a mano.';
      return;
    }
    const vid = $('#vid'); vid.srcObject = stream; await vid.play().catch(() => {});
    scanning = true;
    const detector = 'BarcodeDetector' in window ? new BarcodeDetector({ formats: ['qr_code'] }) : null;
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
    let busy = false;
    const tick = async () => {
      if (!scanning) return;
      if (!busy && vid.readyState >= 2 && vid.videoWidth) {
        busy = true;
        let code = null;
        try {
          if (detector) { const r = await detector.detect(vid); code = r[0]?.rawValue || null; }
          else {
            const w = 480, h = Math.round((vid.videoHeight / vid.videoWidth) * w);
            canvas.width = w; canvas.height = h; ctx.drawImage(vid, 0, 0, w, h);
            code = window.jsQR?.(ctx.getImageData(0, 0, w, h).data, w, h)?.data || null;
          }
        } catch {}
        if (code && !(await handleCode(code))) await new Promise((r) => setTimeout(r, 1500)); // evita reintentar el mismo código sin parar
        busy = false;
      }
      if (scanning) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  boot();
})();
