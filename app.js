'use strict';
const $ = (s, el = document) => el.querySelector(s);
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
            const extra = f.type === 'number' ? 'step="any" min="0"' : '';
            const list = f.list ? `list="dl-${f.name}"` : '';
            const dl = f.list ? `<datalist id="dl-${f.name}">${f.list.map((o) => `<option value="${esc(o)}">`).join('')}</datalist>` : '';
            return `<input name="${f.name}" type="${f.type || 'text'}" value="${esc(v)}" ${req} ${extra} ${list} autocomplete="off">${dl}`;
        };
        d.innerHTML = `<form method="dialog"><h3>${esc(title)}</h3>
            <div class="grid2">${fields.map((f) => `<label style="${f.full || f.type === 'textarea' ? 'grid-column:1/-1' : ''}">${esc(f.label)}${f.required ? ' *' : ''}${input(f)}</label>`).join('')}</div>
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
async function enterApp(user, role, name) {
    state.user = user; state.role = role;
    if (name) state.names[user] = name;
    $('#login-view').hidden = true; $('#app').hidden = false;
    await loadNames().catch(() => {});
    const display = who(user);
    const initials = display.split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || display.slice(0, 2);
    $('#whoami').innerHTML = `<span class="avatar" aria-hidden="true">${esc(initials)}</span><span class="who"><b>${esc(display)}</b><small>${esc(ROLE_LABELS[role] || role)}</small></span>`;
    $('#nav-users').hidden = !isAdmin();
    go(state.view);
}

$('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
        const r = await api('POST', '/api/login', { username: fd.get('username'), password: fd.get('password') });
        $('#login-error').textContent = ''; e.target.reset();
        enterApp(r.user, r.role, r.name);
    } catch (err) { $('#login-error').textContent = err.message; }
});
$('#btn-logout').onclick = async () => { await api('POST', '/api/logout').catch(() => {}); showLogin(); };
// ---------- navegación ----------
const loaders = { dashboard: loadDashboard, pipeline: loadPipeline, companies: loadCompanies, tasks: loadTasks, users: loadUsers };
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
async function loadPipeline() {
    const [s, allDeals, sellers] = await Promise.all([api('GET', '/api/summary'), api('GET', '/api/deals'), loadNames()]);
    const filter = $('#deal-seller-filter');
    const wanted = filter.value;
    filter.innerHTML = '<option value="">Todos</option><option value="__none">Sin asignar</option>'
        + sellers.map((u) => `<option value="${esc(u.username)}">${esc(u.name || u.username)}</option>`).join('');
    filter.value = [...filter.options].some((o) => o.value === wanted) ? wanted : '';
    const deals = allDeals.filter((d) => !filter.value || (filter.value === '__none' ? !d.seller : d.seller === filter.value));
    $('#summary').innerHTML = [
        ['Prospectos', s.prospectos], ['Clientes', s.clientes], ['Negocios abiertos', s.negociosAbiertos],
        ['Monto en juego', money(s.montoAbierto)], ['Abono mensual activo', money(s.abonoMensual)], ['Tareas vencidas', s.tareasVencidas, s.tareasVencidas > 0]
    ].map(([k, v, alert]) => `<div class="card ${alert ? 'alert' : ''}"><span class="muted">${k}</span><b>${esc(v)}</b></div>`).join('');

    $('#board').innerHTML = Object.entries(STAGES).map(([key, label]) => {
        const col = deals.filter((d) => d.stage === key);
        return `<div class="column col-${key}"><h3><span>${label}</span><span>${col.length}</span></h3>${col.map((d) => `
            <div class="deal">
                <span class="co" data-company="${d.company_id}">${esc(d.companyName)}</span>
                <span>${esc(d.title)}</span>
                <small class="muted">${esc([d.service_type, d.amount != null ? money(d.amount) : '', d.expected_close ? 'cierre ' + d.expected_close : ''].filter(Boolean).join(' · ') || '—')}</small>
                <small class="muted">Vendedor: ${esc(who(d.seller) || 'sin asignar')}</small>
                <select data-deal="${d.id}" aria-label="Etapa">${Object.entries(STAGES).map(([k, l]) => `<option value="${k}" ${k === d.stage ? 'selected' : ''}>${l}</option>`).join('')}</select>
            </div>`).join('') || '<div class="empty">—</div>'}</div>`;
    }).join('');
}
$('#deal-seller-filter').addEventListener('change', guard(loadPipeline));
$('#board').addEventListener('change', guard(async (e) => {
    const sel = e.target.closest('select[data-deal]');
    if (!sel) return;
    await api('PUT', `/api/deals/${sel.dataset.deal}`, { stage: sel.value });
    if (sel.value === 'ganado' && await confirmBox('Negocio ganado: ¿marcar la empresa como cliente?')) {
        const deal = (await api('GET', '/api/deals')).find((d) => String(d.id) === sel.dataset.deal);
        if (deal) await api('PUT', `/api/companies/${deal.company_id}`, { type: 'cliente' });
    }
    refresh();
}));
$('#board').addEventListener('click', (e) => { const c = e.target.closest('[data-company]'); if (c) guard(openCompany)(c.dataset.company); });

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
        { name: 'username', label: 'Usuario', required: true },
        { name: 'role', label: 'Rol', type: 'select', options: [['vendedor', 'Vendedor'], ['soporte', 'Soporte'], ['admin', 'Admin']] },
        { name: 'password', label: 'Contraseña (mín. 8)', type: 'password', required: true, full: true }
    ], { role: 'vendedor' });
    if (!v) return;
    await api('POST', '/api/users', v); toast('Usuario creado'); refresh();
});

// ---------- reportes (dashboard) ----------
const SERIES = { a: '#7fa6d6', b: '#f3d042' }; // azul y amarillo SISIN: distinguibles entre sí y con contraste sobre el marino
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

// Columnas agrupadas por mes. series: [{ key, label, color }]
function columnChart(data, series, { withYear }) {
    const W = 560, H = 230, L = 34, R = 8, T = 10, B = 28;
    const pw = W - L - R, ph = H - T - B, n = data.length;
    const { top, ticks } = niceScale(Math.max(1, ...data.flatMap((d) => series.map((s) => d[s.key]))));
    const y = (v) => T + ph - (v / top) * ph;
    const group = pw / n, bw = Math.min(series.length === 1 ? 28 : 15, (group * 0.7) / series.length);
    let out = `<svg viewBox="0 0 ${W} ${H}" role="img">`;
    for (let i = 0; i <= ticks; i++) {
        const v = (top / ticks) * i;
        out += `<line class="gridline" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${num(Math.round(v))}</text>`;
    }
    data.forEach((d, i) => {
        const cx = L + group * i + group / 2, span = bw * series.length + 2 * (series.length - 1);
        let x = cx - span / 2;
        const rows = series.map((s) => ({ label: s.label, value: num(d[s.key]), color: s.color }));
        out += `<g><rect class="hit" x="${L + group * i}" y="${T}" width="${group}" height="${ph}" fill="transparent" ${rowsAttr(monthLabel(d.month, true), rows)}/>`;
        series.forEach((s) => {
            const h = (d[s.key] / top) * ph;
            if (h > 0) out += `<path class="mark" d="${barPath(x, y(d[s.key]), bw, h, 3)}" fill="${s.color}"/>`;
            x += bw + 2;
        });
        out += `<text x="${cx}" y="${H - 8}" text-anchor="middle">${esc(monthLabel(d.month, withYear && (i === 0 || d.month.endsWith('-01'))))}</text></g>`;
    });
    return out + '</svg>';
}

// Barras horizontales ordenadas, un solo color. rows: [{ label, value, text, tip: [{label,value}] }]
function hbarChart(rows, color = SERIES.a) {
    const W = 560, LBL = 150, VAL = 110, RH = 30, H = rows.length * RH + 4;
    const max = Math.max(1, ...rows.map((r) => r.value)), bwMax = W - LBL - VAL;
    let out = `<svg viewBox="0 0 ${W} ${H}" role="img">`;
    rows.forEach((r, i) => {
        const yy = i * RH + 4, w = (r.value / max) * bwMax, name = r.label.length > 24 ? r.label.slice(0, 23) + '…' : r.label;
        out += `<g><rect class="hit" x="0" y="${yy - 2}" width="${W}" height="${RH - 2}" fill="transparent" ${rowsAttr(r.label, r.tip)}/>`;
        out += `<text x="${LBL - 8}" y="${yy + 14}" text-anchor="end">${esc(name)}</text>`;
        if (w > 0) out += `<rect class="mark" x="${LBL}" y="${yy + 3}" width="${Math.max(w, 3)}" height="16" rx="3" fill="${color}"/>`;
        out += `<text class="val" x="${LBL + Math.max(w, 3) + 6}" y="${yy + 15}">${esc(r.text)}</text></g>`;
    });
    return out + '</svg>';
}

const tableView = (headers, rows) => `<details class="tbl"><summary>Ver como tabla</summary><div class="table-wrap"><table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
const card = (title, sub, body, wide) => `<div class="chart-card ${wide ? 'wide' : ''}"><h3>${esc(title)}</h3><div class="sub">${esc(sub)}</div>${body}</div>`;
const noData = '<div class="empty">Todavía no hay datos para este período</div>';

// Metas del mes: monto ganado por vendedor contra su meta (la edita solo el admin)
function goalsCard(g) {
    const admin = isAdmin();
    const body = g.rows.length ? g.rows.map((row) => {
        const pct = row.target ? Math.round((row.achieved / row.target) * 100) : null;
        const fill = row.target ? Math.min(100, (row.achieved / row.target) * 100) : 0;
        const deals = `${row.deals} negocio${row.deals === 1 ? '' : 's'}`;
        return `<div class="goal"><div class="goal-head"><span>${esc(who(row.owner))}</span><span class="val">${pct == null ? 'Sin meta' : pct + '%'}</span></div>`
            + (row.target ? `<div class="track" role="progressbar" aria-label="Avance de ${esc(who(row.owner))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(pct, 100)}"><div class="fill" style="width:${fill}%"></div></div>` : '')
            + `<small>${money(row.achieved)}${row.target ? ' de ' + money(row.target) : ' ganados'} · ${deals}</small></div>`;
    }).join('') + tableView(['Responsable', 'Ganado', 'Meta', 'Avance'], g.rows.map((x) => [who(x.owner), money(x.achieved), x.target ? money(x.target) : '—', x.target ? Math.round((x.achieved / x.target) * 100) + '%' : '—']))
        : `<div class="empty">Nadie tiene meta cargada todavía${admin ? '. Usá "Editar metas".' : '.'}</div>`;
    return `<div class="chart-card"><div class="card-head"><div><h3>Metas de ${esc(monthLabel(g.month, true))}</h3><div class="sub">Monto ganado en el mes contra la meta de cada vendedor</div></div>`
        + `${admin ? '<button class="btn small" data-act="edit-goals">Editar metas</button>' : ''}</div>${body}</div>`;
}
$('#dash-grid').addEventListener('click', guard(async (e) => {
    if (!e.target.closest('[data-act="edit-goals"]')) return;
    const { month, users } = state.report.goals;
    const v = await formBox(`Metas de ${monthLabel(month, true)} (monto ganado, en $)`,
        users.map((u) => ({ name: 'g:' + u.username, label: u.username, type: 'number' })),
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
    const tile = (label, value, sub, alert) => `<div class="card ${alert ? 'alert' : ''}"><span class="muted">${esc(label)}</span><b>${esc(value)}</b><small>${esc(sub || ' ')}</small></div>`;
    $('#dash-kpis').innerHTML = [
        tile('Clientes', num(k.clientes), `${num(k.prospectos)} prospectos`),
        tile('Abono mensual', money(k.abonoMensual), `${num(k.serviciosActivos)} servicios activos`),
        tile('Conversión', k.conversion == null ? '—' : Math.round(k.conversion * 100) + '%', `${k.won} ganados · ${k.lost} perdidos (${per})`),
        tile('Ticket promedio', k.won ? money(k.avgTicket) : '—', `por negocio ganado (${per})`),
        tile('Monto ganado', money(k.wonAmount), per),
        tile('Tareas vencidas', num(k.tareasVencidas), k.tareasVencidas ? 'Revisá la sección Tareas' : 'Todo al día', k.tareasVencidas > 0)
    ].join('');

    state.report = r;
    const cards = [];
    cards.push(goalsCard(r.goals));
    const wl = r.monthly, wlTotal = wl.reduce((a, m) => a + m.ganados + m.perdidos, 0);
    cards.push(card('Negocios ganados vs perdidos', `Por mes de cierre, ${per}`,
        wlTotal ? `<div class="legend"><span><i style="background:${SERIES.b}"></i>Ganados</span><span><i style="background:${SERIES.a}"></i>Perdidos</span></div>`
            + columnChart(wl, [{ key: 'ganados', label: 'Ganados', color: SERIES.b }, { key: 'perdidos', label: 'Perdidos', color: SERIES.a }], { withYear: true })
            + tableView(['Mes', 'Ganados', 'Perdidos'], wl.map((m) => [monthLabel(m.month, true), m.ganados, m.perdidos])) : noData));

    const altasTotal = wl.reduce((a, m) => a + m.altas, 0);
    cards.push(card('Altas de empresas por mes', `Prospectos y clientes cargados, ${per}`,
        altasTotal ? columnChart(wl, [{ key: 'altas', label: 'Altas', color: SERIES.a }], { withYear: true })
            + tableView(['Mes', 'Altas'], wl.map((m) => [monthLabel(m.month, true), m.altas])) : noData));

    const LABELS = { nuevo: 'Nuevo', contactado: 'Contactado', relevamiento: 'Relevamiento', presupuesto: 'Presupuesto' };
    const fTotal = r.funnel.reduce((a, f) => a + f.n, 0);
    cards.push(card('Embudo de ventas hoy', 'Negocios abiertos por etapa',
        fTotal ? hbarChart(r.funnel.map((f) => ({ label: LABELS[f.stage], value: f.n, text: `${f.n} · ${money(f.amount)}`, tip: [{ label: 'Negocios', value: num(f.n) }, { label: 'Monto', value: money(f.amount) }] })))
            + tableView(['Etapa', 'Negocios', 'Monto'], r.funnel.map((f) => [LABELS[f.stage], f.n, money(f.amount)])) : noData));

    cards.push(card('Abono mensual por servicio', 'Servicios activos, ordenados por abono',
        r.services.length ? hbarChart(r.services.map((s) => ({ label: s.type, value: s.fee, text: `${money(s.fee)} · ${s.n}`, tip: [{ label: 'Abono mensual', value: money(s.fee) }, { label: 'Servicios activos', value: num(s.n) }] })))
            + tableView(['Servicio', 'Abono mensual', 'Servicios'], r.services.map((s) => [s.type, money(s.fee), s.n])) : noData));

    cards.push(card('Origen de las altas', `De dónde llegan los contactos, ${per}`,
        r.sources.length ? hbarChart(r.sources.map((s) => ({ label: s.source, value: s.n, text: num(s.n), tip: [{ label: 'Empresas', value: num(s.n) }] })))
            + tableView(['Origen', 'Empresas'], r.sources.map((s) => [s.source, s.n])) : noData));

    cards.push(card('Por responsable', `Empresas cargadas por cada usuario; negocios según el vendedor asignado (${per})`,
        r.owners.length ? `<div class="table-wrap"><table><thead><tr><th>Responsable</th><th>Empresas</th><th>Negocios abiertos</th><th>Monto abierto</th><th>Ganados</th></tr></thead><tbody>${
            r.owners.map((o) => `<tr><td>${esc(who(o.owner))}</td><td>${o.companies}</td><td>${o.openDeals}</td><td>${money(o.openAmount)}</td><td>${o.won}</td></tr>`).join('')}</tbody></table></div>` : noData, true));

    $('#dash-grid').innerHTML = cards.join('');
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

// ---------- arranque ----------
(async () => {
    try {
        const s = await api('GET', '/api/session');
        s.user ? enterApp(s.user, s.role, s.name) : showLogin();
    } catch { showLogin(); }
})();
