const { pool } = require('./db');

// Cada recurso declara sus campos editables (lista blanca) y su validación mínima.
const ENUMS = {
    companyType: ['prospecto', 'cliente', 'inactivo'],
    stage: ['nuevo', 'contactado', 'relevamiento', 'presupuesto', 'ganado', 'perdido'],
    serviceStatus: ['activo', 'suspendido', 'baja'],
    activityType: ['llamada', 'visita', 'mail', 'tarea', 'nota']
};

const RESOURCES = {
    companies: {
        table: 'companies',
        fields: ['name', 'type', 'cuit', 'address', 'city', 'phone', 'email', 'source', 'owner', 'notes'],
        required: ['name'],
        enums: { type: ENUMS.companyType }
    },
    contacts: {
        table: 'contacts',
        fields: ['company_id', 'name', 'role', 'phone', 'email', 'notes'],
        required: ['company_id', 'name']
    },
    deals: {
        table: 'deals',
        fields: ['company_id', 'title', 'stage', 'seller', 'service_type', 'amount', 'expected_close', 'notes'],
        required: ['company_id', 'title'],
        enums: { stage: ENUMS.stage }
    },
    services: {
        table: 'services',
        fields: ['company_id', 'type', 'description', 'monthly_fee', 'start_date', 'status'],
        required: ['company_id', 'type'],
        enums: { status: ENUMS.serviceStatus }
    },
    activities: {
        table: 'activities',
        fields: ['company_id', 'deal_id', 'type', 'title', 'due_date', 'done'],
        required: ['company_id', 'title'],
        enums: { type: ENUMS.activityType }
    }
};

const CLOSED = ['ganado', 'perdido'];

// el vendedor de un negocio tiene que ser un usuario existente (o ninguno)
async function assertSeller(resource, data) {
    if (resource !== 'deals' || data.seller == null) return;
    const [[u]] = await pool.query('SELECT username FROM users WHERE username = ?', [data.seller]);
    if (!u) throw Object.assign(new Error('el vendedor no existe'), { status: 400 });
}
const badRequest = (msg) => Object.assign(new Error(msg), { status: 400 });

function clean(res, body, { partial }) {
    const out = {};
    for (const f of res.fields) {
        if (!(f in body)) continue;
        let v = body[f];
        if (typeof v === 'string') v = v.trim();
        if (v === '' || v === undefined) v = null;
        if (f === 'done') v = v ? 1 : 0;
        if (res.enums?.[f] && v !== null && !res.enums[f].includes(v)) throw badRequest(`${f} inválido`);
        if (/_id$/.test(f) && v !== null && !Number.isInteger(Number(v))) throw badRequest(`${f} inválido`);
        if (/amount|fee/.test(f) && v !== null && !Number.isFinite(Number(v))) throw badRequest(`${f} inválido`);
        out[f] = v;
    }
    if (!partial) for (const f of res.required) if (out[f] == null) throw badRequest(`${f} es obligatorio`);
    for (const f of res.required) if (f in out && out[f] == null) throw badRequest(`${f} es obligatorio`);
    return out;
}

async function get(resource, id) {
    const [[row]] = await pool.query(`SELECT * FROM ${RESOURCES[resource].table} WHERE id = ?`, [id]);
    return row || null;
}

async function create(resource, body, extra = {}) {
    const res = RESOURCES[resource];
    const data = { ...clean(res, body, { partial: false }), ...extra };
    await assertSeller(resource, data);
    if (resource === 'deals' && CLOSED.includes(data.stage)) data.closed_at = new Date();
    const cols = Object.keys(data);
    const [r] = await pool.query(`INSERT INTO ${res.table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map((c) => data[c]));
    return get(resource, r.insertId);
}

async function update(resource, id, body) {
    const res = RESOURCES[resource];
    const data = clean(res, body, { partial: true });
    await assertSeller(resource, data);
    const cols = Object.keys(data);
    const sets = cols.map((c) => `${c} = ?`);
    const args = cols.map((c) => data[c]);
    // al pasar a ganado/perdido se fija la fecha de cierre (una sola vez); al reabrirlo se borra
    if (resource === 'deals' && 'stage' in data) {
        sets.push(`closed_at = IF(? IN ('ganado','perdido'), COALESCE(closed_at, NOW()), NULL)`);
        args.push(data.stage);
    }
    if (sets.length) await pool.query(`UPDATE ${res.table} SET ${sets.join(',')} WHERE id = ?`, [...args, id]);
    return get(resource, id);
}

async function remove(resource, id) {
    const [r] = await pool.query(`DELETE FROM ${RESOURCES[resource].table} WHERE id = ?`, [id]);
    return r.affectedRows > 0;
}

// --- consultas específicas ---
async function listCompanies({ q, type, limit = 500 }) {
    const where = [];
    const args = [];
    if (type && ENUMS.companyType.includes(type)) { where.push('c.type = ?'); args.push(type); }
    if (q) {
        where.push('(c.name LIKE ? OR c.cuit LIKE ? OR c.city LIKE ? OR c.email LIKE ? OR EXISTS (SELECT 1 FROM contacts k WHERE k.company_id = c.id AND (k.name LIKE ? OR k.phone LIKE ? OR k.email LIKE ?)))');
        const like = `%${q}%`;
        args.push(like, like, like, like, like, like, like);
    }
    const [rows] = await pool.query(
        `SELECT c.*,
            (SELECT COUNT(*) FROM deals d WHERE d.company_id = c.id AND d.stage NOT IN ('ganado','perdido')) AS openDeals,
            (SELECT COALESCE(SUM(s.monthly_fee),0) FROM services s WHERE s.company_id = c.id AND s.status = 'activo') AS monthlyFee
         FROM companies c ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
         ORDER BY c.name LIMIT ?`, [...args, Number(limit)]);
    return rows;
}

async function companyDetail(id) {
    const company = await get('companies', id);
    if (!company) return null;
    const q = (t, order) => pool.query(`SELECT * FROM ${t} WHERE company_id = ? ORDER BY ${order}`, [id]).then(([r]) => r);
    const [contacts, deals, services, activities] = await Promise.all([
        q('contacts', 'name'), q('deals', 'created_at DESC'), q('services', 'type'), q('activities', 'done ASC, COALESCE(due_date, created_at) DESC')
    ]);
    return { ...company, contacts, deals, services, activities };
}

async function listDeals() {
    const [rows] = await pool.query(
        `SELECT d.*, c.name AS companyName FROM deals d JOIN companies c ON c.id = d.company_id ORDER BY d.updated_at DESC LIMIT 1000`);
    return rows;
}

async function listPendingActivities() {
    const [rows] = await pool.query(
        `SELECT a.*, c.name AS companyName FROM activities a JOIN companies c ON c.id = a.company_id
         WHERE a.done = 0 ORDER BY (a.due_date IS NULL), a.due_date ASC, a.created_at DESC LIMIT 500`);
    return rows;
}

async function summary() {
    const [[t]] = await pool.query(
        `SELECT
            (SELECT COUNT(*) FROM companies WHERE type = 'prospecto') AS prospectos,
            (SELECT COUNT(*) FROM companies WHERE type = 'cliente') AS clientes,
            (SELECT COUNT(*) FROM deals WHERE stage NOT IN ('ganado','perdido')) AS negociosAbiertos,
            (SELECT COALESCE(SUM(amount),0) FROM deals WHERE stage NOT IN ('ganado','perdido')) AS montoAbierto,
            (SELECT COALESCE(SUM(monthly_fee),0) FROM services WHERE status = 'activo') AS abonoMensual,
            (SELECT COUNT(*) FROM activities WHERE done = 0 AND due_date < CURDATE()) AS tareasVencidas`);
    return t;
}

// --- metas mensuales por vendedor ---
// Una meta rige desde su mes hasta que se carga otra (0 = sin meta).
async function setGoal(username, month, amount) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month))) throw badRequest('mes inválido (AAAA-MM)');
    const value = amount === '' || amount == null ? 0 : Number(amount);
    if (!Number.isFinite(value) || value < 0 || value > 1e12) throw badRequest('monto inválido');
    const [[u]] = await pool.query('SELECT username FROM users WHERE username = ?', [username]);
    if (!u) throw Object.assign(new Error('usuario inexistente'), { status: 404 });
    await pool.query('INSERT INTO goals (username, month, amount) VALUES (?,?,?) ON DUPLICATE KEY UPDATE amount = VALUES(amount)', [username, month, value]);
}

// --- reportes ---
// months: 3, 6 o 12. Todo se agrupa por mes calendario, rellenando con 0 los meses sin datos.
async function reports(months) {
    const n = [3, 6, 12].includes(months) ? months : 12;
    const now = new Date();
    const keys = [];
    for (let i = n - 1; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    const since = `${keys[0]}-01`;
    const byMonth = (rows, col = 'n') => Object.fromEntries(rows.map((r) => [r.m, Number(r[col])]));
    const q = async (sql, args = []) => (await pool.query(sql, args))[0];

    const [altas, ganados, perdidos, funnel, services, sources, ownersCo, sellersDeals, [kpi], [period]] = await Promise.all([
        q(`SELECT DATE_FORMAT(created_at,'%Y-%m') AS m, COUNT(*) AS n FROM companies WHERE created_at >= ? GROUP BY m`, [since]),
        q(`SELECT DATE_FORMAT(closed_at,'%Y-%m') AS m, COUNT(*) AS n FROM deals WHERE stage = 'ganado' AND closed_at >= ? GROUP BY m`, [since]),
        q(`SELECT DATE_FORMAT(closed_at,'%Y-%m') AS m, COUNT(*) AS n FROM deals WHERE stage = 'perdido' AND closed_at >= ? GROUP BY m`, [since]),
        q(`SELECT stage, COUNT(*) AS n, COALESCE(SUM(amount),0) AS amount FROM deals WHERE stage IN ('nuevo','contactado','relevamiento','presupuesto') GROUP BY stage`),
        q(`SELECT type, COUNT(*) AS n, COALESCE(SUM(monthly_fee),0) AS fee FROM services WHERE status = 'activo' GROUP BY type ORDER BY fee DESC, n DESC, type`),
        q(`SELECT COALESCE(NULLIF(source,''),'Sin dato') AS source, COUNT(*) AS n FROM companies WHERE created_at >= ? GROUP BY 1 ORDER BY n DESC, 1`, [since]),
        q(`SELECT COALESCE(owner,'Sin asignar') AS owner, COUNT(*) AS companies FROM companies GROUP BY 1`),
        q(`SELECT COALESCE(seller,'Sin asignar') AS owner,
              SUM(stage IN ('nuevo','contactado','relevamiento','presupuesto')) AS openDeals,
              COALESCE(SUM(CASE WHEN stage IN ('nuevo','contactado','relevamiento','presupuesto') THEN amount END),0) AS openAmount,
              SUM(stage = 'ganado' AND closed_at >= ?) AS won
           FROM deals GROUP BY 1`, [since]),
        q(`SELECT
              (SELECT COUNT(*) FROM companies WHERE type = 'prospecto') AS prospectos,
              (SELECT COUNT(*) FROM companies WHERE type = 'cliente') AS clientes,
              (SELECT COALESCE(SUM(monthly_fee),0) FROM services WHERE status = 'activo') AS abonoMensual,
              (SELECT COUNT(*) FROM services WHERE status = 'activo') AS serviciosActivos,
              (SELECT COUNT(*) FROM activities WHERE done = 0 AND due_date < CURDATE()) AS tareasVencidas`),
        q(`SELECT SUM(stage = 'ganado') AS won, SUM(stage = 'perdido') AS lost,
              COALESCE(AVG(CASE WHEN stage = 'ganado' THEN amount END),0) AS avgTicket,
              COALESCE(SUM(CASE WHEN stage = 'ganado' THEN amount END),0) AS wonAmount
           FROM deals WHERE stage IN ('ganado','perdido') AND closed_at >= ?`, [since])
    ]);

    // metas del mes en curso: la última meta cargada hasta este mes, contra lo ganado en el mes
    const cur = keys[keys.length - 1];
    const [goalRows, achievedRows, userRows] = await Promise.all([
        q(`SELECT g.username, g.amount FROM goals g
           JOIN (SELECT username, MAX(month) AS m FROM goals WHERE month <= ? GROUP BY username) x ON x.username = g.username AND x.m = g.month`, [cur]),
        q(`SELECT COALESCE(seller,'Sin asignar') AS owner, COALESCE(SUM(amount),0) AS won, COUNT(*) AS n
           FROM deals WHERE stage = 'ganado' AND DATE_FORMAT(closed_at,'%Y-%m') = ? GROUP BY 1`, [cur]),
        q('SELECT username FROM users ORDER BY username')
    ]);
    const target = Object.fromEntries(goalRows.map((r) => [r.username, Number(r.amount)]));
    const achieved = Object.fromEntries(achievedRows.map((r) => [r.owner, { amount: Number(r.won), n: Number(r.n) }]));
    const names = [...new Set([...userRows.map((u) => u.username), ...Object.keys(achieved)])];
    const goalList = names.map((name) => ({ owner: name, target: target[name] || 0, achieved: achieved[name]?.amount || 0, deals: achieved[name]?.n || 0 }))
        .filter((g) => g.target > 0 || g.achieved > 0)
        .sort((a, b) => (b.target ? b.achieved / b.target : -1) - (a.target ? a.achieved / a.target : -1) || b.achieved - a.achieved);

    // cartera = empresas cargadas por cada usuario; negocios = los que tiene como vendedor
    const coBy = Object.fromEntries(ownersCo.map((r) => [r.owner, Number(r.companies)]));
    const dealBy = Object.fromEntries(sellersDeals.map((r) => [r.owner, r]));
    const owners = [...new Set([...Object.keys(coBy), ...Object.keys(dealBy)])].map((name) => ({
        owner: name, companies: coBy[name] || 0,
        openDeals: Number(dealBy[name]?.openDeals || 0), openAmount: Number(dealBy[name]?.openAmount || 0), won: Number(dealBy[name]?.won || 0)
    })).sort((a, b) => b.openAmount - a.openAmount || b.companies - a.companies);

    const won = Number(period.won || 0), lost = Number(period.lost || 0);
    const altasBy = byMonth(altas), ganBy = byMonth(ganados), perBy = byMonth(perdidos);
    const stageOrder = ['nuevo', 'contactado', 'relevamiento', 'presupuesto'];
    const fBy = Object.fromEntries(funnel.map((r) => [r.stage, r]));
    return {
        months: n,
        kpi: {
            prospectos: Number(kpi.prospectos), clientes: Number(kpi.clientes),
            abonoMensual: Number(kpi.abonoMensual), serviciosActivos: Number(kpi.serviciosActivos),
            tareasVencidas: Number(kpi.tareasVencidas),
            won, lost, conversion: won + lost ? won / (won + lost) : null,
            avgTicket: Number(period.avgTicket), wonAmount: Number(period.wonAmount)
        },
        monthly: keys.map((m) => ({ month: m, altas: altasBy[m] || 0, ganados: ganBy[m] || 0, perdidos: perBy[m] || 0 })),
        funnel: stageOrder.map((s) => ({ stage: s, n: Number(fBy[s]?.n || 0), amount: Number(fBy[s]?.amount || 0) })),
        services: services.map((r) => ({ type: r.type, n: Number(r.n), fee: Number(r.fee) })),
        sources: sources.map((r) => ({ source: r.source, n: Number(r.n) })),
        goals: { month: cur, rows: goalList, users: userRows.map((u) => ({ username: u.username, target: target[u.username] || 0 })) },
        owners
    };
}

module.exports = { ENUMS, RESOURCES, get, create, update, remove, listCompanies, companyDetail, listDeals, listPendingActivities, summary, reports, setGoal };
