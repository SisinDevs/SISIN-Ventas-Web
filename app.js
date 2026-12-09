'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => (n == null || n === '' ? '—' : '$ ' + Number(n).toLocaleString('es-AR', { maximumFractionDigits: 0 }));
const today = () => new Date().toLocaleDateString('sv');

const STAGES = { nuevo: 'Nuevo', contactado: 'Contactado', relevamiento: 'Relevamiento', presupuesto: 'Presupuesto', ganado: 'Ganado', perdido: 'Perdido' };
const SERVICE_TYPES = ['Alarma monitoreada', 'Alarma autónoma', 'CCTV', 'VMS', 'Control de acceso', 'Rastreo GPS', 'Mantenimiento', 'Otro'];
const SOURCES = ['Referido', 'Web', 'Llamado entrante', 'Visita', 'Redes', 'Otro'];
const ACTIVITY_TYPES = ['llamada', 'visita', 'mail', 'tarea', 'nota'];

const state = { user: null, role: null, names: {}, sellers: [], view: 'dashboard', companies: [] };
// soporte (personal de sistemas) puede todo lo del admin
const ROLE_LABELS = { admin: 'Administrador', vendedor: 'Vendedor', soporte: 'Soporte' };
// nombre para mostrar (viene de RRHH/Keycloak); el DNI queda solo como identificador
const who = (u) => (u && state.names[u]) || u || '';
async function loadNames() {
    state.sellers = await api('GET', '/api/sellers');
    state.names = Object.fromEntries(state.sellers.filter((s) => s.name).map((s) => [s.username, s.name]));
    return state.sellers;
}
const emptyState = (title, text) => `<div class="empty-state"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 11l2 2 4-4"/><rect x="3" y="3" width="18" height="18" rx="3"/></svg><b>${esc(title)}</b><p>${esc(text)}</p></div>`;
const isAdmin = () => ['admin', 'soporte'].includes(state.role);


// ---------- red ----------
async function api(method, url, body) {
    const res = await fetch(url, {
        method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined
    });
    if (res.status === 401 && url !== '/api/login') { showLogin(); throw new Error('Sesión vencida'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
    return data;
}
function toast(msg, bad) {
    const t = $('#toast');
    t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.className = ''; }, 3200);
}
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };

// ---------- diálogos ----------
function confirmBox(text) {
    return new Promise((resolve) => {
        const d = $('#confirm-dialog');
        $('#confirm-text').textContent = text;
        d.addEventListener('close', () => resolve(d.returnValue === 'yes'), { once: true });
        d.returnValue = 'no'; d.showModal();
    });
}

// fields: [{ name, label, type: text|textarea|select|number|date|email|password, options: [[value,label]], required, full }]
function formBox(title, fields, values = {}) {
    return new Promise((resolve) => {
        const d = $('#form-dialog');
        const input = (f) => {
            const v = values[f.name] ?? '';
            const req = f.required ? 'required' : '';
            if (f.type === 'select') return `<select name="${f.name}" ${req}>${f.options.map(([val, lab]) => `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(lab)}</option>`).join('')}</select>`;
            if (f.type === 'textarea') return `<textarea name="${f.name}" ${req}>${esc(v)}</textarea>`;
            if (f.type === 'checkbox') return `<input name="${f.name}" type="checkbox" value="1" ${v ? 'checked' : ''}>`;
            const extra = f.type === 'number' ? `step="any" min="${f.min ?? 0}"` : '';
            const list = f.list ? `list="dl-${f.name}"` : '';
            const dl = f.list ? `<datalist id="dl-${f.name}">${f.list.map((o) => `<option value="${esc(o)}">`).join('')}</datalist>` : '';
            return `<input name="${f.name}" type="${f.type || 'text'}" value="${esc(v)}" ${req} ${extra} ${list} autocomplete="off">${dl}`;
        };
        d.innerHTML = `<form method="dialog"><h3>${esc(title)}</h3>
            <div class="grid2">${fields.map((f) => `<label class="${f.type === 'checkbox' ? 'check' : ''}" style="${f.full || f.type === 'textarea' ? 'grid-column:1/-1' : ''}">${esc(f.label)}${f.required ? ' *' : ''}${input(f)}</label>`).join('')}</div>
            <div class="row-end"><button type="button" class="btn" data-cancel>Cancelar</button><button class="btn primary" value="ok">Guardar</button></div></form>`;
        const form = $('form', d);
        $('[data-cancel]', d).onclick = () => d.close('cancel');
        d.addEventListener('close', () => {
            if (d.returnValue !== 'ok') return resolve(null);
            const out = {};
            for (const f of fields) out[f.name] = new FormData(form).get(f.name);
            resolve(out);
        }, { once: true });
        d.returnValue = 'cancel'; d.showModal();
    });
}

// ---------- sesión ----------
function showLogin() {
    state.user = null;
    $('#app').hidden = true; $('#login-view').hidden = false;
    $('#detail-dialog').open && $('#detail-dialog').close();
}
async function enterApp(user, role, name, cotizador) {
    state.user = user; state.role = role; state.cotizador = !!cotizador;
    if (name) state.names[user] = name;
    $('#login-view').hidden = true; $('#app').hidden = false;
    await loadNames().catch(() => {});
    const display = who(user);
    $('#whoami').innerHTML = `<span class="avatar" aria-hidden="true">${esc(initials(display))}</span><span class="who"><b>${esc(display)}</b><small>${esc(ROLE_LABELS[role] || role)}</small></span>`;
    $('#nav-users').hidden = !isAdmin();
    go(state.view);
}

$('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
        const r = await api('POST', '/api/login', { username: fd.get('username'), password: fd.get('password') });
        $('#login-error').textContent = ''; e.target.reset();
        enterApp(r.user, r.role, r.name, r.cotizador);
    } catch (err) { $('#login-error').textContent = err.message; }
});
$('#btn-logout').onclick = async () => { await api('POST', '/api/logout').catch(() => {}); showLogin(); };
// ---------- navegación ----------
const loaders = { dashboard: loadDashboard, pipeline: loadPipeline, quotes: loadQuotes, companies: loadCompanies, tasks: loadTasks, users: loadUsers };
function go(view) {
    state.view = view;
    document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    document.querySelectorAll('.view').forEach((v) => { v.hidden = v.id !== `view-${view}`; });
    guard(loaders[view])();
    guard(refreshBadge)();
}
$('#nav').addEventListener('click', (e) => { const b = e.target.closest('button[data-view]'); if (b) go(b.dataset.view); });
const refresh = () => go(state.view);

async function refreshBadge() {
    const s = await api('GET', '/api/summary');
    const b = $('#tasks-badge');
    b.hidden = !s.tareasVencidas; b.textContent = s.tareasVencidas;
}

// usuarios que pueden figurar como vendedor de un negocio
async function sellerOptions() {
    await loadNames();
    return [['', 'Sin asignar'], ...state.sellers.map((s) => [s.username, s.name || s.username])];
}

async function companyOptions() {
    state.companies = await api('GET', '/api/companies');
    return state.companies.map((c) => [c.id, c.name]);
}

// ---------- pipeline ----------
const initials = (name) => String(name || '?').split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || String(name).slice(0, 2);
const shortDate = (iso) => { if (!iso) return ''; const d = new Date(iso + 'T12:00:00'); return `${d.getDate()} ${d.toLocaleDateString('es-AR', { month: 'short' }).replace('.', '')} ${String(d.getFullYear()).slice(2)}`; };

function dealCard(d, quote) {
    const seller = who(d.seller);
    const late = d.expected_close && d.expected_close < today() && !['ganado', 'perdido'].includes(d.stage);
    const moves = Object.entries(STAGES).filter(([k]) => k !== d.stage).map(([k, l]) => `<option value="${k}">${l}</option>`).join('');
    const quoteBtn = quote ? `<button class="chip-btn" data-quote="${esc(quote.id)}" title="Abrir cotización">${isRrhhQuote(quote.id) ? 'RRHH' : 'Cot.'} ${quoteNo(quote.numero)}</button>`
            : ['ganado', 'perdido'].includes(d.stage) ? '' : `<button class="chip-btn ghost" data-quote-deal="${d.id}">+ Cotizar</button>`;
    return `<article class="deal" draggable="true" data-id="${d.id}">
        <div class="deal-top">
            <button class="co" data-company="${d.company_id}">${esc(d.companyName)}</button>
            <span class="avatar xs" title="${esc(seller ? 'Vendedor: ' + seller : 'Sin vendedor')}" aria-label="${esc(seller ? 'Vendedor: ' + seller : 'Sin vendedor')}">${seller ? esc(initials(seller)) : '—'}</span>
        </div>
        <p class="deal-title">${esc(d.title)}</p>
        <div class="deal-meta">
            <b class="amount">${d.amount != null ? money(d.amount) : '<span class="muted">Sin monto</span>'}</b>
            ${d.service_type ? `<span class="chip">${esc(d.service_type)}</span>` : ''}
        </div>
        <div class="deal-foot">
            ${d.expected_close ? `<span class="${late ? 'late' : ''}" title="Cierre estimado">${late ? 'Vencido · ' : ''}${esc(shortDate(d.expected_close))}</span>` : '<span></span>'}
            <span class="deal-actions">${quoteBtn}<select class="move" data-deal="${d.id}" aria-label="Mover ${esc(d.title)} a otra etapa"><option value="" selected disabled>Mover</option>${moves}</select></span>
        </div>
    </article>`;
}

async function loadPipeline() {
    const [s, allDeals, sellers, quotes] = await Promise.all([api('GET', '/api/summary'), api('GET', '/api/deals'), loadNames(),
        api('GET', '/api/cotizador/cotizaciones').catch(() => [])]);
    const quoteById = new Map(quotes.map((q) => [q.id, q]));
    const filter = $('#deal-seller-filter');
    const wanted = filter.value;
    filter.innerHTML = '<option value="">Todos</option><option value="__none">Sin asignar</option>'
        + sellers.map((u) => `<option value="${esc(u.username)}">${esc(u.name || u.username)}</option>`).join('');
    filter.value = [...filter.options].some((o) => o.value === wanted) ? wanted : '';
    const deals = allDeals.filter((d) => !filter.value || (filter.value === '__none' ? !d.seller : d.seller === filter.value));
    state.deals = deals;
    $('#summary').innerHTML = [
        ['Negocios abiertos', num(s.negociosAbiertos)], ['Monto en juego', money(s.montoAbierto)],
        ['Abono mensual activo', money(s.abonoMensual)], ['Tareas vencidas', num(s.tareasVencidas), s.tareasVencidas > 0]
    ].map(([k, v, alert]) => `<div class="stat ${alert ? 'alert' : ''}"><span>${k}</span><b>${esc(v)}</b></div>`).join('');

    $('#board').innerHTML = Object.entries(STAGES).map(([key, label]) => {
        const col = deals.filter((d) => d.stage === key);
        const total = col.reduce((a, d) => a + Number(d.amount || 0), 0);
        return `<section class="column col-${key}" data-stage="${key}" aria-label="${label}">
            <header class="col-head"><i class="dot" aria-hidden="true"></i><h3>${label}</h3><span class="count">${col.length}</span>
                <span class="sum">${total ? money(total) : ''}</span></header>
            <div class="col-body">${col.map((d) => dealCard(d, quoteById.get(d.quote_id))).join('') || '<p class="col-empty">Sin negocios</p>'}</div>
        </section>`;
    }).join('');
}

async function moveDeal(id, stage) {
    await api('PUT', `/api/deals/${id}`, { stage });
    if (stage === 'ganado' && await confirmBox('Negocio ganado: ¿marcar la empresa como cliente?')) {
        const deal = state.deals.find((d) => String(d.id) === String(id));
        if (deal) await api('PUT', `/api/companies/${deal.company_id}`, { type: 'cliente' });
    }
    refresh();
}
$('#deal-seller-filter').addEventListener('change', guard(loadPipeline));
$('#board').addEventListener('change', guard(async (e) => {
    const sel = e.target.closest('select[data-deal]');
    if (sel) await moveDeal(sel.dataset.deal, sel.value);
}));
$('#board').addEventListener('click', (e) => {
    const c = e.target.closest('[data-company]');
    if (c) return guard(openCompany)(c.dataset.company);
    const q = e.target.closest('[data-quote]');
    if (q) return guard(openQuote)(q.dataset.quote);
    const nq = e.target.closest('[data-quote-deal]');
    if (nq) {
        const d = state.deals.find((x) => String(x.id) === nq.dataset.quoteDeal);
        guard(openQuote)(null, { clienteNombre: d.companyName, nombreOpcion: d.title }, d.id);
    }
});
// arrastrar tarjetas entre columnas (con el teclado, el selector "Mover" hace lo mismo)
const board = $('#board');
board.addEventListener('dragstart', (e) => {
    const card = e.target.closest('.deal');
    if (!card) return;
    e.dataTransfer.setData('text/plain', card.dataset.id);
    e.dataTransfer.effectAllowed = 'move';
    card.classList.add('dragging');
});
board.addEventListener('dragend', (e) => { e.target.closest('.deal')?.classList.remove('dragging'); board.querySelectorAll('.drop').forEach((c) => c.classList.remove('drop')); });
board.addEventListener('dragover', (e) => {
    const col = e.target.closest('.column');
    if (!col) return;
    e.preventDefault();
    board.querySelectorAll('.drop').forEach((c) => c !== col && c.classList.remove('drop'));
    col.classList.add('drop');
});
board.addEventListener('drop', guard(async (e) => {
    const col = e.target.closest('.column');
    const id = e.dataTransfer.getData('text/plain');
    if (!col || !id) return;
    e.preventDefault();
    const deal = state.deals.find((d) => String(d.id) === id);
    if (deal && deal.stage !== col.dataset.stage) await moveDeal(id, col.dataset.stage);
}));

const dealFields = (companies, sellers) => [
    ...(companies ? [{ name: 'company_id', label: 'Empresa', type: 'select', options: companies, required: true, full: true }] : []),
    { name: 'title', label: 'Título', required: true, full: true },
    { name: 'stage', label: 'Etapa', type: 'select', options: Object.entries(STAGES) },
    { name: 'seller', label: 'Vendedor', type: 'select', options: sellers },
    { name: 'service_type', label: 'Servicio', list: SERVICE_TYPES },
    { name: 'amount', label: 'Monto estimado', type: 'number' },
    { name: 'expected_close', label: 'Cierre estimado', type: 'date' },
    { name: 'notes', label: 'Notas', type: 'textarea' }
];
$('#btn-new-deal').onclick = guard(async () => {
    const companies = await companyOptions();
    if (!companies.length) return toast('Primero cargá una empresa', true);
    const v = await formBox('Nuevo negocio', dealFields(companies, await sellerOptions()), { stage: 'nuevo', seller: state.user });
    if (!v) return;
    await api('POST', '/api/deals', v); toast('Negocio creado'); refresh();
});

// ---------- empresas ----------
const companyFields = [
    { name: 'name', label: 'Razón social / nombre', required: true, full: true },
    { name: 'type', label: 'Tipo', type: 'select', options: [['prospecto', 'Prospecto'], ['cliente', 'Cliente'], ['inactivo', 'Inactivo']] },
    { name: 'cuit', label: 'CUIT' },
    { name: 'phone', label: 'Teléfono' },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'address', label: 'Domicilio' },
    { name: 'city', label: 'Localidad' },
    { name: 'source', label: 'Origen', list: SOURCES },
    { name: 'notes', label: 'Notas', type: 'textarea' }
];

async function loadCompanies() {
    const q = $('#company-search').value.trim();
    const type = $('#company-type').value;
    const rows = await api('GET', `/api/companies?q=${encodeURIComponent(q)}&type=${type}`);
    $('#company-table').innerHTML = `<thead><tr><th>Nombre</th><th>Tipo</th><th>Localidad</th><th>Teléfono</th><th>Negocios abiertos</th><th>Abono mensual</th></tr></thead><tbody>${
        rows.map((c) => `<tr class="click" data-company="${c.id}"><td>${esc(c.name)}<small class="muted" style="display:block">${esc(c.cuit || '')}</small></td><td><span class="tag ${c.type}">${c.type}</span></td><td>${esc(c.city || '')}</td><td>${esc(c.phone || '')}</td><td>${c.openDeals || ''}</td><td>${Number(c.monthlyFee) ? money(c.monthlyFee) : ''}</td></tr>`).join('')
        || '<tr><td colspan="6" class="empty">Sin resultados</td></tr>'}</tbody>`;
}
let searchTimer;
$('#company-search').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(guard(loadCompanies), 250); });
$('#company-type').addEventListener('change', guard(loadCompanies));
$('#company-table').addEventListener('click', (e) => { const r = e.target.closest('tr[data-company]'); if (r) guard(openCompany)(r.dataset.company); });
$('#btn-new-company').onclick = guard(async () => {
    const v = await formBox('Nueva empresa', companyFields, { type: 'prospecto' });
    if (!v) return;
    const c = await api('POST', '/api/companies', v);
    toast('Empresa creada'); refresh(); openCompany(c.id);
});

// ---------- ficha de empresa ----------
async function openCompany(id) {
    const c = await api('GET', `/api/companies/${id}`);
    const d = $('#detail-dialog');
    const kv = (k, v) => `<div><small>${k}</small>${esc(v || '—')}</div>`;
    const empty = (arr) => (arr.length ? '' : '<div class="empty">Sin registros</div>');
    d.innerHTML = `
        <div class="detail-head">
            <div><h2>${esc(c.name)} <span class="tag ${c.type}">${c.type}</span></h2><span class="muted">Cargado por ${esc(who(c.owner) || '—')}</span></div>
            <div><button class="btn small" data-act="edit-company">Editar</button>
                ${isAdmin() ? '<button class="btn small danger" data-act="del-company">Borrar</button>' : ''}
                <button class="btn small" data-act="close">Cerrar</button></div>
        </div>
        <div class="kv">${kv('CUIT', c.cuit)}${kv('Teléfono', c.phone)}${kv('Email', c.email)}${kv('Domicilio', c.address)}${kv('Localidad', c.city)}${kv('Origen', c.source)}</div>
        ${c.notes ? `<p style="white-space:pre-wrap">${esc(c.notes)}</p>` : ''}

        <div class="sect"><h3>Contactos <button class="btn small" data-act="add-contact">+ Contacto</button></h3>
            ${c.contacts.map((k) => `<div class="item"><div><span class="t">${esc(k.name)}</span><small>${esc([k.role, k.phone, k.email].filter(Boolean).join(' · '))}</small></div>
                <div><button class="btn link" data-act="edit-contact" data-id="${k.id}">Editar</button><button class="btn link" data-act="del-contact" data-id="${k.id}">Borrar</button></div></div>`).join('')}${empty(c.contacts)}</div>

        <div class="sect"><h3>Negocios <button class="btn small" data-act="add-deal">+ Negocio</button></h3>
            ${c.deals.map((k) => `<div class="item"><div><span class="t">${esc(k.title)}</span><small>${esc([k.service_type, k.amount != null ? money(k.amount) : '', 'Vendedor: ' + (who(k.seller) || 'sin asignar')].filter(Boolean).join(' · '))}</small></div>
                <div><span class="tag ${k.stage}">${STAGES[k.stage]}</span><button class="btn link" data-act="edit-deal" data-id="${k.id}">Editar</button><button class="btn link" data-act="del-deal" data-id="${k.id}">Borrar</button></div></div>`).join('')}${empty(c.deals)}</div>

        <div class="sect"><h3>Servicios contratados <button class="btn small" data-act="add-service">+ Servicio</button></h3>
            ${c.services.map((k) => `<div class="item"><div><span class="t">${esc(k.type)}</span><small>${esc([k.description, k.monthly_fee != null ? money(k.monthly_fee) + '/mes' : '', k.start_date ? 'desde ' + k.start_date : ''].filter(Boolean).join(' · '))}</small></div>
                <div><span class="tag ${k.status}">${k.status}</span><button class="btn link" data-act="edit-service" data-id="${k.id}">Editar</button><button class="btn link" data-act="del-service" data-id="${k.id}">Borrar</button></div></div>`).join('')}${empty(c.services)}</div>

        <div class="sect"><h3>Actividad <button class="btn small" data-act="add-activity">+ Actividad</button></h3>
            ${c.activities.map((k) => `<div class="item ${k.done ? 'done' : ''}"><div><span class="t">${esc(k.title)}</span><small>${esc(k.type)}${k.due_date ? ' · vence ' + k.due_date : ''} · ${esc(who(k.created_by))} ${esc(String(k.created_at).slice(0, 10))}</small></div>
                <div>${['tarea', 'llamada', 'visita', 'mail'].includes(k.type) ? `<button class="btn link" data-act="toggle-activity" data-id="${k.id}" data-done="${k.done ? 0 : 1}">${k.done ? 'Reabrir' : 'Hecha'}</button>` : ''}<button class="btn link" data-act="del-activity" data-id="${k.id}">Borrar</button></div></div>`).join('')}${empty(c.activities)}</div>`;

    d.onclick = guard(async (e) => {
        const btn = e.target.closest('[data-act]');
        if (!btn) return;
        const act = btn.dataset.act, rid = btn.dataset.id;
        const find = (list) => list.find((x) => String(x.id) === rid);
        const reload = () => openCompany(id);
        const save = async (res, v, existing) => {
            if (!v) return;
            existing ? await api('PUT', `/api/${res}/${existing.id}`, v) : await api('POST', `/api/${res}`, { ...v, company_id: id });
            await reload(); refresh();
        };
        const del = async (res, what) => { if (await confirmBox(`¿Borrar ${what}?`)) { await api('DELETE', `/api/${res}/${rid}`); await reload(); refresh(); } };

        const contactFields = [{ name: 'name', label: 'Nombre', required: true, full: true }, { name: 'role', label: 'Cargo' }, { name: 'phone', label: 'Teléfono' }, { name: 'email', label: 'Email', type: 'email', full: true }, { name: 'notes', label: 'Notas', type: 'textarea' }];
        const serviceFields = [{ name: 'type', label: 'Servicio', required: true, list: SERVICE_TYPES }, { name: 'status', label: 'Estado', type: 'select', options: [['activo', 'Activo'], ['suspendido', 'Suspendido'], ['baja', 'Baja']] }, { name: 'description', label: 'Detalle (equipos, sucursal…)', full: true }, { name: 'monthly_fee', label: 'Abono mensual', type: 'number' }, { name: 'start_date', label: 'Alta', type: 'date' }];
        const activityFields = [{ name: 'type', label: 'Tipo', type: 'select', options: ACTIVITY_TYPES.map((t) => [t, t]) }, { name: 'due_date', label: 'Vence', type: 'date' }, { name: 'title', label: 'Detalle', type: 'textarea', required: true }];

        switch (act) {
            case 'close': d.close(); break;
            case 'edit-company': {
                const v = await formBox('Editar empresa', companyFields, c);
                if (v) { await api('PUT', `/api/companies/${id}`, v); await reload(); refresh(); }
                break;
            }
            case 'del-company':
                if (await confirmBox(`¿Borrar "${c.name}" con todos sus contactos, negocios, servicios y actividad?`)) { await api('DELETE', `/api/companies/${id}`); d.close(); refresh(); toast('Empresa borrada'); }
                break;
            case 'add-contact': await save('contacts', await formBox('Nuevo contacto', contactFields)); break;
            case 'edit-contact': { const x = find(c.contacts); await save('contacts', await formBox('Editar contacto', contactFields, x), x); break; }
            case 'del-contact': await del('contacts', 'el contacto'); break;
            case 'add-deal': await save('deals', await formBox('Nuevo negocio', dealFields(null, await sellerOptions()), { stage: 'nuevo', seller: state.user })); break;
            case 'edit-deal': { const x = find(c.deals); await save('deals', await formBox('Editar negocio', dealFields(null, await sellerOptions()), x), x); break; }
            case 'del-deal': await del('deals', 'el negocio'); break;
            case 'add-service': await save('services', await formBox('Nuevo servicio', serviceFields, { status: 'activo', start_date: today() })); break;
            case 'edit-service': { const x = find(c.services); await save('services', await formBox('Editar servicio', serviceFields, x), x); break; }
            case 'del-service': await del('services', 'el servicio'); break;
            case 'add-activity': await save('activities', await formBox('Nueva actividad', activityFields, { type: 'nota' })); break;
            case 'toggle-activity': await api('PUT', `/api/activities/${rid}`, { done: btn.dataset.done === '1' }); await reload(); refresh(); break;
            case 'del-activity': await del('activities', 'la actividad'); break;
        }
    });
    if (!d.open) d.showModal();
}

// ---------- tareas ----------
async function loadTasks() {
    const rows = await api('GET', '/api/activities/pending');
    const tasks = rows.filter((a) => a.type !== 'nota');
    $('#task-list').innerHTML = tasks.map((a) => {
        const overdue = a.due_date && a.due_date < today();
        return `<div class="item ${overdue ? 'overdue' : ''}"><div><span class="t">${esc(a.title)}</span>
            <small><a href="#" data-company="${a.company_id}" class="link">${esc(a.companyName)}</a> · ${esc(a.type)}${a.due_date ? ' · vence ' + esc(a.due_date) : ''}${overdue ? ' · VENCIDA' : ''}</small></div>
            <button class="btn small" data-done="${a.id}">Hecha</button></div>`;
    }).join('') || emptyState('Todo al día', 'No hay tareas pendientes. Las que cargues en la actividad de una empresa aparecen acá.');
}
$('#task-list').addEventListener('click', guard(async (e) => {
    const done = e.target.closest('[data-done]');
    const co = e.target.closest('[data-company]');
    if (done) { await api('PUT', `/api/activities/${done.dataset.done}`, { done: true }); refresh(); }
    if (co) { e.preventDefault(); await openCompany(co.dataset.company); }
}));

// ---------- usuarios ----------
async function loadUsers() {
    const rows = await api('GET', '/api/users');
    $('#user-table').innerHTML = `<thead><tr><th>Nombre</th><th>Usuario / DNI</th><th>Rol</th><th>Alta</th><th></th></tr></thead><tbody>${rows.map((u) =>
        `<tr><td><b>${esc(u.name || '—')}</b></td><td class="muted">${esc(u.username)}</td><td><span class="tag role-${esc(u.role)}">${esc(ROLE_LABELS[u.role] || u.role)}</span></td><td>${esc(String(u.createdAt).slice(0, 10))}</td><td>${u.username === state.user ? '' : `<button class="btn small danger" data-del="${esc(u.username)}" data-name="${esc(u.name || u.username)}">Borrar</button>`}</td></tr>`).join('')}</tbody>`;
}
$('#user-table').addEventListener('click', guard(async (e) => {
    const b = e.target.closest('[data-del]');
    if (b && await confirmBox(`¿Borrar a ${b.dataset.name}? Si entra por RRHH, se vuelve a crear en su próximo ingreso.`)) { await api('DELETE', `/api/users/${encodeURIComponent(b.dataset.del)}`); refresh(); }
}));
$('#btn-new-user').onclick = guard(async () => {
    const v = await formBox('Nuevo usuario', [
        { name: 'name', label: 'Nombre y apellido' },
        { name: 'username', label: 'DNI', required: true },
        { name: 'role', label: 'Rol', type: 'select', options: [['vendedor', 'Vendedor'], ['soporte', 'Soporte'], ['admin', 'Admin']] },
        { name: 'password', label: 'Contraseña (mín. 8)', type: 'password', required: true, full: true }
    ], { role: 'vendedor' });
    if (!v) return;
    await api('POST', '/api/users', v); toast('Usuario creado'); refresh();
});

// ---------- reportes (dashboard) ----------
// azul y amarillo SISIN + gris para "perdidos": distinguibles entre sí y con contraste sobre el marino
const SERIES = { a: '#7fa6d6', b: '#f3d042', c: '#94a3b8' };
const num = (n) => Number(n).toLocaleString('es-AR');
const monthLabel = (key, withYear) => {
    const [y, m] = key.split('-').map(Number);
    const mon = new Date(y, m - 1, 1).toLocaleDateString('es-AR', { month: 'short' }).replace('.', '');
    return withYear ? `${mon} ${String(y).slice(2)}` : mon;
};
const niceScale = (max) => {
    if (max <= 4) { const top = Math.max(max, 2); return { top, ticks: top }; }
    const raw = max / 4, pow = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].map((f) => f * pow).find((s) => s >= raw);
    return { top: step * 4, ticks: 4, step };
};
const barPath = (x, y, w, h, r) => { // barra con el extremo superior redondeado, anclada a la base
    r = Math.min(r, w / 2, h);
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
};
const rowsAttr = (title, rows) => `data-title="${esc(title)}" data-rows="${esc(JSON.stringify(rows))}" tabindex="0"`;

// Columnas agrupadas por mes, con el valor escrito arriba de cada barra. series: [{ key, label, color }]
function columnChart(data, series, { withYear, summary }) {
    // en el teléfono, lienzo más angosto: el texto del SVG escala con él y si no queda ilegible
    const narrow = matchMedia('(max-width: 860px)').matches;
    const W = narrow ? 360 : 540, H = 240, L = 30, R = 6, T = 18, B = 26;
    const pw = W - L - R, ph = H - T - B, n = data.length;
    const { top, ticks } = niceScale(Math.max(1, ...data.flatMap((d) => series.map((s) => d[s.key]))));
    const y = (v) => T + ph - (v / top) * ph;
    const group = pw / n, bw = Math.min(series.length === 1 ? 26 : 14, (group * 0.62) / series.length);
    let out = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(summary)}">`;
    for (let i = 0; i <= ticks; i++) {
        const v = (top / ticks) * i;
        out += `<line class="gridline" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${num(Math.round(v))}</text>`;
    }
    data.forEach((d, i) => {
        const cx = L + group * i + group / 2, span = bw * series.length + 3 * (series.length - 1);
        let x = cx - span / 2;
        const rows = series.map((s) => ({ label: s.label, value: num(d[s.key]), color: s.color }));
        out += `<g><rect class="hit" x="${L + group * i}" y="${T}" width="${group}" height="${ph}" fill="transparent" ${rowsAttr(monthLabel(d.month, true), rows)}/>`;
        series.forEach((s) => {
            const v = d[s.key], h = (v / top) * ph;
            if (h > 0) out += `<path class="mark" d="${barPath(x, y(v), bw, h, 3)}" fill="${s.color}"/><text class="val sm" x="${x + bw / 2}" y="${y(v) - 5}" text-anchor="middle">${num(v)}</text>`;
            x += bw + 3;
        });
        // angosto con muchos meses: un rótulo sí y uno no, para que no se pisen
        const showLabel = !narrow || n <= 6 || (n - 1 - i) % 2 === 0;
        out += `${showLabel ? `<text x="${cx}" y="${H - 6}" text-anchor="middle">${esc(monthLabel(d.month, withYear && (i === 0 || d.month.endsWith('-01'))))}</text>` : ''}</g>`;
    });
    return out + '</svg>';
}

// Barras horizontales ordenadas, un solo color, con el valor al final. rows: [{ label, value, text, tip }]
// En HTML (no SVG) para que el texto conserve su tamaño en tarjetas angostas y en el teléfono
function hbarChart(rows, color = SERIES.a) {
    const max = Math.max(1, ...rows.map((r) => r.value));
    return `<ul class="hbars">${rows.map((r) => `<li class="hit" ${rowsAttr(r.label, r.tip)}>
        <span class="hb-lbl">${esc(r.label)}</span><b class="hb-val">${esc(r.text)}</b>
        <span class="hb-track" aria-hidden="true"><span class="hb-bar" style="width:${Math.max((r.value / max) * 100, 1.5)}%;background:${color}"></span></span>
    </li>`).join('')}</ul>`;
}

// span: columnas de 12 que ocupa la tarjeta en escritorio
const card = (title, sub, body, span = 6, action = '') => `<section class="chart-card span-${span}"><header class="card-head"><div><h3>${esc(title)}</h3><p class="sub">${esc(sub)}</p></div>${action}</header>${body}</section>`;
const noData = '<p class="empty">Todavía no hay datos para este período</p>';

// Metas del mes: monto ganado por vendedor contra su meta (la edita solo el admin)
function goalsCard(g, span) {
    const admin = isAdmin();
    const body = g.rows.length ? `<div class="goals">${g.rows.map((row) => {
        const pct = row.target ? Math.round((row.achieved / row.target) * 100) : null;
        const fill = row.target ? Math.min(100, (row.achieved / row.target) * 100) : 0;
        return `<div class="goal"><div class="goal-head"><span>${esc(who(row.owner))}</span><b class="val">${pct == null ? 'Sin meta' : pct + '%'}</b></div>`
            + (row.target ? `<div class="track" role="progressbar" aria-label="Avance de ${esc(who(row.owner))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(pct, 100)}"><div class="fill" style="width:${fill}%"></div></div>` : '')
            + `<small>${money(row.achieved)}${row.target ? ' de ' + money(row.target) : ' ganados'}</small></div>`;
    }).join('')}</div>`
        : `<p class="empty">Nadie tiene meta cargada todavía${admin ? '. Usá "Editar metas".' : '.'}</p>`;
    return card(`Metas de ${monthLabel(g.month, true)}`, 'Monto ganado contra la meta de cada vendedor', body, span,
        admin ? '<button class="btn small" data-act="edit-goals">Editar metas</button>' : '');
}
$('#dash-grid').addEventListener('click', guard(async (e) => {
    if (!e.target.closest('[data-act="edit-goals"]')) return;
    const { month, users } = state.report.goals;
    const v = await formBox(`Metas de ${monthLabel(month, true)} (monto ganado, en $)`,
        users.map((u) => ({ name: 'g:' + u.username, label: who(u.username), type: 'number' })),
        Object.fromEntries(users.map((u) => [u.username ? 'g:' + u.username : '', u.target || ''])));
    if (!v) return;
    let changed = 0;
    for (const u of users) {
        const next = Number(v['g:' + u.username] || 0);
        if (next !== (u.target || 0)) { await api('PUT', '/api/goals', { username: u.username, month, amount: next }); changed++; }
    }
    toast(changed ? 'Metas guardadas. Rigen desde este mes hasta que las cambies' : 'Sin cambios');
    loadDashboard();
}));

async function loadDashboard() {
    const months = $('#report-range').value;
    const r = await api('GET', `/api/reports?months=${months}`);
    const k = r.kpi, per = `últimos ${r.months} meses`;
    const tile = (label, value, sub) => `<div class="card"><span class="muted">${esc(label)}</span><b>${esc(value)}</b><small>${esc(sub)}</small></div>`;
    $('#dash-kpis').innerHTML = [
        tile('Abono mensual', money(k.abonoMensual), `${num(k.serviciosActivos)} servicios · ${num(k.clientes)} clientes`),
        tile('Monto ganado', money(k.wonAmount), per),
        tile('Conversión', k.conversion == null ? '—' : Math.round(k.conversion * 100) + '%', `${k.won} ganados · ${k.lost} perdidos`),
        tile('Ticket promedio', k.won ? money(k.avgTicket) : '—', 'por negocio ganado')
    ].join('');

    state.report = r;
    const wl = r.monthly, wlTotal = wl.reduce((a, m) => a + m.ganados + m.perdidos, 0);
    const altasTotal = wl.reduce((a, m) => a + m.altas, 0);
    const LABELS = { nuevo: 'Nuevo', contactado: 'Contactado', relevamiento: 'Relevamiento', presupuesto: 'Presupuesto' };
    const fTotal = r.funnel.reduce((a, f) => a + f.n, 0);
    const legend = `<div class="legend"><span><i style="background:${SERIES.b}"></i>Ganados</span><span><i style="background:${SERIES.c}"></i>Perdidos</span></div>`;

    // dos columnas parejas y cada fila junta gráficos del mismo tipo: por mes | por mes, barras | barras, metas | origen
    $('#dash-grid').innerHTML = [
        card('Ganados vs perdidos', `Negocios por mes de cierre, ${per}`,
            wlTotal ? columnChart(wl, [{ key: 'ganados', label: 'Ganados', color: SERIES.b }, { key: 'perdidos', label: 'Perdidos', color: SERIES.c }],
                { withYear: true, summary: `${k.won} ganados y ${k.lost} perdidos en los ${per}` }) : noData, 6, wlTotal ? legend : ''),
        card('Altas de empresas', `Prospectos y clientes cargados, ${per}`,
            altasTotal ? columnChart(wl, [{ key: 'altas', label: 'Altas', color: SERIES.a }], { withYear: true, summary: `${altasTotal} empresas cargadas en los ${per}` }) : noData, 6),
        card('Embudo de ventas', 'Negocios abiertos hoy, por etapa',
            fTotal ? hbarChart(r.funnel.map((f) => ({ label: `${LABELS[f.stage]} (${f.n})`, value: f.n, text: money(f.amount), tip: [{ label: 'Negocios', value: num(f.n) }, { label: 'Monto', value: money(f.amount) }] }))) : noData),
        card('Abono por servicio', 'Servicios activos, de mayor a menor',
            r.services.length ? hbarChart(r.services.map((s) => ({ label: s.type, value: s.fee, text: money(s.fee), tip: [{ label: 'Abono mensual', value: money(s.fee) }, { label: 'Servicios activos', value: num(s.n) }] }))) : noData),
        goalsCard(r.goals, 6),
        card('Origen de las altas', `Empresas cargadas por canal, ${per}`,
            r.sources.length ? hbarChart(r.sources.map((s) => ({ label: s.source, value: s.n, text: num(s.n), tip: [{ label: 'Empresas', value: num(s.n) }] }))) : noData, 6),
        card('Por vendedor', `Empresas cargadas y negocios asignados, ${per}`,
            r.owners.length ? `<div class="table-scroll"><table class="clean"><thead><tr><th>Vendedor</th><th class="num">Empresas</th><th class="num">Negocios abiertos</th><th class="num">Monto abierto</th><th class="num">Ganados</th></tr></thead><tbody>${
                r.owners.map((o) => `<tr><td><span class="person"><span class="avatar xs" aria-hidden="true">${esc(initials(who(o.owner)))}</span>${esc(who(o.owner))}</span></td><td class="num">${o.companies}</td><td class="num">${o.openDeals}</td><td class="num">${money(o.openAmount)}</td><td class="num">${o.won}</td></tr>`).join('')}</tbody></table></div>` : noData, 12)
    ].join('');
}
$('#report-range').addEventListener('change', guard(loadDashboard));
$('#btn-export').onclick = () => { window.location.href = '/api/export/companies.csv'; };

// Tooltip compartido de los gráficos: valor destacado, nombre secundario; todo con textContent
const tip = document.createElement('div');
tip.className = 'viz-tip'; tip.setAttribute('role', 'tooltip');
document.body.appendChild(tip);
function showTip(el, x, y) {
    let rows = [];
    try { rows = JSON.parse(el.dataset.rows); } catch { return; }
    tip.replaceChildren();
    const title = document.createElement('span'); title.className = 'k'; title.textContent = el.dataset.title; tip.append(title);
    for (const row of rows) {
        const line = document.createElement('div');
        line.style.cssText = `border-left:3px solid ${row.color || SERIES.a};padding-left:6px;margin-top:4px`;
        const v = document.createElement('b'); v.textContent = row.value;
        const l = document.createElement('span'); l.className = 'k'; l.textContent = row.label;
        line.append(v, l); tip.append(line);
    }
    tip.classList.add('show');
    tip.style.left = Math.max(8, Math.min(x + 14, window.innerWidth - tip.offsetWidth - 8)) + 'px';
    tip.style.top = Math.max(8, Math.min(y + 14, window.innerHeight - tip.offsetHeight - 8)) + 'px';
}
const hideTip = () => tip.classList.remove('show');
const dashGrid = $('#dash-grid');
dashGrid.addEventListener('pointermove', (e) => { const h = e.target.closest('.hit'); h ? showTip(h, e.clientX, e.clientY) : hideTip(); });
dashGrid.addEventListener('pointerleave', hideTip);
dashGrid.addEventListener('focusin', (e) => { const h = e.target.closest('.hit'); if (h) { const b = h.getBoundingClientRect(); showTip(h, b.left + b.width / 2, b.top + b.height / 2); } });
dashGrid.addEventListener('focusout', hideTip);

// ---------- cotizador (los datos viven en RRHH; el back de Ventas hace de puente) ----------
const { calcular, estadoVisible, usd, precioVenta, lineasMonitoreo } = window.Cotiz;
const ESTADOS = { BORRADOR: 'Borrador', ENVIADA: 'Enviada', ACEPTADA: 'Aceptada', RECHAZADA: 'Rechazada', VENCIDA: 'Vencida' };
const MODALIDADES = [['24H', '24 hs'], ['12H_DIURNO', '12 hs diurno'], ['12H_NOCTURNO', '12 hs nocturno']];
const COMBOS = MODALIDADES.flatMap(([m]) => [false, true].map((analitica) => ({ modalidad: m, analitica })));
const ACLARACION = 'El costo cotizado corresponde únicamente a materiales e instalación; no incluye el valor de las cámaras.';
const PENCIL = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>';
const SAVE = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/></svg>';
const quoteNo = (n) => String(n).padStart(4, '0');
const isoDay = (d) => String(d || '').slice(0, 10);
// las propias de Ventas tienen id numérico; las que vienen de RRHH, el id de allá
const isRrhhQuote = (id) => !/^\d+$/.test(String(id));
const quoteLabel = (id, numero) => `${isRrhhQuote(id) ? 'RRHH ' : ''}N° ${quoteNo(numero)}`;

async function loadQuotes() {
    if (quoteTab !== 'quotes') return showQuoteTab(quoteTab);
    state.quotes = await api('GET', '/api/cotizador/cotizaciones');
    renderQuotes();
}
function renderQuotes() {
    const q = $('#quote-search').value.trim().toLowerCase();
    const est = $('#quote-state').value;
    // las opciones de una misma propuesta quedan juntas, la más nueva arriba
    const lastOfGroup = new Map();
    for (const c of state.quotes) { const g = c.grupoId || c.id; lastOfGroup.set(g, Math.max(lastOfGroup.get(g) || 0, c.numero)); }
    const rows = state.quotes
        .filter((c) => (!q || `${c.clienteNombre} ${c.nombreOpcion || ''} ${c.numero}`.toLowerCase().includes(q)) && (!est || estadoVisible(c) === est))
        .sort((a, b) => { const ga = a.grupoId || a.id, gb = b.grupoId || b.id; return ga === gb ? a.numero - b.numero : lastOfGroup.get(gb) - lastOfGroup.get(ga); });
    $('#quote-list').innerHTML = rows.length ? `<div class="table-scroll"><table class="ltable"><thead><tr>
        <th>N°</th><th>Cliente / opción</th><th>Emisión</th><th class="num">Inicial</th><th class="num">Mensual</th><th>Estado</th><th>Acciones</th>
    </tr></thead><tbody>${rows.map((c, i) => {
        const calc = calcular(c), vis = estadoVisible(c);
        const sub = !!c.grupoId && rows[i - 1]?.grupoId === c.grupoId;
        return `<tr class="click" data-open="${esc(c.id)}">
            <td class="mono">${quoteLabel(c.id, c.numero)}</td>
            <td><b class="${sub ? 'opt' : ''}">${esc(sub ? c.nombreOpcion || 'Otra opción' : c.clienteNombre)}</b>${!sub && c.nombreOpcion ? `<small>${esc(c.nombreOpcion)}</small>` : ''}</td>
            <td>${shortDate(isoDay(c.emision))}</td>
            <td class="num">${calc.inicial.venta ? usd(calc.inicial.venta) : '—'}</td>
            <td class="num">${calc.mensual.venta ? usd(calc.mensual.venta) : '—'}</td>
            <td><select class="est-sel tag est-${vis.toLowerCase()}" data-estado="${esc(c.id)}" aria-label="Estado de ${quoteLabel(c.id, c.numero)}">
                ${vis === 'VENCIDA' ? `<option value="${esc(c.estado)}" selected disabled>Vencida</option>` : ''}
                ${['BORRADOR', 'ENVIADA', 'ACEPTADA', 'RECHAZADA'].map((s) => `<option value="${s}" ${vis !== 'VENCIDA' && c.estado === s ? 'selected' : ''}>${ESTADOS[s]}</option>`).join('')}
            </select></td>
            <td><button type="button" class="icon-btn act" data-open="${esc(c.id)}" aria-label="Editar cotización ${quoteLabel(c.id, c.numero)}">${PENCIL}</button></td>
        </tr>`;
    }).join('')}</tbody></table></div>` : emptyState(state.quotes.length ? 'Sin resultados' : 'Todavía no hay cotizaciones', state.quotes.length ? 'Probá con otro nombre o estado.' : 'Creá la primera con "+ Nueva cotización" o desde un negocio del pipeline.');
}
let quoteTimer;
$('#quote-search').addEventListener('input', () => { clearTimeout(quoteTimer); quoteTimer = setTimeout(renderQuotes, 150); });
$('#quote-state').addEventListener('change', renderQuotes);
$('#quote-list').addEventListener('click', (e) => { if (e.target.closest('select')) return; const r = e.target.closest('[data-open]'); if (r) guard(openQuote)(r.dataset.open); });
// estado desde la fila, como en RRHH: se guarda al elegirlo
$('#quote-list').addEventListener('change', (e) => {
    const s = e.target.closest('[data-estado]');
    if (!s) return;
    const c = state.quotes.find((q) => String(q.id) === s.dataset.estado);
    guard(async () => {
        try { await api('PATCH', `/api/cotizador/cotizaciones/${encodeURIComponent(c.id)}/estado`, { estado: s.value }); c.estado = s.value; }
        finally { renderQuotes(); } // si falla, vuelve a mostrar el estado de antes
    })();
});
$('#btn-new-quote').onclick = guard(() => openQuote(null));

// ---- pestañas: cotizaciones / catálogo / tarifas ----
let quoteTab = 'quotes';
async function showQuoteTab(tab) {
    quoteTab = tab;
    for (const b of $$('#view-quotes [role=tab]')) {
        const on = b.dataset.tab === tab;
        b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1;
        $('#' + b.getAttribute('aria-controls')).hidden = !on;
    }
    $('#btn-new-quote').hidden = tab !== 'quotes';
    $('#btn-new-product').hidden = tab !== 'catalog' || !isAdmin();
    $('#btn-import-rrhh').hidden = tab === 'quotes' || !isAdmin() || !state.cotizador;
    if (tab === 'catalog') { state.products = await api('GET', '/api/cotizador/productos'); renderProducts(); }
    if (tab === 'rates') renderRates(await api('GET', '/api/cotizador/tarifas'));
}
$('#view-quotes .tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) guard(showQuoteTab)(b.dataset.tab); });
$('#view-quotes .tabs').addEventListener('keydown', (e) => {
    const tabs = $$('#view-quotes [role=tab]'), i = tabs.indexOf(document.activeElement);
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (i < 0 || !d) return;
    const next = tabs[(i + d + tabs.length) % tabs.length];
    next.focus(); guard(showQuoteTab)(next.dataset.tab);
});

const daysAgo = (d) => Math.floor((Date.now() - new Date(d).getTime()) / 86400000);
function renderProducts() {
    const q = $('#product-search').value.trim().toLowerCase(), tipo = $('#product-type').value;
    const rows = state.products.filter((p) => (!tipo || p.tipo === tipo) && p.nombre.toLowerCase().includes(q));
    const admin = isAdmin();
    $('#product-list').innerHTML = rows.length ? `<div class="table-scroll"><table class="ltable"><thead><tr>
        <th>Producto</th><th>Tipo</th><th class="num">Precio lista</th><th class="num">Margen</th><th class="num">Venta</th><th>Precio actualizado</th>${admin ? '<th>Acciones</th>' : ''}
    </tr></thead><tbody>${rows.map((p) => {
        const dias = daysAgo(p.precioActualizadoAt);
        return `<tr class="${admin ? 'click' : ''} ${p.activo ? '' : 'off'}" ${admin ? `data-product="${esc(p.id)}"` : ''}>
            <td><b>${esc(p.nombre)}</b><small>${esc([p.unidad && `por ${p.unidad}`, p.esCamara && 'cámara', !p.activo && 'inactivo'].filter(Boolean).join(' · '))}</small></td>
            <td>${p.tipo === 'INICIAL' ? 'Inicial' : 'Mensual'}</td>
            <td class="num">${usd(Number(p.precioLista))}</td>
            <td class="num">${Number(p.margen)}%</td>
            <td class="num"><b>${usd(precioVenta(Number(p.precioLista), Number(p.margen)))}</b></td>
            <td><span class="pdate ${dias > 60 ? 'old' : ''}">${dias ? `hace ${dias} días` : 'hoy'}</span></td>
            ${admin ? `<td><button type="button" class="icon-btn act" data-product="${esc(p.id)}" aria-label="Editar ${esc(p.nombre)}">${PENCIL}</button></td>` : ''}
        </tr>`;
    }).join('')}</tbody></table></div>` : emptyState(state.products.length ? 'Sin resultados' : 'El catálogo está vacío', state.products.length ? 'Probá con otro nombre.' : admin ? 'Agregá productos con "+ Nuevo producto"' + (state.cotizador ? ' o traelos de RRHH.' : '.') : 'Pedile a un administrador que cargue los productos.');
}
$('#product-search').addEventListener('input', () => renderProducts());
$('#product-type').addEventListener('change', () => renderProducts());

async function editProduct(p) {
    const v = await formBox(p ? 'Editar producto' : 'Nuevo producto', [
        { name: 'nombre', label: 'Nombre', required: true, full: true },
        { name: 'tipo', label: 'Tipo', type: 'select', options: [['INICIAL', 'Inicial (se paga una vez)'], ['MENSUAL', 'Mensual (abono)']] },
        { name: 'unidad', label: 'Unidad (u, mts, gl)' },
        { name: 'precioLista', label: 'Precio de lista (USD)', type: 'number', required: true },
        { name: 'margen', label: 'Margen por defecto %', type: 'number', min: -100, required: true },
        { name: 'esCamara', label: 'Es cámara (cuenta para monitoreo)', type: 'checkbox' },
        { name: 'activo', label: 'Activo (aparece al cotizar)', type: 'checkbox' }
    ], p ? { ...p, precioLista: Number(p.precioLista), margen: Number(p.margen) } : { tipo: 'INICIAL', margen: 30, activo: true });
    if (!v) return;
    const body = { ...v, precioLista: Number(v.precioLista), margen: Number(v.margen), esCamara: !!v.esCamara, activo: !!v.activo };
    await api(p ? 'PATCH' : 'POST', p ? `/api/cotizador/productos/${encodeURIComponent(p.id)}` : '/api/cotizador/productos', body);
    toast('Producto guardado');
    await showQuoteTab('catalog');
}
$('#product-list').addEventListener('click', (e) => { const r = e.target.closest('[data-product]'); if (r) guard(editProduct)(state.products.find((p) => p.id === r.dataset.product)); });
$('#btn-new-product').onclick = guard(() => editProduct(null));
$('#btn-import-rrhh').onclick = guard(async () => {
    if (!await confirmBox('¿Traer catálogo y tarifas de RRHH? Pisa los precios de acá con los de allá (lo que solo existe acá se queda).')) return;
    const r = await api('POST', '/api/cotizador/importar-rrhh');
    toast(`Listo: ${r.productos} productos y ${r.tarifas} tarifas`);
    await showQuoteTab(quoteTab);
});

function renderRates(tarifas) {
    const precio = (m, a) => Number(tarifas.find((t) => t.modalidad === m && t.analitica === a)?.precio ?? 0);
    const ro = isAdmin() ? '' : 'readonly';
    // al modificar un valor aparece a su derecha el ícono para guardar ESE valor (Enter también); el lugar queda reservado para que la fila no se mueva
    const cell = (m, a, label) => `<span class="rate-cell"><input type="number" inputmode="decimal" min="0" step="0.01" data-rate="${m}|${a}" value="${precio(m, a)}" aria-label="${label}" ${ro}>${ro ? '' : `<button type="button" class="icon-btn act" data-save-rate="${m}|${a}" aria-label="Guardar ${label}" hidden>${SAVE}</button>`}</span>`;
    $('#panel-rates').innerHTML = `<div class="rates">
        <section class="lcard">
            <h3>Monitoreo de cámaras</h3>
            <p class="lcard-hint">Precio de venta mensual por cámara, en USD.${ro ? '' : ' Al modificar un valor aparece el ícono para guardarlo.'} Se cargan solos al elegir la modalidad en una cotización, y ahí se pueden cambiar.</p>
            <div class="table-scroll"><table class="ltable"><thead><tr><th>Modalidad</th><th>Sin analítica</th><th>Con analítica</th></tr></thead><tbody>
                ${MODALIDADES.map(([m, l]) => `<tr><td><b>${l}</b></td><td>${cell(m, false, `${l} sin analítica`)}</td><td>${cell(m, true, `${l} con analítica`)}</td></tr>`).join('')}
            </tbody></table></div>
        </section>
        <section class="lcard">
            <h3>Monitoreo de alarma 24 hs</h3>
            <p class="lcard-hint">Precio de venta mensual por panel/abonado, en USD.</p>
            <label class="rate-one">Precio por panel (USD)${cell('ALARMA', false, 'Precio por panel de alarma')}</label>
        </section>
    </div>`;
}
const rateValid = (i) => i.value.trim() !== '' && Number(i.value) >= 0 && Number(i.value) <= 1e9;
const saveRate = guard(async (i) => {
    const b = i.nextElementSibling;
    if (!b || b.hidden || b.disabled || !rateValid(i)) return;
    const [modalidad, a] = i.dataset.rate.split('|');
    b.disabled = true;
    try {
        // solo esta tarifa: las otras que estén a medio editar no se tocan
        await api('PUT', '/api/cotizador/tarifas', { tarifas: [{ modalidad, analitica: a === 'true', precio: Number(i.value) }] });
        i.defaultValue = i.value; b.hidden = true;
        toast('Tarifa guardada');
    } finally { b.disabled = false; }
});
$('#panel-rates').addEventListener('input', (e) => {
    const i = e.target.closest('[data-rate]'), b = i?.nextElementSibling;
    if (!b) return;
    b.hidden = i.value === i.defaultValue;
    i.classList.toggle('invalid', !rateValid(i));
    b.disabled = !rateValid(i);
});
$('#panel-rates').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-rate]')) saveRate(e.target); });
$('#panel-rates').addEventListener('click', (e) => { const b = e.target.closest('[data-save-rate]'); if (b) saveRate(b.previousElementSibling); });

// ---- editor ----
const blankQuote = () => ({
    nombreOpcion: '', clienteNombre: '', proveedor: 'S.I.S.IN Seguridad', emision: today(), validezDias: 15,
    procedencia: 'Ituzaingó, Buenos Aires.', estado: 'BORRADOR', margenGlobal: 30, ivaInicialIncluido: false, ivaMensualIncluido: true,
    comodatoAnios: 2, aclaracionInstalacion: '', notas: '', notasInternas: '', mostrarPrecios: false,
    monitoreoLineas: [], alarmaPaneles: 0, alarmaPrecio: 0, cuotas: null, cuotasDolarRef: 'blue', items: []
});
const fromQuote = (c) => ({
    ...c, emision: isoDay(c.emision), margenGlobal: Number(c.margenGlobal), alarmaPrecio: Number(c.alarmaPrecio),
    monitoreoLineas: lineasMonitoreo(c).map((l) => ({ ...l, cantidad: Number(l.cantidad), precio: Number(l.precio) })),
    items: c.items.map((it) => ({ ...it, precioLista: Number(it.precioLista), cantidad: Number(it.cantidad) }))
});
// el DTO de RRHH rechaza campos de más: se manda solo lo que acepta
const quotePayload = (f) => ({
    clienteNombre: f.clienteNombre.trim(), nombreOpcion: (f.nombreOpcion || '').trim() || null, proveedor: f.proveedor, emision: `${f.emision}T12:00:00.000Z`,
    validezDias: Number(f.validezDias) || 15, procedencia: f.procedencia, estado: f.estado, margenGlobal: Number(f.margenGlobal) || 0,
    ivaInicialIncluido: !!f.ivaInicialIncluido, ivaMensualIncluido: !!f.ivaMensualIncluido, comodatoAnios: Number(f.comodatoAnios) || null,
    aclaracionInstalacion: f.aclaracionInstalacion || null, notas: f.notas || null, notasInternas: f.notasInternas || null, mostrarPrecios: !!f.mostrarPrecios,
    monitoreoLineas: f.monitoreoLineas.map((l) => ({ modalidad: l.modalidad, analitica: !!l.analitica, cantidad: Number(l.cantidad) || 0, precio: Number(l.precio) || 0 })),
    monitoreoModalidad: null, monitoreoAnalitica: false, monitoreoCamaras: 0, monitoreoPrecio: 0,
    alarmaPaneles: Number(f.alarmaPaneles) || 0, alarmaPrecio: Number(f.alarmaPrecio) || 0,
    cuotas: f.cuotas && f.cuotas > 1 ? Number(f.cuotas) : null, cuotasDolarRef: String(f.cuotasDolarRef || '').trim() || 'blue',
    items: f.items.map((it) => ({
        productoId: it.productoId || null, descripcion: String(it.descripcion).trim(), cantidad: Number(it.cantidad) || 0, unidad: it.unidad || '', tipo: it.tipo,
        precioLista: Number(it.precioLista) || 0, margen: it.margen === null || it.margen === '' || it.margen === undefined ? null : Number(it.margen),
        comodato: !!it.comodato, esCamara: !!it.esCamara
    }))
});

async function openQuote(id, preset = {}, dealId = null) {
    const [quote, productos, tarifas, companies] = await Promise.all([
        id ? api('GET', `/api/cotizador/cotizaciones/${id}`) : null,
        api('GET', '/api/cotizador/productos'), api('GET', '/api/cotizador/tarifas'),
        api('GET', '/api/companies').catch(() => [])
    ]);
    const ed = { id, numero: quote?.numero, dealId, f: quote ? fromQuote(quote) : { ...blankQuote(), ...preset }, productos, tarifas };
    const d = $('#quote-dialog');
    const tarifa = (m, a) => Number(tarifas.find((t) => t.modalidad === m && t.analitica === a)?.precio || 0);
    const f = () => ed.f;
    const field = (label, key, attrs = '', full) => `<label class="${full ? 'full' : ''}">${label}<input data-f="${key}" value="${esc(f()[key] ?? '')}" ${attrs}></label>`;
    const check = (label, key) => `<label class="check"><input type="checkbox" data-f="${key}" ${f()[key] ? 'checked' : ''}>${label}</label>`;

    const itemRows = (tipo) => f().items.map((it, i) => [it, i]).filter(([it]) => it.tipo === tipo).map(([it, i]) => `
        <div class="qi">
            <label class="qi-desc"><span class="lb">Descripción</span><input data-i="${i}" data-k="descripcion" value="${esc(it.descripcion)}" required></label>
            <label><span class="lb">Cant.</span><input data-i="${i}" data-k="cantidad" type="number" inputmode="decimal" min="0" value="${esc(it.cantidad)}"></label>
            <label><span class="lb">Unidad</span><input data-i="${i}" data-k="unidad" value="${esc(it.unidad || '')}" placeholder="u"></label>
            <label><span class="lb">Lista USD</span><input data-i="${i}" data-k="precioLista" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(it.precioLista)}"></label>
            <label><span class="lb">Margen %</span><input data-i="${i}" data-k="margen" type="number" inputmode="decimal" step="0.5" value="${esc(it.margen ?? '')}" placeholder="${esc(f().margenGlobal)}"></label>
            <div class="qi-sub"><small>c/u <span data-out="unit-${i}"></span></small><b data-out="sub-${i}"></b></div>
            <div class="qi-flags">
                ${tipo === 'INICIAL' ? `<label class="check"><input type="checkbox" data-i="${i}" data-k="comodato" ${it.comodato ? 'checked' : ''}>Comodato</label>` : ''}
                <label class="check"><input type="checkbox" data-i="${i}" data-k="esCamara" ${it.esCamara ? 'checked' : ''}>Es cámara</label>
                <button type="button" class="icon-btn" data-del-item="${i}" aria-label="Quitar ${esc(it.descripcion || 'ítem')}"><svg class="ico" viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>
            </div>
        </div>`).join('') || '<p class="muted qe-none">Sin ítems todavía.</p>';
    const itemsSection = (tipo, title) => `<section class="qe-sec">
        <header><h3>${title}</h3><span class="qe-total" data-out="tot-${tipo}"></span></header>
        <div id="qe-items-${tipo}">${itemRows(tipo)}</div>
        <div class="qe-add">${productos.some((p) => p.activo && p.tipo === tipo) ? `
            <input list="dl-prod-${tipo}" data-pick="${tipo}" placeholder="Agregar del catálogo…" aria-label="Agregar producto del catálogo">
            <datalist id="dl-prod-${tipo}">${productos.filter((p) => p.activo && p.tipo === tipo).map((p) => `<option value="${esc(p.nombre)}">${usd(Number(p.precioLista))}</option>`).join('')}</datalist>` : ''}
            <button type="button" class="btn" data-add-free="${tipo}">+ Ítem libre</button>
        </div>
    </section>`;
    const monRows = () => f().monitoreoLineas.map((l, i) => `
        <div class="ql">
            <label><span class="lb">Modalidad</span><select data-l="${i}" data-k="modalidad">${MODALIDADES.map(([v, t]) => `<option value="${v}" ${v === l.modalidad ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
            <label><span class="lb">Analítica</span><select data-l="${i}" data-k="analitica"><option value="false">Sin analítica</option><option value="true" ${l.analitica ? 'selected' : ''}>Con analítica</option></select></label>
            <label><span class="lb">Cámaras</span><input data-l="${i}" data-k="cantidad" type="number" inputmode="numeric" min="1" step="1" value="${esc(l.cantidad)}"></label>
            <label><span class="lb">USD c/u</span><input data-l="${i}" data-k="precio" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(l.precio)}"></label>
            <div class="qi-sub"><b data-out="lin-${i}"></b></div>
            <button type="button" class="icon-btn" data-del-line="${i}" aria-label="Quitar línea de monitoreo"><svg class="ico" viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>
        </div>`).join('');

    const render = () => {
        d.innerHTML = `<div class="qe">
            <header class="qe-head"><h2>${ed.id ? `Cotización ${quoteLabel(ed.id, ed.numero)}` : 'Nueva cotización'}</h2>
                <button type="button" class="icon-btn" data-act="close" aria-label="Cerrar"><svg class="ico" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></header>
            <div class="qe-body">
                <div class="qe-main">
                    <section class="qe-sec"><header><h3>Cliente</h3></header><div class="qe-grid">
                        <label class="full">Cliente *<input data-f="clienteNombre" value="${esc(f().clienteNombre)}" list="dl-qclients" required autocomplete="off"></label>
                        <datalist id="dl-qclients">${companies.map((c) => `<option value="${esc(c.name)}">`).join('')}</datalist>
                        ${field('Nombre de la opción', 'nombreOpcion', 'placeholder="Opción PTZ"')}
                        <label>Estado<select data-f="estado">${Object.entries(ESTADOS).filter(([k]) => k !== 'VENCIDA').map(([k, l]) => `<option value="${k}" ${k === f().estado ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
                        ${field('Emisión', 'emision', 'type="date"')}
                        ${field('Validez (días)', 'validezDias', 'type="number" inputmode="numeric" min="1"')}
                    </div></section>
                    ${itemsSection('INICIAL', 'Equipos e instalación')}
                    ${itemsSection('MENSUAL', 'Abonos mensuales')}
                    <section class="qe-sec"><header><h3>Monitoreo</h3><span class="qe-total" data-out="tot-mon"></span></header>
                        <p class="muted qe-hint" data-out="mon-hint"></p>
                        <div id="qe-mon">${monRows()}</div>
                        <div class="qe-add"><button type="button" class="btn" data-act="add-line" ${f().monitoreoLineas.length >= COMBOS.length ? 'disabled' : ''}>+ Línea de cámaras</button></div>
                        <div class="qe-grid qe-alarm">
                            ${field('Paneles de alarma', 'alarmaPaneles', 'type="number" inputmode="numeric" min="0"')}
                            ${field('USD por panel', 'alarmaPrecio', 'type="number" inputmode="decimal" min="0" step="0.01"')}
                        </div>
                    </section>
                    <details class="qe-sec qe-more"><summary><h3>Textos y condiciones del PDF</h3></summary><div class="qe-grid">
                        <label class="full">Aclaración sobre instalación <button type="button" class="btn link" data-act="std-text">Usar texto estándar</button><textarea data-f="aclaracionInstalacion" rows="2">${esc(f().aclaracionInstalacion || '')}</textarea></label>
                        ${field('Comodato mínimo (años)', 'comodatoAnios', 'type="number" inputmode="numeric" min="1"')}
                        <label>Cuotas (vacío = sin cuotas)<input data-f="cuotas" type="number" inputmode="numeric" min="2" max="60" value="${esc(f().cuotas ?? '')}"></label>
                        ${field('Dólar de referencia', 'cuotasDolarRef')}
                        ${field('Procedencia', 'procedencia')}
                        ${field('Proveedor', 'proveedor')}
                        <label class="full">Observaciones (salen en el PDF)<textarea data-f="notas" rows="3">${esc(f().notas || '')}</textarea></label>
                        <label class="full">Notas internas (no salen en el PDF)<textarea data-f="notasInternas" rows="2">${esc(f().notasInternas || '')}</textarea></label>
                        <div class="full checks">${check('Mostrar precios unitarios', 'mostrarPrecios')}${check('Inicial con IVA incluido', 'ivaInicialIncluido')}${check('Mensual con IVA incluido', 'ivaMensualIncluido')}</div>
                    </div></details>
                </div>
                <aside class="qe-side">
                    <section class="qe-sec"><header><h3>Ganancia</h3><span class="muted">no sale en el PDF</span></header>
                        <label>Margen global %<input data-f="margenGlobal" type="number" inputmode="decimal" step="0.5" value="${esc(f().margenGlobal)}"></label>
                        <button type="button" class="btn link" data-act="apply-margin">Aplicar a todos los ítems</button>
                        <div data-out="summary"></div>
                    </section>
                    <div class="qe-warn" data-out="warn" role="status"></div>
                    ${ed.id ? `<div class="qe-side-actions"><button type="button" class="btn" data-act="dup-option">Duplicar como otra opción</button><button type="button" class="btn danger-ghost" data-act="delete">Borrar cotización</button></div>` : ''}
                </aside>
            </div>
            <footer class="qe-foot">
                <div class="qe-foot-tot"><span>Inicial <b data-out="foot-ini"></b></span><span>Mensual <b data-out="foot-men"></b></span></div>
                <div class="qe-foot-btns"><button type="button" class="btn" data-act="pdf">PDF</button><button type="button" class="btn primary" data-act="save">Guardar</button></div>
            </footer>
        </div>`;
        paint();
    };

    const paint = () => {
        const c = calcular(f());
        const out = (k, v) => { const el = d.querySelector(`[data-out="${k}"]`); if (el) el.innerHTML = v; };
        c.lineas.forEach((l, i) => { out(`unit-${i}`, usd(l.precioUnit)); out(`sub-${i}`, l.comodato ? `<s>${usd(l.subtotal)}</s>` : usd(l.subtotal)); });
        f().monitoreoLineas.forEach((l, i) => out(`lin-${i}`, usd((Number(l.cantidad) || 0) * (Number(l.precio) || 0))));
        out('tot-INICIAL', usd(c.inicial.venta));
        out('tot-MENSUAL', usd(c.mensual.venta - c.monitoreoTotal - c.alarmaTotal));
        out('tot-mon', usd(c.monitoreoTotal + c.alarmaTotal) + ' por mes');
        out('mon-hint', c.camaras ? `${c.monitoreoCamaras} de ${c.camaras} cámaras con monitoreo` : 'Una línea por grupo de cámaras con la misma modalidad (ej. 12 a 24 hs y 8 a 12 hs).');
        out('foot-ini', usd(c.inicial.venta));
        out('foot-men', usd(c.mensual.venta));
        const res = (t, r) => { const g = r.venta - r.costo; return `<dl class="qe-res"><dt>${t}</dt><dd></dd><dt>Costo</dt><dd>${usd(r.costo)}</dd><dt>Venta</dt><dd><b>${usd(r.venta)}</b></dd><dt>Ganancia</dt><dd class="${g < 0 ? 'neg' : 'pos'}">${usd(g)}</dd><dt>Margen real</dt><dd>${r.venta ? ((g / r.venta) * 100).toFixed(1) : '0'}%</dd></dl>`; };
        out('summary', res('Inicial', c.inicial) + res('Mensual', c.mensual)
            + (c.comodatoCosto ? `<p class="muted qe-hint">Comodato: ${usd(c.comodatoCosto)} de costo propio${c.mensual.venta ? `, se recupera en ~${Math.ceil(c.comodatoCosto / c.mensual.venta)} meses de abono` : ''}.</p>` : ''));
        const byId = new Map(productos.map((p) => [p.id, p]));
        const warns = [
            ...c.lineas.filter((l) => !l.comodato && l.margen <= 0).map((l) => `"${l.descripcion || 'Sin descripción'}" tiene margen ${l.margen}%`),
            ...c.lineas.filter((l) => !Number(l.precioLista)).map((l) => `"${l.descripcion || 'Sin descripción'}" no tiene precio de lista`),
            ...f().items.flatMap((it) => {
                const p = it.productoId && byId.get(it.productoId);
                if (!p) return [];
                const days = Math.floor((Date.now() - new Date(p.precioActualizadoAt).getTime()) / 86400000);
                return [...(days > 60 ? [`Precio de "${p.nombre}" sin actualizar hace ${days} días`] : []),
                    ...(Number(p.precioLista) !== Number(it.precioLista) ? [`"${p.nombre}" cambió en el catálogo: ${usd(Number(p.precioLista))}`] : [])];
            }),
            ...(f().monitoreoLineas.length && c.camaras && c.monitoreoCamaras !== c.camaras ? [`Monitoreo para ${c.monitoreoCamaras} cámaras, pero hay ${c.camaras} cargadas`] : []),
            ...(f().monitoreoLineas.some((l) => !(Number(l.precio) > 0)) ? ['Hay una línea de monitoreo sin precio'] : [])
        ];
        out('warn', warns.length ? `<b>Revisar</b><ul>${warns.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : '');
        d.querySelector('.qe-warn').hidden = !warns.length;
    };
    const rerenderKeepScroll = () => { const body = d.querySelector('.qe-body'); const top = body?.scrollTop; render(); if (body) d.querySelector('.qe-body').scrollTop = top; };

    const readValue = (el) => (el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value);
    const onEdit = (e) => {
        const el = e.target;
        if (el.dataset.f) {
            const v = readValue(el);
            f()[el.dataset.f] = el.dataset.f === 'cuotas' ? (v === '' ? null : v) : v;
            if (el.dataset.f === 'alarmaPaneles' && v > 0 && !Number(f().alarmaPrecio)) { f().alarmaPrecio = tarifa('ALARMA', false); d.querySelector('[data-f="alarmaPrecio"]').value = f().alarmaPrecio; }
        } else if (el.dataset.i) {
            f().items[el.dataset.i][el.dataset.k] = el.dataset.k === 'margen' && el.value === '' ? null : readValue(el);
        } else if (el.dataset.l) {
            const l = f().monitoreoLineas[el.dataset.l];
            if (el.dataset.k === 'modalidad' || el.dataset.k === 'analitica') {
                l[el.dataset.k] = el.dataset.k === 'analitica' ? el.value === 'true' : el.value;
                l.precio = tarifa(l.modalidad, l.analitica);
                return rerenderKeepScroll();
            }
            l[el.dataset.k] = readValue(el);
        } else return;
        paint();
    };
    d.oninput = onEdit;
    d.onchange = (e) => {
        const pick = e.target.closest('[data-pick]');
        if (pick) {
            const p = productos.find((x) => x.activo && x.tipo === pick.dataset.pick && x.nombre === pick.value);
            if (!p) return;
            f().items.push({ productoId: p.id, descripcion: p.nombre, cantidad: 1, unidad: p.unidad, tipo: p.tipo, precioLista: Number(p.precioLista), margen: Number(p.margen), esCamara: p.esCamara, comodato: false });
            return rerenderKeepScroll();
        }
        onEdit(e);
    };

    const save = async () => {
        const v = f();
        if (!v.clienteNombre.trim()) throw new Error('Falta el cliente');
        if (v.items.some((it) => !String(it.descripcion).trim())) throw new Error('Hay ítems sin descripción');
        const keys = v.monitoreoLineas.map((l) => `${l.modalidad}|${l.analitica}`);
        if (new Set(keys).size !== keys.length) throw new Error('Hay dos líneas de monitoreo con la misma modalidad y analítica: unilas en una');
        if (v.monitoreoLineas.some((l) => !(Number(l.cantidad) >= 1))) throw new Error('Hay una línea de monitoreo sin cámaras');
        const btn = d.querySelector('[data-act="save"]');
        btn.disabled = true; btn.textContent = 'Guardando…';
        try {
            const saved = ed.id ? await api('PATCH', `/api/cotizador/cotizaciones/${ed.id}`, quotePayload(v))
                : await api('POST', '/api/cotizador/cotizaciones', quotePayload(v));
            const isNew = !ed.id;
            Object.assign(ed, { id: saved.id, numero: saved.numero });
            if (isNew && ed.dealId) await api('PUT', `/api/deals/${ed.dealId}`, { quote_id: saved.id });
            toast(`Cotización ${quoteLabel(saved.id, saved.numero)} guardada`);
            if (isNew) rerenderKeepScroll();
            return saved;
        } finally {
            const b = d.querySelector('[data-act="save"]');
            if (b) { b.disabled = false; b.textContent = 'Guardar'; }
        }
    };

    d.onclick = guard(async (e) => {
        const b = e.target.closest('[data-act],[data-add-free],[data-del-item],[data-del-line]');
        if (!b) return;
        if (b.dataset.addFree) { f().items.push({ productoId: null, descripcion: '', cantidad: 1, unidad: '', tipo: b.dataset.addFree, precioLista: 0, margen: null, comodato: false, esCamara: false }); rerenderKeepScroll(); d.querySelector(`#qe-items-${b.dataset.addFree} .qi:last-child input`)?.focus(); return; }
        if (b.dataset.delItem) { f().items.splice(Number(b.dataset.delItem), 1); return rerenderKeepScroll(); }
        if (b.dataset.delLine) { f().monitoreoLineas.splice(Number(b.dataset.delLine), 1); return rerenderKeepScroll(); }
        switch (b.dataset.act) {
            case 'close': d.close(); break;
            case 'std-text': f().aclaracionInstalacion = ACLARACION; d.querySelector('[data-f="aclaracionInstalacion"]').value = ACLARACION; break;
            case 'apply-margin': f().items.forEach((it) => { it.margen = null; }); rerenderKeepScroll(); break;
            case 'add-line': {
                const used = new Set(f().monitoreoLineas.map((l) => `${l.modalidad}|${l.analitica}`));
                const free = COMBOS.find((c) => !used.has(`${c.modalidad}|${c.analitica}`));
                if (!free) break;
                const c = calcular(f());
                f().monitoreoLineas.push({ ...free, cantidad: Math.max(c.camaras - c.monitoreoCamaras, 0) || 1, precio: tarifa(free.modalidad, free.analitica) });
                rerenderKeepScroll(); break;
            }
            case 'save': await save(); break;
            case 'pdf': { const saved = await save(); await downloadQuotePdf(saved); break; }
            case 'dup-option': {
                const copy = await api('POST', `/api/cotizador/cotizaciones/${ed.id}/duplicar?opcion=true`);
                toast(`Opción creada: ${quoteLabel(copy.id, copy.numero)}`);
                await openQuote(copy.id); break;
            }
            case 'delete':
                if (await confirmBox(`¿Borrar la cotización ${quoteLabel(ed.id, ed.numero)}?${isRrhhQuote(ed.id) ? ' También desaparece de RRHH.' : ''}`)) {
                    await api('DELETE', `/api/cotizador/cotizaciones/${ed.id}`); d.close(); toast('Cotización borrada');
                }
                break;
        }
    });
    d.onclose = () => { if (['quotes', 'pipeline'].includes(state.view)) refresh(); };
    render();
    if (!d.open) d.showModal();
}

// PDF: se baja como archivo (en el teléfono, abrir una pestaña después de esperar al servidor lo bloquea el navegador)
async function downloadQuotePdf(c) {
    const last = localStorage.getItem('cotizador.dolar') || '';
    const v = await formBox(`PDF de la cotización ${quoteLabel(c.id, c.numero)}`, [
        { name: 'moneda', label: 'Moneda', type: 'select', options: [['USD', 'Dólares'], ['ARS', 'Pesos']] },
        { name: 'dolar', label: 'Dólar (solo para pesos)', type: 'number' }
    ], { moneda: 'USD', dolar: last });
    if (!v) return;
    if (v.moneda === 'ARS' && !(Number(v.dolar) > 0)) throw new Error('Para el PDF en pesos indicá el valor del dólar');
    if (v.dolar) localStorage.setItem('cotizador.dolar', v.dolar);
    const qs = new URLSearchParams({ moneda: v.moneda, ...(v.moneda === 'ARS' ? { dolar: v.dolar } : {}) });
    const res = await fetch(`/api/cotizador/cotizaciones/${c.id}/pdf?${qs}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `No se pudo generar el PDF (error ${res.status})`);
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: `Cotizacion ${quoteNo(c.numero)} ${c.clienteNombre}.pdf` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---------- arranque ----------
(async () => {
    try {
        const s = await api('GET', '/api/session');
        s.user ? enterApp(s.user, s.role, s.name, s.cotizador) : showLogin();
    } catch { showLogin(); }
})();
