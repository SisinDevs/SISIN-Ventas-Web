const mysql = require('mysql2/promise');

const DB_NAME = process.env.DB_NAME || 'sisin_crm';
const base = {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || ''
};

const pool = mysql.createPool({ ...base, database: DB_NAME, waitForConnections: true, connectionLimit: 10, charset: 'utf8mb4', dateStrings: true });

const TABLES = [
    `CREATE TABLE IF NOT EXISTS users (
        username VARCHAR(50) PRIMARY KEY,
        password_hash VARCHAR(255) NOT NULL,
        role ENUM('admin','vendedor') NOT NULL DEFAULT 'vendedor',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS companies (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(200) NOT NULL,
        type ENUM('prospecto','cliente','inactivo') NOT NULL DEFAULT 'prospecto',
        cuit VARCHAR(20) NULL,
        address VARCHAR(250) NULL,
        city VARCHAR(100) NULL,
        phone VARCHAR(60) NULL,
        email VARCHAR(150) NULL,
        source VARCHAR(100) NULL,
        owner VARCHAR(50) NULL,
        notes TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_type (type),
        INDEX idx_cuit (cuit)
    )`,
    `CREATE TABLE IF NOT EXISTS contacts (
        id INT AUTO_INCREMENT PRIMARY KEY,
        company_id INT NOT NULL,
        name VARCHAR(150) NOT NULL,
        role VARCHAR(100) NULL,
        phone VARCHAR(60) NULL,
        email VARCHAR(150) NULL,
        notes TEXT NULL,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS deals (
        id INT AUTO_INCREMENT PRIMARY KEY,
        company_id INT NOT NULL,
        title VARCHAR(200) NOT NULL,
        stage ENUM('nuevo','contactado','relevamiento','presupuesto','ganado','perdido') NOT NULL DEFAULT 'nuevo',
        service_type VARCHAR(60) NULL,
        amount DECIMAL(14,2) NULL,
        expected_close DATE NULL,
        notes TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        INDEX idx_stage (stage)
    )`,
    `CREATE TABLE IF NOT EXISTS services (
        id INT AUTO_INCREMENT PRIMARY KEY,
        company_id INT NOT NULL,
        type VARCHAR(60) NOT NULL,
        description VARCHAR(250) NULL,
        monthly_fee DECIMAL(14,2) NULL,
        start_date DATE NULL,
        status ENUM('activo','suspendido','baja') NOT NULL DEFAULT 'activo',
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS goals (
        username VARCHAR(50) NOT NULL,
        month CHAR(7) NOT NULL,
        amount DECIMAL(14,2) NOT NULL DEFAULT 0,
        PRIMARY KEY (username, month)
    )`,
    `CREATE TABLE IF NOT EXISTS activities (
        id INT AUTO_INCREMENT PRIMARY KEY,
        company_id INT NOT NULL,
        deal_id INT NULL,
        type ENUM('llamada','visita','mail','tarea','nota') NOT NULL DEFAULT 'nota',
        title VARCHAR(250) NOT NULL,
        due_date DATE NULL,
        done TINYINT(1) NOT NULL DEFAULT 0,
        created_by VARCHAR(50) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        INDEX idx_pending (done, due_date)
    )`
];

async function migrate() {
    // crea la base si no existe (necesita permiso CREATE; si no, hay que crearla a mano)
    const boot = await mysql.createConnection(base);
    await boot.query(`CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4`);
    await boot.end();
    for (const sql of TABLES) await pool.query(sql);

    // deals.closed_at: cuándo se ganó o perdió (para los reportes por mes). Bases creadas antes no la tienen.
    const [[has]] = await pool.query(
        `SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'deals' AND COLUMN_NAME = 'closed_at'`, [DB_NAME]);
    if (!has.n) {
        await pool.query('ALTER TABLE deals ADD COLUMN closed_at DATETIME NULL');
        await pool.query(`UPDATE deals SET closed_at = updated_at WHERE stage IN ('ganado','perdido') AND closed_at IS NULL`);
    }

    // deals.seller: vendedor del negocio. En bases anteriores se completa con el responsable de la empresa.
    const [[hasSeller]] = await pool.query(
        `SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'deals' AND COLUMN_NAME = 'seller'`, [DB_NAME]);
    if (!hasSeller.n) {
        await pool.query('ALTER TABLE deals ADD COLUMN seller VARCHAR(50) NULL, ADD INDEX idx_seller (seller)');
        await pool.query('UPDATE deals d JOIN companies c ON c.id = d.company_id SET d.seller = c.owner WHERE d.seller IS NULL');
    }
}

module.exports = { pool, migrate };
