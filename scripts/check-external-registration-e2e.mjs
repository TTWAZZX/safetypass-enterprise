import assert from 'node:assert/strict';
import { preview } from 'vite';
import { chromium } from 'playwright';

const port = 4181;
const appUrl = `http://127.0.0.1:${port}`;
const requestNo = 'EXT-2026-000321';
const trackingToken = 'phase5-browser-token';
const companyName = 'Phase Five QA Company Co., Ltd.';
const approvedVendors = [
  ...Array.from({ length: 500 }, (_, index) => ({ id: `qa-${index}`, name: `Company ${index}`, status: 'APPROVED' })),
  { id: 'qa-company', name: companyName, status: 'APPROVED' },
];
let submittedCompany;
let applicationStatus = 'SUBMITTED';
let statusParams;
const registrationCalls = [];

const json = (route, body, status = 200) => route.fulfill({
  status,
  contentType: 'application/json',
  headers: {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, apikey, content-type, prefer, x-client-info',
    'access-control-allow-methods': 'GET, HEAD, POST, PATCH, DELETE, OPTIONS',
  },
  body: JSON.stringify(body),
});

const server = await preview({ preview: { port, host: '127.0.0.1' } });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

try {
  await page.route('**/rest/v1/rpc/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return json(route, null);
    const { pathname, searchParams } = new URL(route.request().url());
    const rpc = pathname.split('/').pop();
    registrationCalls.push(rpc);
    if (rpc === 'get_external_registration_feature_flag') return json(route, true);
    if (rpc === 'get_public_registration_vendors') {
      const offset = Number(searchParams.get('offset') ?? 0);
      const limit = Number(searchParams.get('limit') ?? 500);
      return json(route, approvedVendors.slice(offset, offset + limit));
    }
    if (rpc === 'create_external_access_application') {
      submittedCompany = route.request().postDataJSON().company_name_param;
      return json(route, { request_no: requestNo, tracking_token: trackingToken, status: 'SUBMITTED' });
    }
    if (rpc === 'get_external_access_application_status') {
      statusParams = route.request().postDataJSON();
      return json(route, {
        request_no: requestNo,
        company_name: companyName,
        company_resolution: 'UNRESOLVED',
        status: applicationStatus,
        submitted_at: '2026-08-02T10:00:00.000Z',
        admin_note: null,
        rejection_reason: null,
        types: [{ type_code: 'CONTRACTOR', target_system: 'CONTRACTOR_ONLINE' }],
        coordinators: [{ name: 'TSH QA Coordinator', is_primary: true }],
      });
    }
    return json(route, []);
  });
  await page.route('**/api/send-external-registration-*', (route) => {
    registrationCalls.push(new URL(route.request().url()).pathname);
    return json(route, { success: true, sent: 1 });
  });

  await page.goto(`${appUrl}/external-registration`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'ลงทะเบียนใช้งาน Contractor Online / Supplier E-Pass' }).waitFor();

  const checkboxes = page.locator('input[type="checkbox"]');
  await checkboxes.nth(0).check();
  await checkboxes.nth(1).check();
  const inputs = page.locator('input:not([type="checkbox"])');
  const values = [
    'บริษัทใหม่ที่ยังไม่มีในระบบ', 'ผู้สมัคร', 'ทดสอบระบบ', 'Phase', 'Five',
    'QA Manager', 'qa-applicant@example.test', '0800000000', 'TSH QA Coordinator',
  ];
  for (let index = 0; index < values.length; index += 1) await inputs.nth(index).fill(values[index]);
  const companyInput = page.getByLabel('ชื่อบริษัท *', { exact: true });
  if (!(await companyInput.evaluate((input) => input.validity.valid))) throw new Error('New company names must still be allowed');
  await companyInput.fill('five qa');
  await page.getByRole('button', { name: companyName, exact: true }).click();
  await checkboxes.nth(3).check();
  await page.getByRole('button', { name: 'ยืนยันและส่งคำขอ' }).click();
  await page.getByText(requestNo, { exact: true }).waitFor();
  if (submittedCompany !== companyName) throw new Error('External request did not submit the selected company name');
  await page.getByRole('link', { name: /ติดตามสถานะคำขอ/ }).click();
  await page.getByRole('heading', { name: requestNo }).waitFor();
  await page.getByText('รอตรวจสอบ', { exact: true }).waitFor();
  const expectedParams = { request_no_param: requestNo, tracking_token_param: trackingToken };
  assert.deepEqual(statusParams, expectedParams);
  assert.equal(registrationCalls.filter(call => call === 'create_external_access_application').length, 1);
  assert.equal(registrationCalls.filter(call => call === '/api/send-external-registration-submission').length, 1);

  // Simulate an admin decision while the applicant keeps the tracking page open.
  const previousCalls = registrationCalls.length;
  const trackingUrl = page.url();
  applicationStatus = 'APPROVED';
  await page.getByRole('button', { name: 'รีเฟรชสถานะคำขอ', exact: true }).click();
  await page.getByText('อนุมัติแล้ว', { exact: true }).waitFor();
  assert.equal(page.url(), trackingUrl);
  assert.deepEqual(statusParams, expectedParams);
  assert.deepEqual(registrationCalls.slice(previousCalls), ['get_external_access_application_status'],
    'Refreshing status must make one lookup without resubmitting the application or sending email');
  console.log('External Registration applicant E2E smoke passed (form, submission, tracking and manual status refresh).');
} finally {
  await browser.close();
  await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()));
}
