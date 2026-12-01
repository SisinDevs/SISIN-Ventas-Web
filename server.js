const express = require('express');
const session = require('express-session');
const MySQLStoreFactory = require('express-mysql-session');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const users = require('./lib/users');
const store = require('./lib/store');
const { migrate, pool } = require('./lib/db');

const app = express();
app.set('trust proxy', 1); // detrás del proxy de Dokploy
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
    next();
});

// Igual que el VMS: secreto persistido en disco si no viene por env, sesiones en MySQL
const SESSION_SECRET_PATH = path.join(__dirname, 'storage', '.session-secret');
function loadOrCreateSessionSecret() {
    if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
    try {
        return fs.readFileSync(SESSION_SECRET_PATH, 'utf8').trim();
    } catch {
        const secret = crypto.randomBytes(32).toString('hex');
        fs.mkdirSync(path.dirname(SESSION_SECRET_PATH), { recursive: true });
        fs.writeFileSync(SESSION_SECRET_PATH, secret, { mode: 0o600 });
        return secret;
    }
}
const COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MySQLStore = MySQLStoreFactory(session);
app.use(session({
    store: new MySQLStore({ expiration: COOKIE_MAX_AGE_MS }, pool),
    secret: loadOrCreateSessionSecret(),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.COOKIE_SECURE === 'true', maxAge: COOKIE_MAX_AGE_MS }
}));

function requireAuth(req, res, next) {
    if (req.session.user) return next();
    res.status(401).json({ error: 'no autenticado' });
}
function requireAdmin(req, res, next) {
    if (!req.session.user) return res.status(401).json({ error: 'no autenticado' });
    if (req.session.role !== 'admin') return res.status(403).json({ error: 'requiere rol admin' });
    next();
}
const asyncRoute = (handler) => (req, res, next) => handler(req, res, next).catch(next);

app.use(express.static(path.join(__dirname, 'public')));

// --- auth (con freno de fuerza bruta: 8 fallos por IP cada 15 min) ---
const failures = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 8;
setInterval(() => { const now = Date.now(); for (const [ip, f] of failures) if (now - f.first > WINDOW_MS) failures.delete(ip); }, WINDOW_MS).unref();

app.post('/api/login', asyncRoute(async (req, res) => {
    const f = failures.get(req.ip);
    if (f && Date.now() - f.first < WINDOW_MS && f.count >= MAX_FAILS) {
        return res.status(429).json({ error: 'demasiados intentos, probá en unos minutos' });
    }
    const { username, password } = req.body || {};
    const result = username && password ? await users.login(String(username), String(password)) : null;
    if (!result) {
        const cur = f && Date.now() - f.first < WINDOW_MS ? f : { first: Date.now(), count: 0 };
        cur.count++;
        failures.set(req.ip, cur);
        return res.status(401).json({ error: 'usuario o contraseña incorrectos' });
    }
    failures.delete(req.ip);
    req.session.regenerate((err) => {
        if (err) return res.status(500).json({ error: 'error de sesión' });
        req.session.user = result.username;
        req.session.role = result.role;
        res.json({ ok: true, user: result.username, role: result.role });
    });
}));

app.post('/api/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));
app.get('/api/session', (req, res) => res.json({ user: req.session.user || null, role: req.session.role || null }));

app.post('/api/account/password', requireAuth, asyncRoute(async (req, res) => {
    const { current, next } = req.body || {};
    await users.changePassword(req.session.user, String(current || ''), String(next || ''));
    res.json({ ok: true });
}));

// --- usuarios (admin) ---
app.get('/api/users', requireAdmin, asyncRoute(async (req, res) => res.json(await users.list())));
app.post('/api/users', requireAdmin, asyncRoute(async (req, res) => {
    const { username, password, role } = req.body || {};
    await users.create(String(username || ''), String(password || ''), role || 'vendedor');
    res.status(201).json({ ok: true });
}));
app.delete('/api/users/:username', requireAdmin, asyncRoute(async (req, res) => {
    if (req.params.username === req.session.user) return res.status(400).json({ error: 'no podés borrarte a vos mismo' });
    await users.remove(req.params.username);
    res.json({ ok: true });
}));

// --- datos ---
app.get('/api/sellers', requireAuth, asyncRoute(async (req, res) => res.json((await users.list()).map((u) => u.username))));
app.get('/api/meta', requireAuth, (req, res) => res.json(store.ENUMS));
app.get('/api/summary', requireAuth, asyncRoute(async (req, res) => res.json(await store.summary())));

app.put('/api/goals', requireAdmin, asyncRoute(async (req, res) => {
    const { username, month, amount } = req.body || {};
    await store.setGoal(String(username || ''), String(month || ''), amount);
    res.json({ ok: true });
}));

app.get('/api/reports', requireAuth, asyncRoute(async (req, res) => res.json(await store.reports(Number(req.query.months)))));

// Exportación de empresas a CSV (abre bien en Excel: BOM + ';' como separador regional).
// Las celdas que empiezan con = + - @ se prefijan con ' para que Excel no las ejecute como fórmula.
app.get('/api/export/companies.csv', requireAuth, asyncRoute(async (req, res) => {
    const rows = await store.listCompanies({ q: '', type: req.query.type, limit: 100000 });
    const cell = (v) => {
        let s = v == null ? '' : String(v);
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
        return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const head = ['Nombre', 'Tipo', 'CUIT', 'Domicilio', 'Localidad', 'Teléfono', 'Email', 'Origen', 'Responsable', 'Negocios abiertos', 'Abono mensual activo', 'Alta'];
    const lines = rows.map((c) => [c.name, c.type, c.cuit, c.address, c.city, c.phone, c.email, c.source, c.owner, c.openDeals, c.monthlyFee, String(c.created_at).slice(0, 10)].map(cell).join(';'));
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="sisin-crm-empresas-${new Date().toLocaleDateString('sv')}.csv"` });
    res.send('﻿' + [head.join(';'), ...lines].join('\r\n'));
}));

app.get('/api/companies', requireAuth, asyncRoute(async (req, res) =>
    res.json(await store.listCompanies({ q: String(req.query.q || '').trim(), type: req.query.type }))));
app.get('/api/companies/:id', requireAuth, asyncRoute(async (req, res) => {
    const detail = await store.companyDetail(req.params.id);
    detail ? res.json(detail) : res.status(404).json({ error: 'no encontrada' });
}));
app.get('/api/deals', requireAuth, asyncRoute(async (req, res) => res.json(await store.listDeals())));
app.get('/api/activities/pending', requireAuth, asyncRoute(async (req, res) => res.json(await store.listPendingActivities())));

// CRUD genérico por recurso: POST /api/<recurso>, PUT/DELETE /api/<recurso>/:id
for (const name of Object.keys(store.RESOURCES)) {
    app.post(`/api/${name}`, requireAuth, asyncRoute(async (req, res) => {
        // el responsable de una empresa y el vendedor de un negocio son, por defecto, quien lo carga
        const body = name === 'companies' ? { owner: req.session.user, ...(req.body || {}) }
            : name === 'deals' ? { seller: req.session.user, ...(req.body || {}) } : req.body || {};
        const extra = name === 'activities' ? { created_by: req.session.user } : {};
        res.status(201).json(await store.create(name, body, extra));
    }));
    app.put(`/api/${name}/:id`, requireAuth, asyncRoute(async (req, res) => {
        if (!await store.get(name, req.params.id)) return res.status(404).json({ error: 'no encontrado' });
        res.json(await store.update(name, req.params.id, req.body || {}));
    }));
    app.delete(`/api/${name}/:id`, requireAuth, asyncRoute(async (req, res) => {
        // borrar una empresa arrastra contactos, negocios, servicios y actividades: solo admin
        if (name === 'companies' && req.session.role !== 'admin') return res.status(403).json({ error: 'solo un admin puede borrar empresas' });
        res.json({ ok: await store.remove(name, req.params.id) });
    }));
}

app.use('/api', (req, res) => res.status(404).json({ error: 'ruta inexistente' }));
app.use((err, req, res, next) => {
    if (err.status) return res.status(err.status).json({ error: err.message });
    if (err.code === 'ER_NO_REFERENCED_ROW_2') return res.status(400).json({ error: 'la empresa indicada no existe' });
    console.error(err);
    res.status(500).json({ error: 'error interno' });
});

async function start() {
    await migrate();
    const generated = await users.ensureAdmin();
    if (generated) {
        console.log('==========================================');
        console.log('Admin creado. Usuario: admin');
        console.log('Password:', generated);
        console.log('Guardala, no se vuelve a mostrar.');
        console.log('==========================================');
    }
    const port = process.env.PORT || 8282;
    const server = app.listen(port, () => console.log(`SISIN CRM escuchando en http://127.0.0.1:${port}`));
    const shutdown = () => server.close(() => pool.end().finally(() => process.exit(0)));
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
}

if (require.main === module) start().catch((err) => { console.error('No se pudo iniciar:', err); process.exit(1); });

module.exports = { app, start };
