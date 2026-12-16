/*
  Reset a user's password directly in the database configured in backend/.env.

  Usage (from the backend folder):
    node scripts/set-password.js <email> <new-password>
    node scripts/set-password.js --list-admins

  Use this only on a database you control (for example your local copy).
*/
require('dotenv').config();

const bcrypt = require('bcryptjs');
const pool = require('../config/db');

const main = async () => {
  const [arg1, arg2] = process.argv.slice(2);

  if (arg1 === '--list-admins') {
    const r = await pool.query(
      `SELECT id, email, role, account_status, is_active
         FROM users
        WHERE role IN ('admin','super_admin')
        ORDER BY id`
    );
    console.table(r.rows);
    return;
  }

  if (!arg1 || !arg2) {
    console.log('Usage: node scripts/set-password.js <email> <new-password>');
    console.log('       node scripts/set-password.js --list-admins');
    process.exitCode = 1;
    return;
  }

  const email = String(arg1).trim().toLowerCase();
  const hashed = await bcrypt.hash(String(arg2), 10);
  const r = await pool.query(
    `UPDATE users
        SET password=$1
      WHERE LOWER(TRIM(email))=$2
      RETURNING id, email, role, account_status, is_active`,
    [hashed, email]
  );

  if (!r.rows.length) {
    console.log(`No user with email ${email} in database "${process.env.DB_NAME}".`);
    console.log('Run with --list-admins to see the admin accounts that exist.');
    process.exitCode = 1;
    return;
  }

  console.log('Password updated for:');
  console.table(r.rows);

  const u = r.rows[0];
  if (u.is_active === false || (u.account_status && u.account_status !== 'active')) {
    console.log('Note: this account is not active, so login will still be refused until an admin activates it.');
  }
};

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
