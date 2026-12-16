# FTMS deploy checklist: security fixes, UI refresh, Travel Decision Report

Follows the layout in `FTMS_Detailed_Handover_Manual.docx`: Windows Server, code under
`D:\Applications\FTMS`, backend run by PM2 as `ftms-backend` on port 5000, React build served
by IIS, and IIS URL Rewrite + ARR forwarding `/api/*` and `/uploads/*` to `localhost:5000`.
Adjust paths if the server differs.

Verified before release (local, 16 Dec 2026):
- Backend starts on a copy of the production schema, runs its automatic migration, and passes
  all 47 checks in `backend/tests/security-smoke.mjs`.
- Travel Decision Report JSON, Word and Excel downloads work, and are refused without login.
- `npm run build` in `frontend` succeeds (3 harmless lint warnings in `RequestTable.js`).

No new npm packages and no manual SQL. On start the backend adds a few columns and indexes
with `IF NOT EXISTS`, so it is safe on the existing database.

---

## 1. Before you start (do these first)

- [ ] Make the GitHub repository `YosefGetachew/FTMS` private (Settings → General → Danger zone).
- [ ] Pick a quiet time. Everyone is signed out once in step 3 and must log in again.
- [ ] Back up the database:
  ```powershell
  pg_dump -U postgres -h localhost -p 5432 -F c -b -v -f D:\Applications\FTMS\backup\ftms_before_2026-12.backup ftms
  ```
- [ ] Back up the current code and settings, so you can roll back:
  ```powershell
  Copy-Item D:\Applications\FTMS\backend D:\Applications\FTMS\backup\backend_before_2026-12 -Recurse -Exclude node_modules,uploads
  Copy-Item <IIS site folder> D:\Applications\FTMS\backup\frontend_before_2026-12 -Recurse
  ```
  Keep a copy of `backend\.env` and of the IIS site's `web.config`.

## 2. Put the new code on the server

Use one of these:

- **Git:** on the server, `git fetch` and check out the release branch (or `main` once merged).
- **Copy:** copy `backend\` (without `node_modules`, `uploads`, `.env`) and `frontend\` from the
  release branch over the server folders.

Never overwrite `backend\.env` or `backend\uploads\`.

## 3. Update `backend\.env`

- [ ] **JWT_SECRET**: replace with a long random value. The backend refuses to start with the
  old default and warns under 32 characters. Generate one:
  ```powershell
  node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
  ```
  Changing it signs every user out once.
- [ ] **FRONTEND_URL**: set to the address users open, e.g. `https://ftms.moa.gov.et`
  (used in email links and allowed by CORS).
- [ ] **CORS_ORIGINS**: these are already allowed: `https://ftms.moa.gov.et`,
  `http://ftms.moa.gov.et`, `http://196.191.93.43:8080`, `http://10.10.20.118:8080`, localhost.
  Add any other address users type into the browser, comma separated, e.g.
  `CORS_ORIGINS=http://10.10.20.118,http://196.191.93.43`. The mobile app is not affected.
  If a browser is blocked, the PM2 log shows `CORS: blocked browser origin ...`.
- [ ] Leave `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD` unset. They are only used when no super
  admin exists.

## 4. Restart the backend

```powershell
cd D:\Applications\FTMS\backend
npm install
pm2 restart ftms-backend --update-env
pm2 logs ftms-backend --lines 30
```

- [ ] The log shows `FTMS backend running on port 5000` and `DB migration OK`, with no JWT_SECRET error.
- [ ] `https://ftms.moa.gov.et/api/health` returns 200.

## 5. Rebuild and publish the web app

```powershell
cd D:\Applications\FTMS\frontend
npm install
npm run build
```

- [ ] Copy the contents of `frontend\build\` into the IIS site folder.
- [ ] Keep the site's `web.config` (URL Rewrite rules). If the copy replaced it, restore it from
  the backup taken in step 1.
- [ ] Recycle the IIS application pool, then hard refresh the browser (Ctrl+F5).

IIS rules: keep the `/api/*` rule. `/uploads/*` is no longer served publicly (files now open
through short-lived `/api/...` links), so that rule can stay or go.

## 6. Check it works (Production Validation Checklist)

- [ ] Log in as super admin, traveler and one approver.
- [ ] Submit a request with a passport file, and open the file from the request.
- [ ] Approve through one stage. The request moves forward.
- [ ] Open a request PDF and the summary PDF.
- [ ] Reports → Travel Decision Report loads, and the Word and Excel downloads open.
- [ ] Audit page appears for admin / super admin only.
- [ ] Opening `https://ftms.moa.gov.et/api/users` in a private window returns 401.
- [ ] An email notification arrives.

## 7. Mobile app

- [ ] Rebuild and redistribute the mobile app. The old app's **PDF** button stops working after
  this release (PDFs now need a login). Everything else in the old app keeps working.

## 8. Security follow-up

- [ ] Change the super admin password (from the app, or on the server:
  `node scripts/set-password.js <email> <new-password>`).
- [ ] Ask the 12 affected users to reset their passwords.
- [ ] Decide on purging the leaked password hashes and database dump from Git history.

## Roll back

1. `pm2 stop ftms-backend`, restore `backend_before_2026-12` (and the old `.env`),
   `pm2 start ftms-backend`.
2. Restore the old IIS site folder.
3. The database does not need restoring: the new columns are unused by the old code. Use the
   step 1 backup only if data was damaged.
