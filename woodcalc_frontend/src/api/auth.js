const BASE_URL = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app';

export async function registerCustomer(data) {
  const res = await fetch(`${BASE_URL}/api/auth/register/customer/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return res.json();
}

export async function registerArchitect(data) {
  const res = await fetch(`${BASE_URL}/api/auth/register/architect/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return res.json();
}

export async function registerManufacturer(formData) {
  const res = await fetch(`${BASE_URL}/api/auth/register/manufacturer/`, {
    method: 'POST',
    body: formData,
  });
  return res.json();
}

export async function registerSupplier(formData) {
  const res = await fetch(`${BASE_URL}/api/auth/register/supplier/`, {
    method: 'POST',
    body: formData,
  });
  return res.json();
}

export async function loginUser(email, password) {
  const res = await fetch(`${BASE_URL}/api/auth/login/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return res.json();
}

export async function requestPasswordReset(email) {
  const res = await fetch(`${BASE_URL}/api/auth/password-reset/request/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  return res.json();
}

export async function confirmPasswordReset(token, newPassword) {
  const res = await fetch(`${BASE_URL}/api/auth/password-reset/confirm/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, new_password: newPassword }),
  });
  const data = await res.json();
  return { ok: res.ok, ...data };
}

export function saveSession(tokens, user) {
  localStorage.setItem('access_token', tokens.access);
  localStorage.setItem('refresh_token', tokens.refresh);
  localStorage.setItem('user', JSON.stringify(user));
}

export function getUser() {
  const u = localStorage.getItem('user');
  return u ? JSON.parse(u) : null;
}

export function getCompany() {
  const u = getUser();
  return u?.company || null;
}

export function isStaff() {
  const u = getUser();
  return !!u?.is_staff;
}

export const FIELD_ROLES = ['field_manager', 'installer', 'driver'];

// Optional modules WoodCalc staff switched on for this company (e.g.
// 'quick_order'); off means no nav entry, no routes and no buttons for it.
export function hasFeature(key) {
  return (getCompany()?.features || []).includes(key);
}

// Costs, margins and rates on sales orders (server rule: owner/admin, or the
// sales.view_costs permission; never field roles). The API strips them too.
export function canSeeCosts() {
  return getCompany()?.can_see_costs === true;
}

export function hasPermission(code) {
  const company = getCompany();
  if (!company) return false;
  if (FIELD_ROLES.includes(company.role)) return false;
  return company.role === 'owner' || (company.permissions || []).includes(code);
}

export function canManageFieldOps() {
  return !!getCompany()?.can_manage_field_ops;
}

export function isFieldRole() {
  return FIELD_ROLES.includes(getCompany()?.role);
}

const ROLE_HOME = { installer: '/installer/jobs', driver: '/driver', field_manager: '/field-ops' };

export function homePath(user = getUser()) {
  return ROLE_HOME[user?.company?.role] || '/dashboard';
}

export function canOpenPath(path, user = getUser()) {
  const role = user?.company?.role;
  if (!FIELD_ROLES.includes(role)) return true;
  if (role === 'installer') return path.startsWith('/installer/');
  if (role === 'field_manager') return path === '/field-ops';
  return path === '/driver';
}

// Auditors can view everything their company can but the backend rejects any
// write, so screens hide Save/Send controls instead of letting them fail.
export function isReadOnly() {
  return getCompany()?.role === 'auditor';
}

export function getRole() {
  return getCompany()?.role || null;
}

export function getToken() {
  return localStorage.getItem('access_token');
}

export function logout() {
  localStorage.removeItem('access_token');
  localStorage.removeItem('refresh_token');
  localStorage.removeItem('user');
}

export async function refreshAccessToken() {
  const refresh = localStorage.getItem('refresh_token')
  if (!refresh) return null
  const res = await fetch(`${BASE_URL}/api/auth/refresh/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh }),
  })
  if (res.ok) {
    const data = await res.json()
    localStorage.setItem('access_token', data.access)
    return data.access
  }
  return null
}

export const COMPANY_ACCESS_CODES = ['company_inactive', 'no_company']

export async function authFetch(url, options = {}) {
  const token = localStorage.getItem('access_token')
  // Don't set Content-Type for FormData — the browser sets it with the multipart boundary
  const defaultHeaders = options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }
  const headers = { ...defaultHeaders, ...options.headers }
  if (token) headers['Authorization'] = 'Bearer ' + token
  let res = await fetch(url, { ...options, headers })
  if (res.status === 401 && token) {
    const newToken = await refreshAccessToken()
    if (newToken) {
      headers['Authorization'] = 'Bearer ' + newToken
      res = await fetch(url, { ...options, headers })
    }
  }
  if (res.status === 403) {
    // Only a company-level lockout (HasActiveCompany: trial over, past due beyond
    // the grace period, suspended, or no company at all) raises the billing
    // banner. The backend marks those 403s with a machine-readable `code`; role,
    // permission and read-only refusals carry no code and are left to the screen.
    let body = null
    try {
      body = await res.clone().json()
    } catch {}
    if (COMPANY_ACCESS_CODES.includes(body?.code)) {
      window.dispatchEvent(new CustomEvent('woodcalc:access-denied', { detail: body }))
    }
  }
  return res
}

export function withCompanyParam(url, companySlug) {
  if (!companySlug) return url
  return url + (url.includes('?') ? '&' : '?') + 'company=' + encodeURIComponent(companySlug)
}

export async function fetchOnboardingProgress() {
  const res = await authFetch(`${BASE_URL}/api/auth/me/`)
  const data = await res.json()
  return data.onboarding_progress || {}
}

export async function markOnboardingComplete(moduleKey) {
  const res = await authFetch(`${BASE_URL}/api/auth/me/`, {
    method: 'PATCH',
    body: JSON.stringify({ module_key: moduleKey }),
  })
  const data = await res.json()
  if (res.ok) {
    const user = getUser()
    if (user) {
      user.onboarding_progress = data.onboarding_progress
      localStorage.setItem('user', JSON.stringify(user))
    }
  }
  return data
}

// Refreshes the cached user (company status, role, permissions) from
// /api/auth/me/ once per app load, so the trial/billing banner and permission
// checks never run on what was true at login. Listeners of
// 'woodcalc:user-updated' get the fresh user in event.detail.
let currentUserRefresh = null

export function refreshCurrentUserOnce() {
  if (!currentUserRefresh) {
    currentUserRefresh = authFetch(`${BASE_URL}/api/auth/me/`)
      .then(res => (res.ok ? res.json() : null))
      .then(fresh => {
        if (fresh && localStorage.getItem('access_token')) {
          localStorage.setItem('user', JSON.stringify(fresh))
          window.dispatchEvent(new CustomEvent('woodcalc:user-updated', { detail: fresh }))
        } else {
          currentUserRefresh = null // failed: let the next private page try again
        }
        return fresh
      })
      .catch(() => {
        currentUserRefresh = null
        return null
      })
  }
  return currentUserRefresh
}

// Test hook: forget that the refresh already ran.
export function resetCurrentUserRefresh() {
  currentUserRefresh = null
}

export function updateCachedCompany(company) {
  const user = getUser()
  if (!user) return
  user.company = company ? { ...(user.company || {}), ...company } : null
  localStorage.setItem('user', JSON.stringify(user))
}
