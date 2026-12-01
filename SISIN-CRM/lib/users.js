const crypto = require('crypto');
const { pool } = require('./db');

// scrypt, igual que el VMS: sin dependencias externas de hashing
function hash(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    return `${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}
function verify(password, stored) {
    const [salt, key] = String(stored).split(':');
    if (!salt || !key) return false;
    const a = Buffer.from(key, 'hex');
    const b = crypto.scryptSync(password, salt, 64);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function ensureAdmin() {
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM users');
    if (n > 0) return null;
    const password = crypto.randomBytes(9).toString('base64url');
    await pool.query('INSERT INTO users (username, password_hash, role) VALUES (?,?,?)', ['admin', hash(password), 'admin']);
    return password;
}

async function login(username, password) {
    const [[row]] = await pool.query('SELECT username, password_hash, role FROM users WHERE username = ?', [username]);
    if (!row || !verify(password, row.password_hash)) return null;
    return { username: row.username, role: row.role };
}

async function list() {
    const [rows] = await pool.query('SELECT username, role, created_at AS createdAt FROM users ORDER BY username');
    return rows;
}

async function create(username, password, role) {
    if (!/^[a-z0-9._-]{3,50}$/i.test(username)) throw Object.assign(new Error('usuario inválido (3-50 letras, números, . _ -)'), { status: 400 });
    if (String(password).length < 8) throw Object.assign(new Error('la contraseña debe tener al menos 8 caracteres'), { status: 400 });
    if (!['admin', 'vendedor'].includes(role)) throw Object.assign(new Error('rol inválido'), { status: 400 });
    try {
        await pool.query('INSERT INTO users (username, password_hash, role) VALUES (?,?,?)', [username, hash(password), role]);
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') throw Object.assign(new Error('ese usuario ya existe'), { status: 409 });
        throw err;
    }
}

async function remove(username) {
    const [[{ admins }]] = await pool.query("SELECT COUNT(*) AS admins FROM users WHERE role = 'admin' AND username <> ?", [username]);
    if (!admins) throw Object.assign(new Error('no se puede borrar al último admin'), { status: 400 });
    await pool.query('DELETE FROM users WHERE username = ?', [username]);
}

async function changePassword(username, current, next) {
    if (String(next).length < 8) throw Object.assign(new Error('la contraseña debe tener al menos 8 caracteres'), { status: 400 });
    if (!await login(username, current)) throw Object.assign(new Error('la contraseña actual no coincide'), { status: 400 });
    await pool.query('UPDATE users SET password_hash = ? WHERE username = ?', [hash(next), username]);
}

module.exports = { ensureAdmin, login, list, create, remove, changePassword };
