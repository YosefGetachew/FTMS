// Security smoke test for the FTMS API.
// Start the backend against a throwaway database (with SUPER_ADMIN_EMAIL=sa@test.local and
// SUPER_ADMIN_PASSWORD=SuperAdmin@12345, PORT=5055), then run: node tests/security-smoke.mjs
// Never run this against production: it creates users and requests.

const B = 'http://localhost:5055';
let fails = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
  if (!cond) fails++;
};
const call = async (method, path, { token, body, form } = {}) => {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(B + path, { method, headers, body: payload });
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data, headers: r.headers };
};

// Public vs protected
check('GET /api/users without login is refused', (await call('GET', '/api/users')).status === 401);
check('POST /api/users without login is refused', (await call('POST', '/api/users', { body: { fullName: 'x', email: 'x@x', password: 'Aa1!aaaaaaa', role: 'super_admin' } })).status === 401);
check('GET /api/requests?role=admin without login is refused', (await call('GET', '/api/requests?role=admin')).status === 401);
check('DELETE request without login is refused', (await call('DELETE', '/api/requests/1')).status === 401);
check('Public reference data still works', (await call('GET', '/api/moa-sectors')).status === 200);
check('Health still works', (await call('GET', '/api/health')).status === 200);
check('Forged token with old default secret is refused', (await call('GET', '/api/users', { token: 'eyJhbGciOiJIUzI1NiJ9.eyJpZCI6MSwicm9sZSI6InN1cGVyX2FkbWluIn0.x' })).status === 401);

// Login
const bad = await call('POST', '/api/login', { body: { email: 'nobody@test.local', password: 'x' } });
check('Unknown email gets the generic message', bad.status === 400 && /Invalid email or password/.test(bad.data.error));
const sa = await call('POST', '/api/login', { body: { email: 'sa@test.local', password: 'SuperAdmin@12345' } });
check('Super admin can log in', sa.status === 200 && sa.data.token);
const SA = sa.data.token;

// Register two travelers
const reg = await call('POST', '/api/register', { body: { fullName: 'Tina Traveler', email: 't1@test.local', password: 'Traveler@12345' } });
check('Register works', reg.status === 201);
check('Register response has no password hash', reg.status === 201 && !('password' in reg.data.user));
await call('POST', '/api/register', { body: { fullName: 'Other Traveler', email: 't2@test.local', password: 'Traveler@12345' } });
const users = await call('GET', '/api/users', { token: SA });
check('Admin can list users', users.status === 200 && Array.isArray(users.data));
const t1 = users.data.find((u) => u.email === 't1@test.local');
const t2 = users.data.find((u) => u.email === 't2@test.local');
check('Admin can approve users', (await call('PUT', `/api/users/${t1.id}/approve`, { token: SA })).status === 200);
await call('PUT', `/api/users/${t2.id}/approve`, { token: SA });
const T1 = (await call('POST', '/api/login', { body: { email: 't1@test.local', password: 'Traveler@12345' } })).data.token;
const T2 = (await call('POST', '/api/login', { body: { email: 't2@test.local', password: 'Traveler@12345' } })).data.token;
check('Travelers can log in', !!T1 && !!T2);

// Privilege escalation attempts
check('Traveler cannot list users', (await call('GET', '/api/users', { token: T1 })).status === 403);
check('Traveler cannot create a super admin', (await call('POST', '/api/users', { token: T1, body: { fullName: 'x', email: 'evil@test.local', password: 'Aa1!aaaaaaaa', role: 'super_admin' } })).status === 403);
check('Traveler cannot change own role', (await call('PUT', `/api/users/${t1.id}`, { token: T1, body: { role: 'admin' } })).status === 403);
check('Traveler cannot reset another password', (await call('PUT', `/api/users/${t2.id}/reset-password`, { token: T1, body: { newPassword: 'Hacked@123456' } })).status === 403);
check('Traveler cannot change another user password', (await call('PUT', `/api/users/${t2.id}/change-password`, { token: T1, body: { currentPassword: 'x', newPassword: 'Hacked@123456' } })).status === 403);
check('Traveler cannot add a sector', (await call('POST', '/api/moa-sectors', { token: T1, body: { name: 'x' } })).status === 403);

// Traveler creates a request with a passport upload
const form = new FormData();
for (const [k, v] of Object.entries({ fullName: 'Tina Traveler', email: 't1@test.local', country: 'Kenya', startDate: '2027-02-01', endDate: '2027-02-05', purpose: 'Conference', sector: 'Crop Sector', department: 'Seed Office', travelerCategory: 'ministry_staff', workflowType: 'office_head_structure' })) form.append(k, v);
form.append('passportFile', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'passport.pdf');
const created = await call('POST', '/api/requests', { token: T1, form });
check('Traveler can create a request', created.status === 201 || created.status === 200, JSON.stringify(created.data).slice(0, 120));
const reqId = created.data?.id || created.data?.request?.id;

const listAsAdmin = await call('GET', '/api/requests?role=admin&email=t2@test.local', { token: T2 });
check("Traveler asking for role=admin only sees own requests", listAsAdmin.status === 200 && listAsAdmin.data.every((r) => r.email === 't2@test.local'), `count=${listAsAdmin.data.length}`);
const listT1 = await call('GET', '/api/requests?role=traveler', { token: T1 });
check('Traveler sees own request', listT1.data.some((r) => r.id === reqId));
const passportFile = listT1.data.find((r) => r.id === reqId)?.passport_file;

check('Uploads folder is no longer public', (await fetch(`${B}/uploads/${passportFile}`)).status === 404);
check('Other traveler cannot get a download link', (await call('POST', `/api/requests/${reqId}/download-link`, { token: T2, body: { target: 'passport' } })).status === 404);
check('Other traveler cannot read audit trail', (await call('GET', `/api/requests/${reqId}/audit-trail`, { token: T2 })).status === 404);
check('Other traveler cannot edit the request', (await call('PUT', `/api/requests/${reqId}`, { token: T2, body: { country: 'X' } })).status === 404);
check('Traveler cannot delete requests', (await call('DELETE', `/api/requests/${reqId}`, { token: T1 })).status === 403);
const link = await call('POST', `/api/requests/${reqId}/download-link`, { token: T1, body: { target: 'passport' } });
check('Owner gets a download link', link.status === 200 && link.data.url);
const file = await fetch(B + link.data.url);
check('Download link opens the file', file.status === 200 && (await file.text()).startsWith('%PDF'));
check('File served with nosniff', file.headers.get('x-content-type-options') === 'nosniff');
const tampered = link.data.url.replace(`/requests/${reqId}/`, `/requests/${reqId + 1}/`);
check('Link cannot be reused for another request', (await fetch(B + tampered)).status === 401);
check('Download link is not a session token', (await call('GET', '/api/users', { token: new URL(B + link.data.url).searchParams.get('dl') })).status === 401);

// Workflow spoofing
const mkLeo = await call('POST', '/api/users', { token: SA, body: { fullName: 'Leo Officer', email: 'leo@test.local', password: 'LeoOfficer@12345', role: 'lead_executive_officer', sector: 'Crop Sector', department: 'Seed Office' } });
check('Admin can create an approver', mkLeo.status === 201 || mkLeo.status === 200, JSON.stringify(mkLeo.data).slice(0,120));
await call('POST', '/api/users', { token: SA, body: { fullName: 'Pro Tocol', email: 'pro@test.local', password: 'Protocol@12345', role: 'protocol' } });
const LEO = (await call('POST', '/api/login', { body: { email: 'leo@test.local', password: 'LeoOfficer@12345' } })).data.token;
const submit = await call('PUT', `/api/requests/${reqId}/status`, { token: T1, body: { action: 'submit', role: 'traveler' } });
check('Owner can submit', submit.status === 200, JSON.stringify(submit.data).slice(0, 160));
const forged = await call('PUT', `/api/requests/${reqId}/status`, { token: T1, body: { action: 'approve', role: 'admin', actorEmail: 'sa@test.local' } });
check('Traveler claiming role=admin cannot approve', forged.status >= 400, `${forged.status} ${JSON.stringify(forged.data).slice(0, 100)}`);
check('Owner cannot edit after submit', (await call('PUT', `/api/requests/${reqId}`, { token: T1, body: { country: 'X' } })).status === 400);
const approverCanSee = await call('POST', `/api/requests/${reqId}/download-link`, { token: LEO, body: { target: 'passport' } });
check('Assigned approver can open the passport', approverCanSee.status === 200);
const [a1, a2] = await Promise.all([
  call('PUT', `/api/requests/${reqId}/status`, { token: LEO, body: { action: 'approve' } }),
  call('PUT', `/api/requests/${reqId}/status`, { token: LEO, body: { action: 'approve' } }),
]);
const codes = [a1.status, a2.status].sort();
check('Two approvals at once: one wins, the other gets 409 or a stage error', codes[0] === 200 && codes[1] >= 400, codes.join(','));

// Admin can still do admin things
const pdfLink = await call('POST', `/api/requests/${reqId}/download-link`, { token: SA, body: { target: 'pdf-summary' } });
const pdf = pdfLink.status === 200 ? await fetch(B + pdfLink.data.url) : { status: pdfLink.status };
check('Admin can download the summary PDF', pdf.status === 200, `status=${pdf.status}`);
check('Notifications ignore the email parameter', (await call('GET', '/api/notifications?email=sa@test.local', { token: T2 })).data.every?.((n) => n.user_email === 't2@test.local'));
check('Stats still work for logged-in users', (await call('GET', '/api/stats?role=admin', { token: T1 })).status === 200);

// Login limiter
let last;
for (let i = 0; i < 11; i++) last = await call('POST', '/api/login', { body: { email: 't2@test.local', password: 'wrong' } });
check('Login is limited after 10 failures', last.status === 429);

check('Traveler cannot open the full audit trail', (await call('GET', '/api/audit-trail', { token: T1 })).status === 403);
check('Approver cannot open the full audit trail', (await call('GET', '/api/audit-trail', { token: LEO })).status === 403);
check('Admin can open the full audit trail', (await call('GET', '/api/audit-trail', { token: SA })).status === 200);
check('Owner can still see their own request history', (await call('GET', `/api/requests/${reqId}/audit-trail`, { token: T1 })).status === 200);
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
