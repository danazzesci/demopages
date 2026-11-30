import { config } from '../members/config.js';

const $ = id => document.getElementById(id);
const status = text => { $('status').textContent = text; };
const licenseStatus = text => { $('license-status').textContent = text; };
let client, factorId, busy = false, members = [], offerings = [];

function setBusy(value) {
  busy = value;
  $('login-button').disabled = value;
  $('signout').disabled = value;
}

function checked(result) {
  if (result.error) throw result.error;
  return result.data;
}

async function loadDashboard() {
  const role = checked(await client.from('member_roles').select('role').maybeSingle());
  const access = checked(await client.from('member_access').select('active').maybeSingle());
  if (role?.role !== 'superadmin' || access?.active !== true) {
    throw new Error('This page is limited to an approved superadmin account.');
  }
  // Each RPC checks superadmin role, MFA assurance, quarantine and global admin lock server-side.
  [members, offerings] = await Promise.all([
    checked(await client.rpc('admin_members')),
    checked(await client.from('member_offerings').select('id,name,description').order('name')),
  ]);
  await loadLicenses();
  await loadActivity();
  const userSelect = $('license-form').elements.user_id;
  const programSelect = $('license-form').elements.offering_id;
  userSelect.replaceChildren(new Option('Choose a member', ''));
  for (const member of members) userSelect.add(new Option(member.email || member.user_id, member.user_id));
  programSelect.replaceChildren(new Option('Choose a program', ''));
  for (const offering of offerings) programSelect.add(new Option(offering.name, offering.id));
  $('login-disclosure').hidden = true;
  $('dashboard').hidden = false;
  $('signout-idle').hidden = false;
  status('Superadmin access verified.');
}

async function loadLicenses() {
  const rows = checked(await client.rpc('admin_program_entitlements'));
  const memberById = new Map(members.map(member => [member.user_id, member.email || member.user_id]));
  const offeringById = new Map(offerings.map(offering => [offering.id, offering.name]));
  const body = $('licenses');
  body.replaceChildren();
  if (!rows.length) {
    const row = document.createElement('tr'), cell = document.createElement('td');
    cell.colSpan = 5; cell.textContent = 'No program licenses have been assigned.'; row.append(cell); body.append(row); return;
  }
  for (const license of rows) {
    const row = document.createElement('tr');
    for (const value of [
      memberById.get(license.user_id) || license.user_id,
      offeringById.get(license.offering_id) || license.offering_id,
      license.state === 'active' ? 'Active' : 'Revoked',
      license.instance_id ? (license.instance_state === 'completed' ? 'Complete' : license.instance_state === 'in_progress' ? 'In progress' : 'Not started') : 'Not joined',
      `${new Date(license.starts_at).toLocaleString()} – ${license.expires_at ? new Date(license.expires_at).toLocaleString() : 'No expiry'}`,
    ]) { const cell = document.createElement('td'); cell.textContent = value; row.append(cell); }
    body.append(row);
  }
}

async function loadActivity() {
  const body = $('activity');
  const statusNode = $('activity-status');
  statusNode.textContent = 'Loading program activity…';
  try {
    const rows = checked(await client.rpc('admin_program_activity'));
    const memberById = new Map(members.map(member => [member.user_id, member.email || member.user_id]));
    const offeringById = new Map(offerings.map(offering => [offering.id, offering.name]));
    body.replaceChildren();
    if (!rows.length) {
      const row = document.createElement('tr'), cell = document.createElement('td');
      cell.colSpan = 6; cell.textContent = 'No program activity has been recorded.'; row.append(cell); body.append(row);
    }
    for (const event of rows) {
      const row = document.createElement('tr');
      const detail = event.details && typeof event.details === 'object'
        ? Object.entries(event.details).filter(([key, value]) => value != null && key !== 'instance_id').map(([key, value]) => `${key.replaceAll('_', ' ')}: ${value}`).join(' · ')
        : '';
      const values = [
        new Date(event.occurred_at).toLocaleString(),
        memberById.get(event.user_id) || event.user_email || event.user_id,
        offeringById.get(event.offering_id) || event.offering_id,
        event.activity_label,
        event.asset_title || '—',
        detail || '—',
      ];
      for (const value of values) { const cell = document.createElement('td'); cell.textContent = value; row.append(cell); }
      body.append(row);
    }
    statusNode.textContent = `${rows.length} recent ${rows.length === 1 ? 'event' : 'events'}.`;
  } catch (error) {
    body.replaceChildren();
    statusNode.textContent = error.message || 'Could not load program activity.';
  }
}

async function signOut() {
  await client.auth.signOut({ scope: 'local' });
  $('dashboard').hidden = true;
  $('login-disclosure').hidden = false;
  $('login-form').reset();
  $('code-label').hidden = true;
  $('signout-idle').hidden = true;
  factorId = undefined;
  status('Signed out.');
}

$('login-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (busy) return;
  setBusy(true);
  const form = event.currentTarget;
  try {
    if (!factorId) {
      status('Verifying admin credentials…');
      const response = await fetch(`${config.supabaseUrl}/functions/v1/fa1a-login`, {
        method: 'POST',
        headers: { apikey: config.supabasePublishableKey, 'content-type': 'application/json' },
        body: JSON.stringify({
          username: form.elements.username.value.trim(),
          password: form.elements.password.value,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.access_token || !result.refresh_token) {
        throw new Error(result.error || 'Username or password is incorrect.');
      }
      checked(await client.auth.setSession({ access_token: result.access_token, refresh_token: result.refresh_token }));
      const assurance = checked(await client.auth.mfa.getAuthenticatorAssuranceLevel());
      if (assurance.currentLevel !== 'aal2') {
        const factors = checked(await client.auth.mfa.listFactors());
        const factor = factors.totp.find(item => item.status === 'verified');
        if (!factor) throw new Error('A verified authenticator is required. Enroll one through the members account setup first.');
        factorId = factor.id;
        $('code-label').hidden = false;
        form.elements.code.required = true;
        form.elements.code.focus();
        status('Enter the current six-digit code from your authenticator app.');
        return;
      }
    } else {
      status('Verifying authenticator code…');
      const code = form.elements.code.value.trim();
      if (!/^\d{6}$/.test(code)) throw new Error('Enter the six-digit code from your authenticator app.');
      checked(await client.auth.mfa.challengeAndVerify({ factorId, code }));
    }
    await loadDashboard();
  } catch (error) {
    status(error.message || 'Sign-in failed. Check your details and try again.');
    if (factorId) form.elements.code.focus();
  } finally { setBusy(false); }
});

$('license-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (busy) return;
  busy = true;
  const form = event.currentTarget;
  const button = event.submitter;
  button.disabled = true;
  try {
    const starts = form.elements.starts_at.value ? new Date(form.elements.starts_at.value).toISOString() : new Date().toISOString();
    const expires = form.elements.expires_at.value ? new Date(form.elements.expires_at.value).toISOString() : null;
    if (expires && Date.parse(expires) <= Date.parse(starts)) throw new Error('Expiry must be later than the access start.');
    checked(await client.rpc('admin_join_program', {
      target_id: form.elements.user_id.value,
      target_offering: form.elements.offering_id.value,
      starts: starts,
      expires: expires,
    }));
    licenseStatus('Member joined to the program. Their journey is ready to begin.');
    await loadLicenses();
    await loadActivity();
  } catch (error) { licenseStatus(error.message || 'Could not join the member to this program.'); }
  finally { busy = false; button.disabled = false; }
});

$('revoke').addEventListener('click', async () => {
  if (busy) return;
  const form = $('license-form');
  if (!form.elements.user_id.value || !form.elements.offering_id.value) {
    licenseStatus('Choose both a member and a program first.'); return;
  }
  busy = true;
  $('revoke').disabled = true;
  try {
    checked(await client.rpc('admin_set_program_entitlement', {
      target_id: form.elements.user_id.value,
      target_offering: form.elements.offering_id.value,
      grant_access: false,
      starts: null,
      expires: null,
    }));
    licenseStatus('Program access revoked.');
    await loadActivity();
    await loadLicenses();
  } catch (error) { licenseStatus(error.message || 'Could not revoke program access.'); }
  finally { busy = false; $('revoke').disabled = false; }
});

$('refresh-activity').addEventListener('click', async () => {
  const button = $('refresh-activity');
  button.disabled = true;
  try { await loadActivity(); }
  finally { button.disabled = false; }
});

for (const id of ['signout', 'signout-idle']) $(id).addEventListener('click', async () => {
  try { await signOut(); } catch (error) { status(error.message || 'Could not sign out.'); }
});

async function initialize() {
  const { createClient } = await import('../members/vendor/supabase.mjs');
  client = createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: { storageKey: 'fa1a-superadmin-auth-token', flowType: 'pkce', detectSessionInUrl: false, persistSession: true, autoRefreshToken: true },
  });
  const session = checked(await client.auth.getSession());
  if (!session.session) return;
  const assurance = checked(await client.auth.mfa.getAuthenticatorAssuranceLevel());
  if (assurance.currentLevel !== 'aal2') { await client.auth.signOut({ scope: 'local' }); return; }
  await loadDashboard();
}

initialize().catch(error => status(error.message || 'Administrative sign-in is unavailable.'));
