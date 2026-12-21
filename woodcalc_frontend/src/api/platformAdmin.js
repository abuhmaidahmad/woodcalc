import { authFetch } from './auth';

const BASE_URL = import.meta.env.VITE_API_URL || 'https://woodcalc-production.up.railway.app';

export async function listCompanies() {
  const res = await authFetch(`${BASE_URL}/api/platform-admin/companies/`);
  return res.json();
}

export async function getCompany(companyId) {
  const res = await authFetch(`${BASE_URL}/api/platform-admin/companies/${companyId}/`);
  return res.json();
}

export async function updateCompany(companyId, data) {
  const res = await authFetch(`${BASE_URL}/api/platform-admin/companies/${companyId}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
  return res.json();
}

export async function extendTrial(companyId, days) {
  const res = await authFetch(`${BASE_URL}/api/platform-admin/companies/${companyId}/extend_trial/`, {
    method: 'POST',
    body: JSON.stringify(days ? { days } : {}),
  });
  return res.json();
}

async function request(path, method = 'GET', body) {
  const options = { method };
  if (body !== undefined) options.body = JSON.stringify(body);
  const res = await authFetch(`${BASE_URL}/api/platform-admin/${path}`, options);
  let data = null;
  if (res.status !== 204) {
    try { data = await res.json(); } catch { data = null; }
  }
  return { ok: res.ok, status: res.status, data };
}

export const listPlans = () => request('plans/');
export const createPlan = (data) => request('plans/', 'POST', data);
export const updatePlan = (id, data) => request(`plans/${id}/`, 'PATCH', data);
export const deletePlan = (id) => request(`plans/${id}/`, 'DELETE');

export const listDiscounts = () => request('discounts/');
export const createDiscount = (data) => request('discounts/', 'POST', data);
export const updateDiscount = (id, data) => request(`discounts/${id}/`, 'PATCH', data);
export const deleteDiscount = (id) => request(`discounts/${id}/`, 'DELETE');

export const getBillingSettings = () => request('billing-settings/');
export const updateBillingSettings = (data) => request('billing-settings/', 'PATCH', data);

export const getCompanyBilling = (companyId) => request(`companies/${companyId}/billing/`);
export const updateCompanyBilling = (companyId, data) => request(`companies/${companyId}/billing/`, 'PATCH', data);
export const issueInvoice = (companyId, data = {}) => request(`companies/${companyId}/issue_invoice/`, 'POST', data);

export const listInvoices = (params = {}) => request(`invoices/?${new URLSearchParams(params).toString()}`);
export const recordInvoicePayment = (invoiceId, data) => request(`invoices/${invoiceId}/record_payment/`, 'POST', data);
export const voidInvoice = (invoiceId) => request(`invoices/${invoiceId}/void/`, 'POST');
export const updateInvoicePayment = (paymentId, data) => request(`invoice-payments/${paymentId}/`, 'PATCH', data);
export const deleteInvoicePayment = (paymentId) => request(`invoice-payments/${paymentId}/`, 'DELETE');

export async function listAllFeedback() {
  const res = await authFetch(`${BASE_URL}/api/platform-admin/feedback/`);
  return res.json();
}

export async function updateFeedback(feedbackId, data) {
  const res = await authFetch(`${BASE_URL}/api/platform-admin/feedback/${feedbackId}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
  return res.json();
}

// Optional modules for a company ({ quick_order: true, ... }); platform staff only.
export async function getCompanyFeatures(companyId) {
  const res = await authFetch(`${BASE_URL}/api/platform-admin/companies/${companyId}/features/`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function setCompanyFeatures(companyId, data) {
  const res = await authFetch(`${BASE_URL}/api/platform-admin/companies/${companyId}/features/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
