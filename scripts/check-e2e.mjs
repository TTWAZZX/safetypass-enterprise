import { preview } from 'vite';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import ExcelJSModule from 'exceljs';

const port = 4179;
const appUrl = `http://127.0.0.1:${port}`;
const userNationalId = '1339900567890';
const stagedNationalId = '1339900567891';
const unknownNationalId = '1339900567892';
const adminNationalId = '1000000000001';
const userId = '10000000-0000-4000-8000-000000000001';
const adminId = '10000000-0000-4000-8000-000000000002';
const pinRequestId = '70000000-0000-4000-8000-000000000003';
const vendorId = '20000000-0000-4000-8000-000000000001';
const alternateVendor = { id: '20000000-0000-4000-8000-000000000003', name: 'บริษัท Northern Services', status: 'APPROVED' };
const future = '2027-07-29T23:59:59.000Z';

const base64Url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const createAccessToken = (id, role) => `${base64Url({ alg: 'none', typ: 'JWT' })}.${base64Url({
  sub: id, role: 'authenticated', aud: 'authenticated', app_metadata: { role },
  exp: Math.floor(Date.now() / 1000) + 3600,
})}.test-signature`;

const json = (route, body, status = 200, headers = {}) => route.fulfill({
  status,
  contentType: 'application/json',
  headers: {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, apikey, content-type, prefer, x-client-info',
    'access-control-allow-methods': 'GET, HEAD, POST, PATCH, DELETE, OPTIONS',
    ...headers,
  },
  body: JSON.stringify(body),
});

function profile(role) {
  const admin = role === 'ADMIN';
  return {
    id: admin ? adminId : userId,
    national_id: admin ? adminNationalId : userNationalId,
    name: admin ? 'ผู้ดูแลระบบทดสอบ' : 'ผู้ใช้ทดสอบระบบ',
    vendor_id: vendorId,
    role,
    induction_expiry: future,
    induction_verification_token: '40000000-0000-4000-8000-000000000010',
    created_at: '2026-07-29T00:00:00.000Z',
    age: 30,
    date_of_birth: '1996-01-01',
    nationality: 'ไทย (Thai)',
    pdpa_agreed: true,
    is_active: true,
    vendors: { id: vendorId, name: 'บริษัททดสอบ' },
  };
}

function examQuestions(type) {
  const total = type === 'SUPPLIER_OUTSOURCE' ? 20 : 10;
  return Array.from({ length: total }, (_, index) => ({
    id: `30000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    type,
    pattern: 'MULTIPLE_CHOICE',
    content_th: `คำถามทดสอบ ${index + 1}`,
    content_en: `Test question ${index + 1}`,
    choices_json: [
      { text_th: 'คำตอบ ก', text_en: 'Choice A', is_correct: true },
      { text_th: 'คำตอบ ข', text_en: 'Choice B', is_correct: false },
      { text_th: 'คำตอบ ค', text_en: 'Choice C', is_correct: false },
      { text_th: 'คำตอบ ง', text_en: 'Choice D', is_correct: false },
    ],
    correct_choice_index: 0,
    image_url: null,
    is_active: true,
  }));
}

async function installMocks(page, options = {}) {
  let requestedEmail = '';
  let currentRole = 'USER';
  let currentAuthEmail = `${userNationalId}@safetypass.com`;
  const authDiagnostics = {
    registrationStatusRequests: 0,
    directIdentityRpcRequests: 0,
    stagedPrepareRequests: 0,
    stagedSignupRequests: 0,
    stagedTokenRequests: 0,
    completedRegistrationRequests: 0,
    pinUpgradeRequests: 0,
    adminPinResetRequests: 0,
    user360ReadRequests: 0,
    userRoleUpdates: [],
    user360UpdateRequests: 0,
    user360UpdatePayloads: [],
    legacyUserProfileUpdateRequests: 0,
    identityStepUpRequests: 0,
    reportExportRequests: [],
    identityRevealRequests: 0,
    identityExportRequests: 0,
    identityCorrectionRequests: 0,
    archiveVendorRequests: 0,
    archiveUserRequests: 0,
    directHighIntegrityWrites: 0,
    liffManifestRequests: 0,
    lineApiRequests: 0,
    lineLoginRequests: 0,
  };
  let user360Programs = ['SUPPLIER_OUTSOURCE'];
  let user360ActivePermit = false;
  let user360NationalId = userNationalId;
  let personnelRole = 'USER';
  let savedUser = profile('USER');
  let directoryVendors = [{ id: vendorId, name: 'บริษัททดสอบ', status: 'APPROVED', created_at: '2026-07-29T00:00:00.000Z' }];
  const personnelProfile = () => ({
    ...savedUser,
    role: personnelRole,
    last_login: '2026-07-29T00:00:00.000Z',
  });
  const user360Snapshot = () => ({
    profile: {
      ...personnelProfile(),
      masked_national_id: `${user360NationalId.slice(0, 3)}••••••${user360NationalId.slice(-4)}`,
      vendor: { id: vendorId, name: 'บริษัททดสอบ', status: 'APPROVED' },
      line_connected: false,
    },
    programs: user360Programs.map((programCode) => ({
      program_code: programCode,
      participant_type: programCode === 'SUPPLIER_OUTSOURCE' ? 'supplier' : null,
      work_type: programCode === 'SUPPLIER_OUTSOURCE' ? 'Driver' : null,
      access_start_date: programCode === 'SUPPLIER_OUTSOURCE' ? '2026-07-29' : null,
      access_end_date: programCode === 'SUPPLIER_OUTSOURCE' ? '2027-07-29' : null,
      passed_at: null,
      expires_at: null,
      created_at: '2026-07-29T00:00:00.000Z',
      updated_at: '2026-07-29T00:00:00.000Z',
    })),
    recent_exams: [{ id: '40000000-0000-4000-8000-000000000001', exam_type: 'SUPPLIER_OUTSOURCE', score: 20, total_questions: 20, status: 'PASSED', created_at: '2026-07-29T00:00:00.000Z' }],
    recent_work_permits: user360ActivePermit ? [{ id: '60000000-0000-4000-8000-000000000001', permit_no: 'WP-TEST-001', expire_date: '2027-07-29T00:00:00.000Z', status: 'ACTIVE', created_at: '2026-07-29T00:00:00.000Z' }] : [],
    supplier_passes: [{ id: '70000000-0000-4000-8000-000000000001', issued_at: '2026-07-29T00:00:00.000Z', expires_at: '2027-07-29T00:00:00.000Z', status: 'ACTIVE', created_at: '2026-07-29T00:00:00.000Z' }],
    auth_security: { pin_version: 2, failed_attempts: 0, locked_until: null, pin_changed_at: '2026-07-29T00:00:00.000Z', pin_reset_state: 'NONE', pin_reset_expires_at: null },
    recent_audit: [],
  });
  let managedQuestions = examQuestions('INDUCTION');
  managedQuestions[7] = { ...managedQuestions[7], choices_json: managedQuestions[7].choices_json.slice(0, 3) };
  managedQuestions[9] = {
    ...managedQuestions[9],
    content_th: managedQuestions[8].content_th,
    content_en: managedQuestions[8].content_en,
  };
  const questionSnapshot = (question) => JSON.parse(JSON.stringify(question));
  const managedRevisions = new Map(managedQuestions.map((question, questionIndex) => [question.id, [
    {
      id: `51000000-0000-4000-8000-${String(questionIndex * 10 + 2).padStart(12, '0')}`,
      question_id: question.id,
      revision_no: 2,
      change_type: 'SAVE',
      note: null,
      changed_by: adminId,
      changed_by_name: 'ผู้ดูแลระบบทดสอบ',
      changed_at: '2026-07-29T02:00:00.000Z',
      snapshot: questionSnapshot(question),
    },
    {
      id: `51000000-0000-4000-8000-${String(questionIndex * 10 + 1).padStart(12, '0')}`,
      question_id: question.id,
      revision_no: 1,
      change_type: 'BASELINE',
      note: null,
      changed_by: null,
      changed_by_name: 'ระบบ',
      changed_at: '2026-07-29T01:00:00.000Z',
      snapshot: questionSnapshot({ ...question, is_active: false }),
    },
  ]]));
  const getManagedRevisions = (questionId) => {
    const revisions = managedRevisions.get(questionId) || [];
    const currentRevision = Math.max(0, ...revisions.map((revision) => revision.revision_no));
    return revisions
      .map((revision) => ({ ...revision, is_current: revision.revision_no === currentRevision }))
      .sort((left, right) => right.revision_no - left.revision_no);
  };
  await page.route('**/auth/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/signup')) {
      const credentials = request.postDataJSON?.() || {};
      if (String(credentials.email || '').startsWith(stagedNationalId)) {
        authDiagnostics.stagedSignupRequests += 1;
      }
      const currentProfile = profile('USER');
      const accessToken = createAccessToken(currentProfile.id, 'USER');
      currentRole = 'USER';
      currentAuthEmail = credentials.email || `${currentProfile.national_id}@safetypass.com`;
      return json(route, {
        access_token: accessToken,
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: 'test-refresh-token',
        user: {
          id: currentProfile.id,
          aud: 'authenticated',
          role: 'authenticated',
          email: credentials.email || `${currentProfile.national_id}@safetypass.com`,
          app_metadata: { role: 'USER' },
          user_metadata: credentials.data || {},
          created_at: currentProfile.created_at,
        },
      });
    }
    if (url.pathname.endsWith('/token')) {
      const credentials = request.postDataJSON?.() || {};
      if (String(credentials.email || '').startsWith(stagedNationalId)) {
        authDiagnostics.stagedTokenRequests += 1;
      }
      currentRole = String(credentials.email || '').startsWith(adminNationalId) ? 'ADMIN' : 'USER';
      currentAuthEmail = credentials.email || `${profile(currentRole).national_id}@safetypass.com`;
      const currentProfile = profile(currentRole);
      const accessToken = createAccessToken(currentProfile.id, currentRole);
      return json(route, {
        access_token: accessToken,
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: 'test-refresh-token',
        user: {
          id: currentProfile.id,
          aud: 'authenticated',
          role: 'authenticated',
          email: credentials.email || `${currentProfile.national_id}@safetypass.com`,
          app_metadata: { role: currentRole },
          user_metadata: { name: currentProfile.name },
          created_at: currentProfile.created_at,
        },
      });
    }
    if (url.pathname.endsWith('/logout')) return json(route, {});
    if (url.pathname.endsWith('/user')) {
      const currentProfile = profile(currentRole);
      return json(route, {
        id: currentProfile.id,
        aud: 'authenticated',
        role: 'authenticated',
        email: currentAuthEmail,
        app_metadata: { role: currentRole },
        user_metadata: { name: currentProfile.name },
        created_at: currentProfile.created_at,
      });
    }
    return json(route, { id: currentRole === 'ADMIN' ? adminId : userId });
  });

  await page.route('**/rest/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const rpcMatch = url.pathname.match(/\/rest\/v1\/rpc\/([^/]+)$/);
    if (rpcMatch) {
      const rpc = rpcMatch[1];
      const payload = request.postDataJSON?.() || {};
      if (rpc === 'check_user_exists') authDiagnostics.directIdentityRpcRequests += 1;
      if (rpc === 'complete_registration_v4') authDiagnostics.completedRegistrationRequests += 1;
      const rpcResponses = {
        registration_invitation_required: options.invitationRequired === true,
        verify_induction_pass_token: [{
          name: 'ผู้ใช้ทดสอบระบบ', vendor_name: 'บริษัททดสอบ', induction_expiry: future, is_active: true,
        }],
        get_my_staged_registration_profile: {
          name: 'ผู้ใช้ที่บริษัทเตรียมไว้',
          age: 42,
          nationality: 'ไทย (Thai)',
          vendor_id: vendorId,
          vendor: { id: vendorId, name: 'บริษัททดสอบ', status: 'APPROVED' },
        },
        get_my_decrypted_id: currentRole === 'ADMIN' ? adminNationalId : userNationalId,
        get_public_registration_vendors: [{ id: vendorId, name: 'บริษัททดสอบ', status: 'APPROVED' }, alternateVendor],
        admin_get_vendor_duplicate_groups: [],
        get_public_support_links: [{ manual_url: 'https://example.com/manual', support_url: 'https://line.me/' }],
        get_public_feature_flags: [{ supplier_outsource_enabled: true }],
        complete_registration_v4: {
          ...profile('USER'),
          name: 'ผู้ใช้ที่บริษัทเตรียมไว้',
          age: 42,
          nationality: 'ไทย (Thai)',
          vendor_id: vendorId,
          vendors: { name: 'บริษัททดสอบ', status: 'APPROVED' },
          vendor_request_created: false,
          vendor_resolution: 'SELECTED',
        },
        get_runtime_system_settings: [
          { key: 'PASSING_SCORE_INDUCTION', value: '80' },
          { key: 'PASSING_SCORE_WORK_PERMIT', value: '80' },
          { key: 'PASSING_SCORE_SUPPLIER_OUTSOURCE', value: '80' },
        ],
        admin_get_user360_feature_flag: options.user360Enabled !== false,
        get_my_supplier_outsource_status: [{
          participant_type: 'supplier', work_type: 'Driver', access_start_date: '2026-07-29',
          access_end_date: '2027-07-29', passed_at: '2026-07-29T00:00:00.000Z', expires_at: future,
          last_score: 20, total_questions: 20, last_status: 'PASSED', last_test_at: '2026-07-29T00:00:00.000Z',
          verification_token: '123e4567-e89b-42d3-a456-426614174000',
        }],
        admin_get_dashboard_summary: {
          total: 3, passed: 2, failed: 1, suspended: 0,
          compliance: { noCert: 0, expired: 0, expiring: 1 },
          barData: [{ name: 'Induction', passed: 1, failed: 0 }, { name: 'Supplier & Outsource', passed: 1, failed: 1 }],
          trendData: [{ date: '2026-07-29', count: 3 }],
          vendorData: [{ name: 'บริษัททดสอบ', value: 3 }],
        },
        admin_get_exam_history_page: {
          rows: [{
            id: '40000000-0000-4000-8000-000000000001', user_id: userId,
            exam_type: 'INDUCTION', score: 10, total_questions: 10, status: 'PASSED',
            created_at: '2026-07-29T00:00:00.000Z',
            users: { ...profile('USER'), national_id: '133••••••7890', vendors: { name: 'บริษัททดสอบ' } },
          }, {
            id: '40000000-0000-4000-8000-000000000002', user_id: null,
            exam_type: 'INDUCTION', score: 8, total_questions: 10, status: 'FAILED',
            created_at: '2026-07-28T00:00:00.000Z', users: null,
          }],
          total: 2,
        },
        admin_get_exam_history: [{
          id: '40000000-0000-4000-8000-000000000001', user_id: userId,
          exam_type: 'INDUCTION', score: 10, total_questions: 10, status: 'PASSED',
          created_at: '2026-07-29T00:00:00.000Z',
          users: { ...profile('USER'), vendors: { name: 'บริษัททดสอบ' } },
        }],
        admin_supplier_outsource_report: [{
          user_id: userId, company: 'บริษัททดสอบ', name: 'ผู้ใช้ทดสอบระบบ', national_id: '133••••••7890',
          participant_type: 'supplier', work_type: 'Driver', access_start_date: '2026-07-29', access_end_date: '2027-07-29',
          passed_at: '2026-07-29T00:00:00.000Z', expires_at: future, last_score: 20, total_questions: 20,
          last_status: 'PASSED', last_test_at: '2026-07-29T00:00:00.000Z', verification_token: '123e4567-e89b-42d3-a456-426614174000',
          test_date: '2026-07-29T00:00:00.000Z', expiration_date: future, score: 20, result_status: 'PASSED',
        }],
        admin_get_supplier_outsource_launch_status: [{ enabled: true, active_question_count: 20 }],
        admin_list_users: [profile('USER')],
        submit_safety_exam: {
          score: payload.exam_type_param === 'SUPPLIER_OUTSOURCE' ? 20 : 10,
          passed: true,
          perQuestion: Object.fromEntries(examQuestions(payload.exam_type_param).map((question) => [question.id, true])),
          verificationToken: '123e4567-e89b-42d3-a456-426614174000',
          expiresAt: future,
        },
      };
      if (rpc === 'find_vendor_name_matches') {
        const searchName = String(payload.search_name_param || '').trim();
        if (searchName === 'บริษัททดสอบ') {
          return json(route, [{ id: vendorId, name: 'บริษัททดสอบ', status: 'APPROVED', match_type: 'EXACT', match_score: 1 }]);
        }
        if (searchName.includes('ทดสอบ')) {
          return json(route, [{ id: vendorId, name: 'บริษัททดสอบ', status: 'APPROVED', match_type: 'SIMILAR', match_score: 0.82 }]);
        }
        return json(route, []);
      }
      if (rpc === 'admin_save_vendor') {
        const name = String(payload.name_param || '').trim();
        if (name === 'บริษัททดสอบ') {
          return json(route, {
            saved: false, created: false, reason: 'EXACT',
            vendor: { id: vendorId, name: 'บริษัททดสอบ', status: 'APPROVED' }, matches: [],
          });
        }
        if (name.includes('ทดสอบ') && payload.allow_similar_param !== true) {
          return json(route, {
            saved: false, created: false, reason: 'SIMILAR', vendor: null,
            matches: [{ id: vendorId, name: 'บริษัททดสอบ', status: 'APPROVED', match_type: 'SIMILAR', match_score: 0.82 }],
          });
        }
        const vendor = { id: payload.vendor_id_param || '20000000-0000-4000-8000-000000000002', name, status: payload.status_param };
        directoryVendors = [{ ...vendor, created_at: new Date().toISOString() }, ...directoryVendors.filter(row => row.id !== vendor.id)];
        return json(route, { saved: true, created: !payload.vendor_id_param, reason: 'SAVED', matches: [], vendor });
      }
      if (rpc === 'admin_archive_vendor') {
        authDiagnostics.archiveVendorRequests += 1;
        directoryVendors = directoryVendors.filter(row => row.id !== payload.vendor_id_param);
        return json(route, { archived: true, links_preserved: true, already_rejected: false });
      }
      if (rpc === 'admin_archive_user') {
        authDiagnostics.archiveUserRequests += 1;
        return json(route, { archived: true, history_preserved: true, already_inactive: false });
      }
      if (rpc === 'admin_get_user360') {
        authDiagnostics.user360ReadRequests += 1;
        return json(route, user360Snapshot());
      }
      if (rpc === 'admin_update_user360') {
        authDiagnostics.user360UpdateRequests += 1;
        authDiagnostics.user360UpdatePayloads.push(payload);
        const requestedPrograms = Array.isArray(payload.program_codes_param) ? payload.program_codes_param : [];
        if (user360ActivePermit && !requestedPrograms.includes('CONTRACTOR')) {
          return json(route, { message: 'Active Work Permit must be revoked or expired before removing Contractor access' }, 400);
        }
        user360Programs = requestedPrograms;
        savedUser.vendor_id = payload.vendor_id_param;
        savedUser.vendors = savedUser.vendor_id === alternateVendor.id ? alternateVendor : savedUser.vendors;
        if (requestedPrograms.includes('CONTRACTOR')) user360ActivePermit = true;
        return json(route, user360Snapshot());
      }
      if (rpc === 'admin_update_user_profile') {
        authDiagnostics.legacyUserProfileUpdateRequests += 1;
        savedUser.name = payload.name_param;
        return json(route, null);
      }
      if (rpc === 'admin_set_user_role') {
        authDiagnostics.userRoleUpdates.push(payload);
        const previousRole = personnelRole;
        personnelRole = payload.role_param;
        return json(route, {
          changed: previousRole !== personnelRole,
          user_id: payload.user_id_param,
          previous_role: previousRole,
          role: personnelRole,
        });
      }
      if (rpc === 'admin_get_directory_page') {
        if (payload.p_section === 'VENDORS') {
          return json(route, { rows: directoryVendors, total: directoryVendors.length, stats: null });
        }
        return json(route, {
          rows: [personnelProfile()], total: 1,
          stats: { total_users: 1, active_users: 1, suspended_users: 0, certified_users: 1 },
        });
      }
      if (rpc === 'get_exam_questions') return json(route, examQuestions(payload.exam_type_param || 'INDUCTION'));
      if (rpc === 'record_my_exam_start') return json(route, null);
      if (rpc === 'admin_record_directory_export') return json(route, null);
      if (rpc === 'admin_get_question_revisions') {
        return json(route, getManagedRevisions(payload.question_id_param));
      }
      if (rpc === 'admin_restore_question_revision') {
        const revisions = managedRevisions.get(payload.question_id_param) || [];
        const selectedRevision = revisions.find((revision) => revision.id === payload.revision_id_param);
        if (!selectedRevision) return json(route, { message: 'Revision not found' }, 404);
        managedQuestions = managedQuestions.map((question) => question.id === payload.question_id_param
          ? { ...question, ...questionSnapshot(selectedRevision.snapshot), id: question.id }
          : question);
        const restoredQuestion = managedQuestions.find((question) => question.id === payload.question_id_param);
        const nextRevision = Math.max(0, ...revisions.map((revision) => revision.revision_no)) + 1;
        revisions.push({
          id: `52000000-0000-4000-8000-${String(nextRevision).padStart(12, '0')}`,
          question_id: payload.question_id_param,
          revision_no: nextRevision,
          change_type: 'RESTORE',
          note: `Restored revision ${selectedRevision.revision_no}`,
          changed_by: adminId,
          changed_by_name: 'ผู้ดูแลระบบทดสอบ',
          changed_at: '2026-07-29T03:00:00.000Z',
          snapshot: questionSnapshot(restoredQuestion),
        });
        managedRevisions.set(payload.question_id_param, revisions);
        return json(route, payload.question_id_param);
      }
      if (rpc === 'admin_delete_question') {
        managedQuestions = managedQuestions.filter(row => row.id !== payload.question_id_param);
        return json(route, null);
      }
      if (rpc === 'admin_save_question') {
        const questionId = payload.question_id_param || '30000000-0000-4000-8000-000000999999';
        const previousQuestion = managedQuestions.find((question) => question.id === questionId);
        const savedQuestion = {
          id: questionId,
          type: payload.exam_type_param,
          pattern: payload.pattern_param,
          content_th: payload.content_th_param,
          content_en: payload.content_en_param,
          choices_json: payload.choices_json_param,
          correct_choice_index: payload.correct_choice_index_param,
          image_url: payload.image_url_param,
          is_active: payload.is_active_param,
          created_at: '2026-07-29T00:00:00.000Z',
        };
        const existingIndex = managedQuestions.findIndex((question) => question.id === questionId);
        if (existingIndex >= 0) managedQuestions = managedQuestions.map((question) => question.id === questionId ? { ...question, ...savedQuestion } : question);
        else managedQuestions = [savedQuestion, ...managedQuestions];
        const revisions = managedRevisions.get(questionId) || [];
        const nextRevision = Math.max(0, ...revisions.map((revision) => revision.revision_no)) + 1;
        const changeType = !previousQuestion
          ? 'CREATE'
          : previousQuestion.is_active !== true && savedQuestion.is_active === true
            ? 'PUBLISH'
            : previousQuestion.is_active === true && savedQuestion.is_active !== true
              ? 'UNPUBLISH'
              : 'SAVE';
        revisions.push({
          id: `53000000-0000-4000-8000-${String(nextRevision).padStart(12, '0')}`,
          question_id: questionId,
          revision_no: nextRevision,
          change_type: changeType,
          note: null,
          changed_by: adminId,
          changed_by_name: 'ผู้ดูแลระบบทดสอบ',
          changed_at: '2026-07-29T04:00:00.000Z',
          snapshot: questionSnapshot(savedQuestion),
        });
        managedRevisions.set(questionId, revisions);
        return json(route, questionId);
      }
      if (Object.hasOwn(rpcResponses, rpc)) return json(route, rpcResponses[rpc]);
      return json(route, request.method() === 'POST' ? null : []);
    }

    const table = url.pathname.split('/').pop();
    const directWrite = !['GET', 'HEAD', 'OPTIONS'].includes(request.method());
    const highIntegrityWrite = (table === 'vendors' || table === 'audit_logs'
      || table === 'questions' || table === 'question_revisions'
      || table === 'system_config' || table === 'exam_history'
      || table === 'work_permits' || table === 'user_training_access')
      || (table === 'users' && request.method() === 'DELETE');
    if (directWrite && highIntegrityWrite) authDiagnostics.directHighIntegrityWrites += 1;
    const expectsObject = (request.headers().accept || '').includes('application/vnd.pgrst.object+json');
    if (request.method() === 'HEAD') {
      return route.fulfill({
        status: 200,
        headers: {
          'content-range': '0-0/1',
          'access-control-allow-origin': '*',
          'access-control-allow-headers': 'authorization, apikey, content-type, prefer, x-client-info',
        },
        body: '',
      });
    }
    if (table === 'users') {
      if (request.method() === 'PATCH') {
        const patch = request.postDataJSON();
        savedUser = { ...savedUser, ...patch };
        if (patch.vendor_id === alternateVendor.id) savedUser.vendors = alternateVendor;
      }
      if (request.method() !== 'GET') return json(route, []);
      const current = currentRole === 'USER' ? savedUser : profile(currentRole);
      return json(route, expectsObject ? current : [current]);
    }
    if (table === 'vendors') return json(route, request.method() === 'GET' ? [{ id: vendorId, name: 'บริษัททดสอบ', status: 'APPROVED' }] : []);
    if (table === 'work_permits') {
      const permit = {
      id: '50000000-0000-4000-8000-000000000001', user_id: userId, permit_no: '2026070024',
      verification_token: '50000000-0000-4000-8000-000000000002',
      expire_date: future, status: 'ACTIVE', created_at: '2026-07-29T00:00:00.000Z',
      };
      return json(route, expectsObject ? permit : [permit]);
    }
    if (table === 'user_training_access') return json(route, [
      { program_code: 'CONTRACTOR' },
      { program_code: 'SUPPLIER_OUTSOURCE' },
    ]);
    if (table === 'exam_history') return json(route, [
      { status: 'PASSED', exam_type: 'INDUCTION' },
      { status: 'PASSED', exam_type: 'SUPPLIER_OUTSOURCE' },
      { status: 'FAILED', exam_type: 'SUPPLIER_OUTSOURCE' },
    ]);
    if (table === 'questions') return json(route, request.method() === 'GET' ? managedQuestions : []);
    if (table === 'audit_logs') return json(route, []);
    return json(route, []);
  });

  await page.route('**/api/notify-**', (route) => json(route, { success: true }));
  await page.route('**/api/prepare-staged-auth', (route) => {
    const payload = route.request().postDataJSON?.() || {};
    if (payload.action === 'status') {
      authDiagnostics.registrationStatusRequests += 1;
      const status = payload.nationalId === stagedNationalId
        ? { user_exists: true, requires_registration: true, is_active: true }
        : payload.nationalId === unknownNationalId
          ? null
          : { user_exists: true, requires_registration: false, is_active: true };
      return json(route, { status });
    }
    authDiagnostics.stagedPrepareRequests += 1;
    if (options.invitationRequired && (
      payload.invitationCode !== 'abcdef0123456789abcdef0123456789'
      || payload.initialPin !== stagedNationalId.slice(-6)
    )) return json(route, { ok: false, code: 'INVITATION_REQUIRED' }, 403);
    currentRole = 'USER';
    currentAuthEmail = `${stagedNationalId}@safetypass.com`;
    return json(route, {
      ok: true,
      accessToken: createAccessToken(userId, 'USER'),
      refreshToken: 'test-refresh-token',
    });
  });
  await page.route('**/api/auth-login', (route) => {
    const payload = route.request().postDataJSON?.() || {};
    currentRole = payload.nationalId === adminNationalId ? 'ADMIN' : 'USER';
    const currentProfile = profile(currentRole);
    currentAuthEmail = `${payload.nationalId}@safetypass.com`;
    return json(route, {
      accessToken: createAccessToken(currentProfile.id, currentRole),
      refreshToken: 'test-refresh-token',
      requiresPinUpgrade: options.requirePinUpgrade === true,
    });
  });
  await page.route('**/api/auth-session-status', (route) => json(route, { requiresPinUpgrade: false }));
  await page.route('**/api/set-auth-pin', (route) => {
    const payload = route.request().postDataJSON?.() || {};
    if (payload.action === 'request-pin-reset') {
      if (payload.nationalId !== userNationalId) return json(route, {}, 400);
      requestedEmail = payload.email;
      return json(route, { ok: true }, 202);
    }
    if (payload.action === 'list-pin-requests') {
      return json(route, { requests: requestedEmail ? [{
        id: pinRequestId, state: 'WAITING', name: 'ผู้ขอทดสอบ', vendor: 'บริษัททดสอบ',
        maskedId: '133••••••7890', requestedAt: new Date().toISOString(), email: requestedEmail,
      }] : [] });
    }
    if (payload.action === 'approve-pin-request') {
      if (currentRole !== 'ADMIN' || !payload.identityVerified || payload.requestId !== pinRequestId
        || !route.request().headers().authorization || !requestedEmail) return json(route, {}, 403);
      requestedEmail = '';
      return json(route, { ok: true, expiresAt: new Date(Date.now() + 1800000).toISOString(), emailSent: true });
    }
    if (payload.action === 'admin-identity-step-up') {
      authDiagnostics.identityStepUpRequests += 1;
      return json(route, { ok: true, stepUpToken: 'e2e-step-up-token', expiresAt: new Date(Date.now() + 5 * 60_000).toISOString() });
    }
    if (payload.action === 'admin-reveal-national-id') {
      authDiagnostics.identityRevealRequests += 1;
      return json(route, { nationalId: user360NationalId, expiresAt: new Date(Date.now() + 60_000).toISOString() }, 200, { 'cache-control': 'no-store' });
    }
    if (payload.action === 'admin-export-national-ids') {
      authDiagnostics.identityExportRequests += 1;
      return route.fulfill({
        status: 200,
        contentType: 'text/csv; charset=utf-8',
        headers: { 'cache-control': 'no-store', 'content-disposition': 'attachment; filename="protected-identities-e2e.csv"' },
        body: `"User ID","National ID","Name"\r\n"${userId}","${user360NationalId}","Test User"`,
      });
    }
    if (payload.action === 'admin-identity-report-export') {
      authDiagnostics.reportExportRequests.push(payload.report);
      if (payload.stepUpToken !== 'e2e-step-up-token' || !payload.reason || payload.userIds?.join(',') !== userId) {
        return json(route, { message: 'Invalid protected report export' }, 403);
      }
      return json(route, { nationalIds: { [userId]: userNationalId } });
    }
    if (payload.action === 'admin-correct-national-id') {
      authDiagnostics.identityCorrectionRequests += 1;
      user360NationalId = payload.newNationalId;
      return json(route, {
        ok: true,
        operationId: '80000000-0000-4000-8000-000000000001',
        status: 'COMPLETED',
        maskedNationalId: `${user360NationalId.slice(0, 3)}••••••${user360NationalId.slice(-4)}`,
        temporaryPinExpiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      });
    }
    if (payload.action === 'admin-reset-user-pin') {
      authDiagnostics.adminPinResetRequests += 1;
      return json(route, {
        ok: true,
        expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      });
    }
    authDiagnostics.pinUpgradeRequests += 1;
    if (options.failFirstPinUpgrade === true && authDiagnostics.pinUpgradeRequests === 1) {
      return json(route, { message: 'Temporary PIN service failure' }, 503);
    }
    return json(route, {
      ok: true,
      accessToken: createAccessToken(userId, 'USER'),
      refreshToken: 'test-refresh-token-v2',
    });
  });
  await page.route('https://liffsdk.line-scdn.net/**', (route) => {
    authDiagnostics.liffManifestRequests += 1;
    return json(route, {});
  });
  await page.route('https://api.line.me/**', (route) => {
    authDiagnostics.lineApiRequests += 1;
    return json(route, {});
  });
  await page.route('https://access.line.me/**', (route) => {
    authDiagnostics.lineLoginRequests += 1;
    return json(route, {});
  });
  return authDiagnostics;
}

async function login(page, nationalId, url = appUrl) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.locator('form input').nth(0).fill(nationalId);
  await page.locator('form input').nth(1).fill(nationalId.slice(-4));
  await page.getByRole('button', { name: /^Login/i }).click();
}

async function submitStagedRegistration(page) {
  await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'ลงทะเบียน', exact: true }).click();
  const registrationIdInput = page.getByPlaceholder('เลขบัตรประจำตัวประชาชน 13 หลัก');
  await registrationIdInput.fill(stagedNationalId);
  await page.getByText('พบข้อมูลที่บริษัทเตรียมไว้ เติมข้อมูลสำเร็จ', { exact: true }).waitFor();
  const pinInputs = page.locator('input[autocomplete="new-password"]');
  await pinInputs.nth(0).fill('246801');
  await pinInputs.nth(1).fill('246801');
  await page.locator('#pdpa').check();
  const registerButton = page.getByRole('button', { name: 'Register Account', exact: true });
  await registerButton.waitFor();
  await page.getByText('ข้อมูลครบถ้วน พร้อมลงทะเบียนบัญชี', { exact: true }).waitFor();
  if (!(await registerButton.isEnabled())) throw new Error('Completed staged registration form did not enable');
  await registerButton.click();
}

async function assertA11y(page, label, scope) {
  let builder = new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
  if (scope) builder = builder.include(scope);
  const results = await builder.analyze();
  if (results.violations.length > 0) {
    const summary = results.violations.map((violation) => `${violation.id}(${violation.nodes.length})`).join(', ');
    const details = results.violations.flatMap((violation) => violation.nodes.slice(0, 20).map((node) =>
      `${violation.id} ${node.target.join(' ')}: ${(node.failureSummary || '').replace(/\s+/g, ' ').trim()}`
    )).join('\n');
    throw new Error(`${label} accessibility failed: ${summary}\n${details}`);
  }
}

async function assertDialogFitsViewport(page, selector, label) {
  const result = await page.locator(selector).evaluate((dialog) => {
    const rect = dialog.getBoundingClientRect();
    const testX = rect.left + Math.min(rect.width / 2, 80);
    const testY = rect.top + Math.min(6, rect.height / 2);
    const topElement = document.elementFromPoint(testX, testY);
    return {
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      left: rect.left,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      isTopmost: Boolean(topElement && dialog.contains(topElement)),
    };
  });
  const outsideViewport = result.top < 0 || result.left < 0
    || result.right > result.viewportWidth || result.bottom > result.viewportHeight;
  if (outsideViewport) throw new Error(`${label} is outside the viewport: ${JSON.stringify(result)}`);
  if (!result.isTopmost) throw new Error(`${label} is covered by another page element`);
}

async function refreshData(page, name, ...paths) {
  const button = page.getByRole('button', { name, exact: true, disabled: false });
  await button.waitFor();
  const responses = paths.map(path => page.waitForResponse(response =>
    new URL(response.url()).pathname.endsWith(path) && response.request().method() !== 'OPTIONS' && response.ok()
  ));
  await button.click();
  await Promise.all(responses);
  await button.waitFor();
}

async function assertDirectoryIdle(page, buttonName) {
  await page.getByRole('button', { name: buttonName, exact: true, disabled: false }).waitFor();
  let reads = 0;
  const onRequest = request => {
    if (request.url().endsWith('/rpc/admin_get_directory_page') && request.method() === 'POST') reads++;
  };
  page.on('request', onRequest);
  try {
    await page.clock.fastForward(125_000);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    if (reads) throw new Error(`${buttonName} unexpectedly polled the directory while idle`);
    await refreshData(page, buttonName, '/rpc/admin_get_directory_page');
    if (reads !== 1) throw new Error(`${buttonName} issued ${reads} directory reads per click`);
  } finally {
    page.off('request', onRequest);
  }
}

async function assertAdminAuditHistory(page) {
  const reviewer = { id: adminId, name: 'อารีย์ ผู้อนุมัติ' };
  const editor = { id: '10000000-0000-4000-8000-000000000003', name: 'สมชาย ผู้แก้ไข' };
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
  const day = offset => new Date(Date.parse(today) + offset * 86400000).toISOString().slice(0, 10);
  const at = time => today + 'T' + time + 'Z';
  const approval = {
    id: pinRequestId, action: 'PIN_REQUEST_ACCEPTED', category: 'PIN', status: 'APPROVED',
    actor_id: reviewer.id, actor_name: reviewer.name, actor_role: 'ADMIN', created_at: at('03:13:22'),
    target_id: userId, target_name: 'ผู้ขอทดสอบ', vendor_name: 'บริษัททดสอบ', reference: 'ABCD1234', details: {},
    pin: {
      state: 'APPROVED', reviewer_name: reviewer.name, requested_at: at('03:10:00'),
      reviewed_at: at('03:13:22'), expires_at: at('03:43:22'),
      mail_attempt_at: at('03:13:23'), mailed_at: at('03:13:25'),
      activity: [
        { at: at('03:10:02'), action: 'EMAIL_SENT', flow: 'PIN_REQUEST', count: 2 },
        { at: at('03:13:25'), action: 'EMAIL_SENT', flow: 'PIN_RESULT', count: 1 },
        { at: at('03:15:00'), action: 'AUTH_TEMP_PIN_SUCCEEDED' },
        { at: at('03:16:00'), action: 'PIN_CHANGED' },
      ],
    },
  };
  const notifications = [
    {
      id: 'b100abcd-0000-4000-8000-000000000001', action: 'LINE_UNCONFIRMED', category: 'LINE', status: 'UNCONFIRMED',
      created_at: at('03:10:03'), actor_id: null, actor_name: 'ระบบอัตโนมัติ', actor_role: 'SYSTEM',
      target_id: userId, target_name: approval.target_name, pin: null, attention_reason: 'DELIVERY_UNKNOWN',
      details: { flow: 'PIN_REQUEST', audience: 'GROUP', target_count: 1 }, reference: 'B100ABCD',
    },
    {
      id: 'c100abcd-0000-4000-8000-000000000002', action: 'EMAIL_SENT', category: 'EMAIL', status: 'SUCCESS',
      created_at: at('03:13:25'), actor_id: reviewer.id, actor_name: reviewer.name, actor_role: 'ADMIN',
      target_id: userId, target_name: approval.target_name, pin: null,
      details: { flow: 'PIN_RESULT', audience: 'APPLICANT', target_count: 1 }, reference: 'C100ABCD',
    },
  ];
  const edits = Array.from({ length: 18 }, (_, index) => ({
    id: `80000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    action: 'EDIT_USER', category: 'USERS', status: 'SUCCESS', actor_role: 'ADMIN',
    actor_id: editor.id, actor_name: editor.name, created_at: day(-1) + 'T03:00:00Z',
    target_id: `90000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    target_name: `พนักงานคนที่ ${index + 1}`, vendor_name: 'บริษัททดสอบ', reference: null,
    details: { changed_fields: ['vendor_id'] }, pin: null,
  }));
  const history = [notifications[1], approval, notifications[0], ...edits];
  const rpc = '/rpc/admin_get_audit_history_v2';
  let failNextHistory = false;
  await page.route('**' + rpc, route => {
    if (route.request().method() === 'OPTIONS') return json(route, {});
    if (failNextHistory) {
      failNextHistory = false;
      return json(route, { message: 'Test failure' }, 503);
    }
    const {
      category_param, page_param, page_size_param, status_param, attention_only_param,
      person_param, actor_param, actor_role_param, date_from_param, date_to_param, search_param, actions_param,
    } = route.request().postDataJSON();
    const rows = history.filter(row => {
      const date = row.created_at.slice(0, 10);
      if ((date_from_param && date < date_from_param) || (date_to_param && date > date_to_param)) return false;
      if (person_param && person_param !== row.target_id && person_param !== row.actor_id) return false;
      if (actor_param && actor_param !== row.actor_id) return false;
      if (actor_role_param !== 'ALL' && actor_role_param !== row.actor_role) return false;
      if (status_param !== 'ALL' && status_param !== row.status) return false;
      if (search_param && !actions_param?.includes(row.action)
        && ![row.actor_name, row.target_name, row.reference].some(text => text?.includes(search_param))) return false;
      if (category_param === 'PIN_REQUESTS') return Boolean(row.pin);
      if (category_param === 'NOTIFICATIONS') return ['EMAIL', 'LINE'].includes(row.category);
      if (category_param === 'DIRECTORY') return ['USERS', 'PIN'].includes(row.category);
      return category_param === 'ALL' || category_param === row.category;
    });
    const flagged = rows.filter(row => row.attention_reason);
    const results = attention_only_param ? flagged : rows;
    const offset = (page_param - 1) * page_size_param;
    return json(route, {
      rows: results.slice(offset, offset + page_size_param), total: results.length,
      attention_count: flagged.length,
      today: { date: today, total: 3, pin_requests: 1, notifications: 2, attention: 1, critical: 0 },
      page: page_param, page_size: page_size_param, actors: [reviewer, editor],
    });
  });
  const button = name => page.getByRole('button', { name, exact: typeof name === 'string' });
  const select = name => page.getByRole('combobox', { name, exact: true });
  const range = (first, last, total) =>
    page.getByText(`กำลังแสดง ${first}–${last} จาก ${total} รายการ`).first().waitFor();
  const category = select('หมวดหมู่');
  const pageSize = select('รายการต่อหน้า');
  const role = select('ประเภทผู้ดำเนินการ');
  const clear = button('ล้างตัวกรอง');
  const reviewerLink = button('ดูประวัติของ ' + reviewer.name).first();
  const pinDetails = button(/^ดูรายละเอียด.*#ABCD1234/);
  const dialog = page.getByRole('dialog');
  const defaults = {
    page_param: 1, actor_role_param: 'ALL', person_param: null, actor_param: null, category_param: 'ALL',
    date_from_param: null, date_to_param: null, status_param: 'ALL', attention_only_param: false, search_param: '',
  };
  const change = async (trigger, expected) => {
    const [request] = await Promise.all([
      page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith(rpc)
        && (!expected.search_param || req.postDataJSON().search_param === expected.search_param)),
      trigger(),
    ]);
    const params = request.postDataJSON();
    for (const [key, value] of Object.entries(expected)) {
      if (params[key] !== value) throw new Error(`Audit ${key} expected ${value}, got ${params[key]}`);
    }
    await (await request.response()).finished();
    return params;
  };
  const closeDialog = async opener => {
    if (!await dialog.evaluate(element => element.contains(document.activeElement))) {
      throw new Error('Audit detail focus was left outside the dialog');
    }
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await opener.and(page.locator(':focus')).waitFor();
  };

  await change(() => button(/Audit Log/i).click(), { ...defaults, page_size_param: 20 });
  await page.getByRole('heading', { name: 'ประวัติระบบ', level: 2 }).waitFor();
  await range(1, 20, 21);
  await pinDetails.waitFor();
  await page.getByText('อนุมัติคำขอรีเซต PIN', { exact: true }).waitFor();
  await reviewerLink.waitFor();
  if (await clear.isVisible()) throw new Error('Unfiltered history has a clear-filter action');
  await change(() => button('เฉพาะแอดมิน').click(), { ...defaults, actor_role_param: 'ADMIN' });
  await range(1, 20, 20);
  await change(() => button('เฉพาะแอดมิน').click(), defaults);
  await range(1, 20, 21);
  const header = page.getByText('วันที่และเวลา', { exact: true });
  await header.evaluate(element => window.scrollBy({ top: element.getBoundingClientRect().top + 120, behavior: 'instant' }));
  const headerBox = await header.boundingBox();
  if (!headerBox || headerBox.y < 0 || headerBox.y > 45) throw new Error('Audit column headings must stay visible while scrolling');
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));

  await button('แบบกระชับ').click();
  if (await button('แบบกระชับ').getAttribute('aria-pressed') !== 'true') throw new Error('Compact mode not selected');
  if (await page.getByRole('checkbox', { name: /รีเฟรชอัตโนมัติ/ }).count()) {
    throw new Error('Audit refresh must be manual');
  }
  await change(() => button('หน้าถัดไป').click(), { page_param: 2 });
  await range(21, 21, 21);
  await change(() => button('รีเฟรชประวัติ').click(), { ...defaults, page_param: 2, page_size_param: 20 });
  await range(21, 21, 21);
  await page.getByText('พนักงานคนที่ 18', { exact: true }).waitFor();
  await page.getByText('แก้ไขข้อมูลผู้ใช้งาน', { exact: true }).waitFor();
  for (const size of [50, 100, 20]) {
    await change(() => pageSize.selectOption(String(size)), { page_param: 1, page_size_param: size });
    await range(1, Math.min(21, size), 21);
  }

  for (const [label, category, total, attention = false] of [
    ['กิจกรรมวันนี้', 'ALL', 3],
    ['คำขอรีเซต PIN วันนี้', 'PIN_REQUESTS', 1],
    ['การแจ้งเตือนวันนี้', 'NOTIFICATIONS', 2],
    ['รายการที่ควรตรวจสอบวันนี้', 'ALL', 1, true],
  ]) {
    await button(label).getByText(String(total), { exact: true }).waitFor();
    await change(() => button(label).click(), {
      ...defaults, date_from_param: today, date_to_param: today,
      category_param: category, attention_only_param: attention,
    });
    await range(1, total, total);
    if (await button(label).getAttribute('aria-pressed') !== 'true') throw new Error('Inactive audit card: ' + label);
  }
  await change(() => clear.click(), defaults);
  await range(1, 20, 21);
  for (const [label, start, end, total] of [
    ['เมื่อวาน', day(-1), day(-1), 18],
    ['วันนี้', today, today, 3],
    ['7 วันที่ผ่านมา', day(-6), today, 21],
    ['30 วันที่ผ่านมา', day(-29), today, 21],
    ['ทั้งหมด', null, null, 21],
  ]) {
    await change(() => button(label).click(), { ...defaults, date_from_param: start, date_to_param: end });
    await range(1, Math.min(20, total), total);
  }
  await change(() => role.selectOption('SYSTEM'), { actor_role_param: 'SYSTEM' });
  await range(1, 1, 1);
  await change(() => button('ลบตัวกรอง ระบบอัตโนมัติ').click(), defaults);
  await range(1, 20, 21);
  const reviewOnly = button('เฉพาะรายการที่ควรตรวจสอบ');
  await change(() => reviewOnly.click(), { attention_only_param: true });
  await range(1, 1, 1);
  const lineDetails = button(/^ดูรายละเอียด.*LINE.*#B100ABCD/);
  await lineDetails.click();
  await dialog.getByText('คำขอรีเซต PIN ใหม่ · ผู้รับ กลุ่ม LINE').first().waitFor();
  await dialog.getByText('ผู้รับอาจได้รับข้อความแล้ว ควรตรวจสอบก่อนส่งซ้ำ').first().waitFor();
  await assertA11y(page, 'audit notification review');
  await closeDialog(lineDetails);
  await change(() => reviewOnly.click(), defaults);
  await range(1, 20, 21);

  await category.selectOption('PIN');
  await range(1, 1, 1);
  await role.selectOption('ADMIN');
  await select('ผู้ดำเนินการ').selectOption(reviewer.id);
  await select('ผลการดำเนินการ').selectOption('APPROVED');
  await button('กำหนดเอง').click();
  await page.getByLabel('ตั้งแต่วันที่').fill(day(-1));
  await page.getByLabel('ถึงวันที่').fill(today);
  const query = await change(() => page.getByLabel('ค้นหาประวัติ').fill('อนุมัติ'), {
    category_param: 'PIN', actor_param: reviewer.id, actor_role_param: 'ADMIN', status_param: 'APPROVED',
    date_from_param: day(-1), date_to_param: today, page_param: 1, search_param: 'อนุมัติ',
  });
  if (!query.actions_param?.includes(approval.action)) throw new Error('Audit search missed Thai action matching');
  await pinDetails.click();
  for (const text of [
    'ลำดับเหตุการณ์', 'รับคำขอรีเซต PIN', 'ส่งอีเมลแจ้งแอดมินแล้ว 2 ราย',
    `อนุมัติโดย ${reviewer.name}`, 'ส่งอีเมลแจ้งผลแล้ว', 'ตั้ง PIN ใหม่แล้ว',
  ]) await dialog.getByText(text).first().waitFor();
  await assertA11y(page, 'desktop audit history with PIN details');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: async text => { window.copiedReference = text; } },
    });
  });
  await dialog.getByRole('button', { name: 'คัดลอกเลขอ้างอิง' }).click();
  const copied = await page.evaluate(() => {
    const value = window.copiedReference;
    delete navigator.clipboard;
    delete window.copiedReference;
    return value;
  });
  if (copied !== '#' + approval.reference) throw new Error('Audit copied an unexpected reference');
  await change(() => dialog.getByRole('button', { name: 'ดูประวัติทั้งหมดของผู้ใช้นี้' }).click(),
    { ...defaults, person_param: userId });
  await dialog.waitFor({ state: 'hidden' });
  await range(1, 3, 3);
  await page.getByRole('heading', { name: 'ประวัติของ ' + approval.target_name, exact: true }).waitFor();
  await change(() => clear.click(), defaults);
  await range(1, 20, 21);
  await change(() => reviewerLink.click(), { ...defaults, person_param: reviewer.id });
  await range(1, 2, 2);

  await button('กำหนดเอง').click();
  await page.getByLabel('ถึงวันที่').fill(today);
  await page.getByLabel('ตั้งแต่วันที่').fill(day(1));
  await page.getByText('วันที่เริ่มต้นต้องไม่อยู่หลังวันที่สิ้นสุด').waitFor();
  if (await pinDetails.count()) throw new Error('Invalid filter showed stale audit results');
  await change(() => clear.click(), defaults);
  await range(1, 20, 21);
  await page.getByText('พนักงานคนที่ 1', { exact: true }).waitFor();

  await button(/Vendors & Users/i).click();
  await change(() => button('ประวัติ').click(), { category_param: 'DIRECTORY' });
  await pinDetails.waitFor();
  if (await category.inputValue() !== 'DIRECTORY') throw new Error('Directory audit shortcut lost its default filter');

  await page.setViewportSize({ width: 320, height: 800 });
  await change(() => button('ประวัติระบบ').click(), defaults);
  await pinDetails.waitFor();
  const checkWidth = async () => {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 2) throw new Error(`Mobile audit history has ${overflow}px horizontal overflow`);
  };
  await checkWidth();
  await assertA11y(page, 'mobile audit history');
  await change(() => button('เฉพาะคำขอรีเซต PIN').click(), { category_param: 'PIN_REQUESTS' });
  await range(1, 1, 1);
  await change(() => button('รีเฟรชประวัติ').click(), { category_param: 'PIN_REQUESTS', page_param: 1 });
  await range(1, 1, 1);
  await pinDetails.click();
  await dialog.getByText('ตั้ง PIN ใหม่แล้ว').waitFor();
  await checkWidth();
  await assertA11y(page, 'mobile PIN timeline');
  await closeDialog(pinDetails);
  await button(/^ตัวกรอง/).click();
  await checkWidth();
  await select('ผลการดำเนินการ').selectOption('REJECTED');
  await page.getByText('ไม่พบรายการ', { exact: true }).waitFor();
  failNextHistory = true;
  await clear.click();
  await page.getByText('โหลดประวัติไม่สำเร็จ').waitFor();
  await button(/ลองอีกครั้ง/).click();
  await pinDetails.waitFor();
  if (await button(/^ตัวกรอง/).getAttribute('aria-expanded') === 'true') await button(/^ตัวกรอง/).click();
}

const server = await preview({ preview: { host: '127.0.0.1', port, strictPort: true }, logLevel: 'error' });
let browser;
try {
  browser = await chromium.launch({ headless: true });

  const pinContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const pinPage = await pinContext.newPage();
  await installMocks(pinPage);
  await pinPage.goto(appUrl, { waitUntil: 'domcontentloaded' });
  await pinPage.getByRole('button', { name: 'ลืม PIN?' }).click();
  await pinPage.locator('form input[inputmode=numeric]').fill(userNationalId);
  await pinPage.locator('form input[type=email]').fill('requester@example.org');
  await pinPage.getByRole('button', { name: 'ส่งคำขอรีเซต PIN' }).click();
  await pinPage.getByText('PIN เดิมยังใช้ได้จนกว่าแอดมินจะอนุมัติ').waitFor();
  await login(pinPage, adminNationalId, appUrl + '/?pinRequest=' + pinRequestId);
  const approve = pinPage.getByRole('button', { name: 'อนุมัติและรีเซต PIN' });
  await approve.waitFor();
  if (await approve.isEnabled()) throw new Error('Approval enabled before identity confirmation');
  await pinPage.getByText('requester@example.org', { exact: true }).waitFor();
  await pinPage.getByRole('checkbox', { name: /ตรวจตัวตนผู้ขอ/ }).check();
  await approve.click();
  await pinPage.getByText(/ส่งอีเมลแจ้งผู้ขอแล้ว/).waitFor();
  const emptyInbox = pinPage.getByText('ไม่มีคำขอรอดำเนินการ');
  await emptyInbox.waitFor();

  // A new request arrives while Overview is open. A second administrator
  // handles it just before the first administrator confirms the reset.
  const inbox = pinPage.getByRole('button', { name: /^คำขอรีเซต PIN/ });
  const reloadInbox = pinPage.getByRole('button', { name: 'โหลดคำขอรีเซต PIN ใหม่' });
  await inbox.click();
  const nextRequest = {
    id: '70000001-0000-4000-8000-000000000004', state: 'WAITING', name: 'ผู้ขอรายใหม่',
    maskedId: '133••••••7891', requestedAt: new Date().toISOString(), email: 'next@example.org',
  };
  let requests = [nextRequest];
  const decisions = [];
  await pinPage.route('**/api/set-auth-pin', route => {
    const { action, requestId, identityVerified } = route.request().postDataJSON();
    if (action === 'list-pin-requests') return json(route, { requests });
    if (!requests.length || requestId !== requests[0].id) return json(route, {}, 400);
    decisions.push(action);
    requests = [];
    if (action === 'approve-pin-request' && identityVerified) return json(route, {}, 409);
    if (action === 'reject-pin-request') return json(route, { ok: true });
    if (action === 'resend-pin-result') return json(route, { ok: true, emailSent: true });
    return json(route, {}, 400);
  });
  await inbox.click();
  await pinPage.getByText(nextRequest.email, { exact: true }).waitFor();
  await pinPage.getByRole('checkbox', { name: /ตรวจตัวตนผู้ขอ/ }).check();
  await approve.click();
  await pinPage.getByText('คำขอหมดอายุหรือมีผู้ดำเนินการแล้ว').waitFor();
  await approve.waitFor({ state: 'detached' });
  await pinPage.getByRole('button', { name: /^คำขอรีเซต PIN \(0\)/ }).waitFor();

  requests = [{ ...nextRequest, id: '70000002-0000-4000-8000-000000000005' }];
  await reloadInbox.click();
  await approve.waitFor();
  if (await approve.isEnabled()) throw new Error('Previous verification leaked into a new request');
  pinPage.once('dialog', dialog => dialog.accept());
  await pinPage.getByRole('button', { name: 'ปฏิเสธ', exact: true }).click();
  await pinPage.getByText('ปฏิเสธคำขอแล้ว PIN เดิมยังใช้ได้').waitFor();
  await emptyInbox.waitFor();

  requests = [{ ...nextRequest, state: 'APPROVED', busy: true, expiresAt: new Date(Date.now() + 600000).toISOString() }];
  await reloadInbox.click();
  const resend = pinPage.getByRole('button', { name: 'ส่งอีเมลแจ้งผลซ้ำ' });
  await resend.waitFor();
  if (await resend.isEnabled() || await approve.count()) throw new Error('Incorrect actions during email cooldown');
  requests[0].busy = false;
  await reloadInbox.click();
  await resend.click();
  await pinPage.getByText('ส่งอีเมลแจ้งผลแล้ว เวลา PIN หมดอายุยังคงเดิม').waitFor();
  await emptyInbox.waitFor();
  if (decisions.join(',') !== 'approve-pin-request,reject-pin-request,resend-pin-result') {
    throw new Error('Unexpected PIN decision or duplicate reset during retry');
  }
  await pinContext.close();

  const invitationContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const invitationPage = await invitationContext.newPage();
  const invitationChecks = await installMocks(invitationPage, { invitationRequired: true });
  await invitationPage.goto(appUrl, { waitUntil: 'domcontentloaded' });
  await invitationPage.getByRole('button', { name: 'ลงทะเบียน', exact: true }).click();
  await invitationPage.getByPlaceholder('เลขบัตรประจำตัวประชาชน 13 หลัก').fill(stagedNationalId);
  await invitationPage.getByLabel('รหัสเชิญจากเจ้าหน้าที่ Safety').waitFor();
  if (invitationChecks.stagedPrepareRequests !== 0) throw new Error('Staged registration started without proof');
  await invitationPage.getByLabel('รหัสเชิญจากเจ้าหน้าที่ Safety').fill('abcdef0123456789abcdef0123456789');
  await invitationPage.getByLabel('PIN เริ่มต้น 6 หลักท้ายบัตร').fill(stagedNationalId.slice(-6));
  await invitationPage.getByRole('button', { name: 'ตรวจสอบ', exact: true }).click();
  await invitationPage.getByText('พบข้อมูลที่บริษัทเตรียมไว้ เติมข้อมูลสำเร็จ', { exact: true }).waitFor();
  await invitationPage.goto(`${appUrl}/verify?induction=${profile('USER').induction_verification_token}`, {
    waitUntil: 'domcontentloaded',
  });
  await invitationPage.getByText('ผู้ใช้ทดสอบระบบ', { exact: true }).waitFor();
  await invitationPage.route('**/rpc/verify_induction_pass_token', route =>
    json(route, [{ is_active: false, name: 'ผู้ใช้ทดสอบระบบ' }]), { times: 1 });
  await refreshData(invitationPage, 'รีเฟรชสถานะบัตร', '/rpc/verify_induction_pass_token');
  await invitationPage.getByRole('heading', { name: 'Account Suspended' }).waitFor();
  await refreshData(invitationPage, 'รีเฟรชสถานะบัตร', '/rpc/verify_induction_pass_token');
  await invitationPage.getByRole('heading', { name: 'AUTHORIZED' }).waitFor();
  await invitationContext.close();

  const userContext = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true, reducedMotion: 'reduce' });
  const userPage = await userContext.newPage();
  const userAuthDiagnostics = await installMocks(userPage);
  userPage.on('dialog', (dialog) => dialog.accept());
  await userPage.goto(appUrl, { waitUntil: 'domcontentloaded' });
  await userPage.getByRole('button', { name: 'ลงทะเบียน', exact: true }).click();
  await userPage.getByRole('heading', { name: 'Create Account', exact: false }).waitFor();
  const registrationIdInput = userPage.getByPlaceholder('เลขบัตรประจำตัวประชาชน 13 หลัก');
  const registrationNameInput = userPage.getByPlaceholder('Full Name (EN/TH)');
  const registrationAgeInput = userPage.locator('input[type="number"]').first();
  await registrationIdInput.fill(stagedNationalId);
  await userPage.getByText('พบข้อมูลที่บริษัทเตรียมไว้ เติมข้อมูลสำเร็จ', { exact: true }).waitFor();
  if (await registrationNameInput.inputValue() !== 'ผู้ใช้ที่บริษัทเตรียมไว้') throw new Error('Staged registration did not auto-fill the name');
  if (await registrationAgeInput.inputValue() !== '42') throw new Error('Staged registration did not auto-fill the age');
  if (await registrationNameInput.isEditable()) throw new Error('Staged administrator name is editable');
  if (userAuthDiagnostics.stagedPrepareRequests !== 1) throw new Error('Staged registration did not prepare its Auth identity exactly once');
  if (userAuthDiagnostics.registrationStatusRequests < 1) throw new Error('Registration did not use the server status boundary');
  if (userAuthDiagnostics.directIdentityRpcRequests !== 0) throw new Error('Browser called the identity lookup RPC directly');
  if (userAuthDiagnostics.stagedSignupRequests !== 0) throw new Error('Staged registration exposed client-side sign-up fallback');
  if (userAuthDiagnostics.stagedTokenRequests !== 0) throw new Error('Staged registration still exposed a client-side password probe');

  await registrationIdInput.fill('');
  if (await registrationNameInput.inputValue() !== '') throw new Error('Changing a staged identity retained the old name');
  await registrationIdInput.fill(unknownNationalId);
  await userPage.getByText('ไม่พบประวัติ กรุณากรอกข้อมูลเพื่อลงทะเบียนใหม่', { exact: true }).waitFor();

  await registrationIdInput.fill(userNationalId);
  await userPage.getByRole('heading', { name: 'Welcome Back', exact: false }).waitFor();
  if (await userPage.getByPlaceholder('13-digit National ID').inputValue() !== userNationalId) throw new Error('Registered identity was not transferred to login');
  await userPage.getByRole('button', { name: 'ลงทะเบียน', exact: true }).click();
  await userPage.getByRole('heading', { name: 'Create Account', exact: false }).waitFor();
  await registrationIdInput.fill('');
  const registrationVendorSelect = userPage.locator('select[required]').filter({ has: userPage.locator('option[value="OTHER"]') });
  const registrationVendorSearch = userPage.getByLabel('ค้นหาชื่อบริษัท');
  await registrationVendorSearch.fill('บริษัท');
  await userPage.getByText('พิมพ์ค้นหาแล้ว กรุณาเลือกบริษัทจากรายการด้านบนอีกครั้ง', { exact: true }).waitFor();
  await registrationVendorSelect.selectOption('OTHER');
  await userPage.locator('input[autocomplete="organization"]').fill('บริษัททดสอบ');
  await userPage.getByText('พบบริษัทนี้ในระบบแล้ว', { exact: true }).waitFor();
  await userPage.getByRole('button', { name: 'เลือกบริษัทนี้', exact: true }).click();
  if (await registrationVendorSelect.inputValue() !== vendorId) throw new Error('Registration did not reuse the existing vendor');
  await assertA11y(userPage, 'mobile registration vendor duplicate guard');
  await userPage.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true }).click();
  await login(userPage, userNationalId);
  await userPage.getByRole('heading', { name: 'ผู้ใช้ทดสอบระบบ', exact: true }).waitFor();
  await refreshData(userPage, 'รีเฟรชข้อมูลและสิทธิ์การอบรม', '/users', '/work_permits', '/user_training_access',
    '/rpc/get_my_supplier_outsource_status', '/rpc/get_public_feature_flags');
  await userPage.setViewportSize({ width: 320, height: 700 });
  if (await userPage.evaluate(() => document.documentElement.scrollWidth > innerWidth)) {
    throw new Error('User dashboard overflows a narrow mobile screen');
  }
  await userPage.setViewportSize({ width: 390, height: 844 });
  await userPage.getByRole('button', { name: 'ดูบัตร', exact: true }).first().click();
  await refreshData(userPage, 'รีเฟรชข้อมูลบัตร', '/rpc/get_my_supplier_outsource_status');
  await userPage.getByRole('button', { name: 'Back', exact: true }).click();
  await userPage.getByRole('button', { name: 'History', exact: true }).first().click();
  await userPage.getByText('INDUCTION', { exact: true }).waitFor();
  await userPage.route('**/rest/v1/exam_history?*', route => json(route, { message: 'Offline' }, 400), { times: 1 });
  await userPage.getByRole('button', { name: 'รีเฟรชประวัติการสอบ' }).click();
  await userPage.getByRole('alert').filter({ hasText: 'กำลังแสดงข้อมูลเดิม' }).waitFor();
  await userPage.getByText('INDUCTION', { exact: true }).waitFor();
  await refreshData(userPage, 'รีเฟรชประวัติการสอบ', '/exam_history');
  await userPage.getByRole('button', { name: 'Back', exact: true }).click();
  await userPage.getByRole('button', { name: 'แก้ไขข้อมูลส่วนตัว' }).click();
  if (await userPage.getByRole('button', { name: 'รีเฟรชข้อมูลและสิทธิ์การอบรม', disabled: false }).count()) {
    throw new Error('Profile refresh available during editing');
  }
  const profileVendor = userPage.getByLabel('บริษัทของฉัน');
  await userPage.getByRole('searchbox', { name: 'ค้นหาชื่อบริษัท' }).fill('  nOrThErN  ');
  if (await profileVendor.inputValue() !== vendorId) throw new Error('Company search changed the existing profile affiliation');
  await profileVendor.selectOption(alternateVendor.id);
  const profileSave = userPage.waitForRequest((request) => request.method() === 'PATCH' && new URL(request.url()).pathname === '/rest/v1/users');
  await userPage.getByRole('button', { name: 'Save', exact: true }).click();
  if ((await profileSave).postDataJSON().vendor_id !== alternateVendor.id) throw new Error('Profile did not save the selected company ID');
  await userPage.getByRole('button', { name: 'แก้ไขข้อมูลส่วนตัว' }).waitFor();
  await userPage.getByText(alternateVendor.name, { exact: true }).first().waitFor();
  await userPage.getByText('Supplier & Outsource', { exact: true }).first().waitFor();
  const readinessRegion = userPage.getByRole('region', { name: 'พร้อมเข้าพื้นที่', exact: true });
  await readinessRegion.waitFor();
  await readinessRegion.getByText('พร้อม 2 จาก 2 ประเภท', { exact: true }).waitFor();
  await readinessRegion.getByText('ผู้รับเหมา (Contractor)', { exact: true }).waitFor();
  await readinessRegion.getByText('Supplier & Outsource', { exact: true }).waitFor();
  const localStorageValues = await userPage.evaluate(() => Object.values(localStorage));
  if (localStorageValues.some((value) => value.includes(userNationalId))) {
    throw new Error('National ID was persisted in localStorage after login');
  }
  if (await userPage.evaluate(() => localStorage.getItem('safety_pass_current_user') !== null)) {
    throw new Error('Legacy PII profile cache was retained after login');
  }
  if (await userPage.evaluate(() => sessionStorage.getItem('safety_pass_auth_session') === null)) {
    throw new Error('Auth session was not stored in sessionStorage');
  }
  const assertNoAutomaticLiffRequests = () => {
    const requestCount = userAuthDiagnostics.liffManifestRequests
      + userAuthDiagnostics.lineApiRequests
      + userAuthDiagnostics.lineLoginRequests;
    if (requestCount !== 0) {
      throw new Error('LIFF initialized before the user explicitly requested a LINE profile sync');
    }
  };
  assertNoAutomaticLiffRequests();
  await userPage.getByRole('button', { name: 'ซิงค์รูปโปรไฟล์จาก LINE' }).last().click();
  await userPage.getByText('การ Sync รูป LINE ใช้ได้บนเว็บไซต์หลักเท่านั้น', { exact: true }).waitFor();
  assertNoAutomaticLiffRequests();
  await assertA11y(userPage, 'mobile user dashboard');

  const starts = [];
  const onExamStart = request => {
    if (request.method() === 'POST' && request.url().endsWith('/rpc/record_my_exam_start')) starts.push(request.postDataJSON());
  };
  userPage.on('request', onExamStart);
  await userPage.getByRole('button', { name: /สอบใหม่ \/ Retake/i }).click();
  await userPage.getByText('คู่มือความปลอดภัย', { exact: true }).waitFor();
  if (starts.length) throw new Error('Question preload incorrectly counted as exam start');
  await userPage.locator('input[type="checkbox"]').check();
  const started = userPage.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/rpc/record_my_exam_start'));
  await userPage.getByRole('button', { name: /เริ่มทำข้อสอบ/ }).click();
  await started;
  await userPage.getByText(/^คำถามทดสอบ \d+$/, { exact: true }).first().waitFor();
  await userPage.getByText('คำตอบ ก', { exact: true }).first().click();
  await userPage.reload({ waitUntil: 'domcontentloaded' });
  assertNoAutomaticLiffRequests();
  await userPage.getByRole('button', { name: /สอบใหม่ \/ Retake/i }).click();
  await userPage.getByText('พบข้อสอบที่ยังทำไม่เสร็จ', { exact: true }).waitFor();
  await userPage.getByRole('button', { name: /กลับไปทำต่อ/ }).click();
  await userPage.getByText(/^คำถามทดสอบ \d+$/, { exact: true }).first().waitFor();
  await assertA11y(userPage, 'mobile resumed exam');
  if (starts.length !== 1 || Object.keys(starts[0]).join() !== 'exam_type_param' || starts[0].exam_type_param !== 'SUPPLIER_OUTSOURCE') {
    throw new Error('Unexpected exam start audit after resume');
  }
  userPage.off('request', onExamStart);
  for (let pageIndex = 0; pageIndex < 4; pageIndex++) {
    const choices = userPage.getByText('คำตอบ ก', { exact: true });
    for (let index = 0; index < 5; index++) await choices.nth(index).click();
    if (pageIndex < 3) await userPage.getByRole('button', { name: /Next Page/i }).click();
  }
  const examCalls = [];
  userPage.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (request.method() === 'POST' && /\/(submit_safety_exam|get_my_supplier_outsource_status|notify-supplier-outsource)$/.test(path)) {
      examCalls.push(path.split('/').pop());
    }
  });
  await userPage.getByRole('button', { name: /Submit Exam/i }).click();
  await userPage.getByRole('button', { name: /Get Card/i }).click();
  await userPage.getByRole('heading', { name: 'Supplier & Outsource Pass', exact: true }).waitFor();
  if (examCalls[0] !== 'submit_safety_exam' || examCalls.length !== 3 || new Set(examCalls).size !== 3) {
    throw new Error('Expected one submission, one status read and one notification after passing the exam');
  }
  await userContext.close();

  const registrationContext = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const registrationPage = await registrationContext.newPage();
  const registrationDiagnostics = await installMocks(registrationPage);
  await submitStagedRegistration(registrationPage);
  await registrationPage.getByRole('heading', { name: 'ผู้ใช้ที่บริษัทเตรียมไว้', exact: true }).waitFor();
  if (registrationDiagnostics.completedRegistrationRequests !== 1) {
    throw new Error('Staged registration did not commit exactly once');
  }
  if (registrationDiagnostics.pinUpgradeRequests !== 1) {
    throw new Error('Staged registration did not finalize its PIN exactly once');
  }
  await registrationContext.close();

  const registrationRetryContext = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const registrationRetryPage = await registrationRetryContext.newPage();
  const registrationRetryDiagnostics = await installMocks(registrationRetryPage, { failFirstPinUpgrade: true });
  await submitStagedRegistration(registrationRetryPage);
  await registrationRetryPage.getByRole('heading', { name: 'Secure Your Account', exact: true }).waitFor();
  await registrationRetryPage.getByText(
    'ลงทะเบียนข้อมูลสำเร็จแล้ว แต่ยังตั้ง PIN ไม่สำเร็จ กรุณาตั้ง PIN อีกครั้งเพื่อเข้าใช้งาน',
    { exact: true },
  ).waitFor();
  if (registrationRetryDiagnostics.completedRegistrationRequests !== 1
      || registrationRetryDiagnostics.pinUpgradeRequests !== 1) {
    throw new Error('Interrupted registration did not preserve its committed profile for PIN retry');
  }
  const retryPinInputs = registrationRetryPage.locator('input[autocomplete="new-password"]');
  await retryPinInputs.nth(0).fill('246801');
  await retryPinInputs.nth(1).fill('246801');
  await registrationRetryPage.getByRole('button', { name: /บันทึก PIN และเข้าใช้งาน/ }).click();
  await registrationRetryPage.getByRole('heading', { name: 'ผู้ใช้ที่บริษัทเตรียมไว้', exact: true }).waitFor();
  if (registrationRetryDiagnostics.pinUpgradeRequests !== 2) {
    throw new Error('Interrupted registration PIN was not retryable');
  }
  await registrationRetryContext.close();

  const legacyContext = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const legacyPage = await legacyContext.newPage();
  const legacyDiagnostics = await installMocks(legacyPage, { requirePinUpgrade: true });
  await login(legacyPage, userNationalId);
  await legacyPage.getByRole('heading', { name: 'Secure Your Account', exact: true }).waitFor();
  if (await legacyPage.getByRole('heading', { name: 'ผู้ใช้ทดสอบระบบ', exact: true }).count()) {
    throw new Error('Legacy PIN session reached the application before PIN upgrade');
  }
  await legacyPage.getByLabel('PIN ใหม่ 6 หลัก').fill('246801');
  await legacyPage.getByLabel('ยืนยัน PIN ใหม่').fill('246801');
  await legacyPage.waitForFunction(() => Array.from(document.querySelectorAll('button')).some((button) => (
    button.textContent?.includes('บันทึก PIN และเข้าใช้งาน') && !button.disabled
  )));
  await assertA11y(legacyPage, 'legacy forced PIN upgrade');
  await legacyPage.getByRole('button', { name: /บันทึก PIN และเข้าใช้งาน/ }).click();
  await legacyPage.getByRole('heading', { name: 'ผู้ใช้ทดสอบระบบ', exact: true }).waitFor();
  if (legacyDiagnostics.pinUpgradeRequests !== 1) throw new Error('PIN v2 upgrade endpoint was not called exactly once');
  await legacyContext.close();

  const adminContext = await browser.newContext({ viewport: { width: 1365, height: 900 }, acceptDownloads: true, reducedMotion: 'reduce' });
  const adminPage = await adminContext.newPage();
  const adminAuthDiagnostics = await installMocks(adminPage);
  adminPage.on('dialog', (dialog) => dialog.accept());
  await login(adminPage, adminNationalId);
  await adminPage.getByText('Dashboard Analytics', { exact: false }).waitFor();
  await refreshData(adminPage, 'โหลดคำขอรีเซต PIN ใหม่', '/api/set-auth-pin');
  await refreshData(adminPage, 'รีเฟรชข้อมูล Dashboard', '/rpc/admin_get_dashboard_summary', '/rpc/admin_get_exam_history_page', '/vendors');
  await assertA11y(adminPage, 'desktop admin dashboard');

  const assertReportExport = async (title, worksheet, cell) => {
    const dialog = adminPage.getByRole('dialog', { name: title });
    await dialog.getByLabel('PIN แอดมิน').fill('246801');
    await dialog.getByLabel('เหตุผลที่ส่งออกรายงาน').fill('Verify report workbook');
    const downloadEvent = adminPage.waitForEvent('download');
    await dialog.getByRole('button', { name: 'ดาวน์โหลด Excel' }).click();
    const download = await downloadEvent;
    if (!download.suggestedFilename().endsWith('.xlsx')) throw new Error('Admin export did not produce an .xlsx file');
    const report = new ExcelJSModule.Workbook();
    await report.xlsx.readFile(await download.path());
    if (report.getWorksheet(worksheet)?.getCell(cell).value !== Number(userNationalId)) {
      throw new Error('Excel did not preserve the full national ID');
    }
    if (worksheet === 'Safety_Report' && report.getWorksheet(worksheet)?.getCell('G3').value !== null) {
      throw new Error('Contractor report did not leave the missing national ID blank');
    }
    await dialog.waitFor({ state: 'hidden' });
  };
  await adminPage.getByRole('button', { name: /Export Data/i }).click();
  await adminPage.getByRole('menuitem', { name: /รายงานผู้รับเหมาเดิม/ }).click();
  await assertReportExport('รายงานผู้รับเหมาเดิม', 'Safety_Report', 'G2');
  await adminPage.getByText('ส่งออกรายงานแล้ว โดยเว้นช่องเลขบัตรไว้ 1 แถว เพราะไม่มีเลขบัตรเต็มในระบบ', { exact: true }).waitFor();
  await adminPage.getByRole('button', { name: /Export Data/i }).click();
  await adminPage.getByRole('menuitem', { name: /รายงาน Supplier & Outsource/ }).click();
  await assertReportExport('รายงาน Supplier & Outsource', 'Sheet1', 'F3');

  await adminPage.getByRole('button', { name: /Vendors & Users/i }).click();
  await adminPage.getByText('User & Vendor Compliance', { exact: false }).waitFor();
  await refreshData(adminPage, 'รีเฟรชรายชื่อบริษัท', '/rpc/admin_get_directory_page', '/rpc/admin_get_vendor_duplicate_groups', '/vendors');
  const exportAudit = adminPage.waitForRequest(request =>
    request.method() === 'POST' && request.url().endsWith('/rpc/admin_record_directory_export'));
  const directoryDownload = adminPage.waitForEvent('download');
  await adminPage.getByRole('button', { name: 'Export', exact: true }).click();
  const exportMeta = (await exportAudit).postDataJSON();
  if (Object.keys(exportMeta).length !== 2 || exportMeta.section_param !== 'VENDORS' || exportMeta.row_count_param !== 1
      || !(await directoryDownload).suggestedFilename().startsWith('Vendor_List_')) {
    throw new Error('Directory export must report only its section and row count');
  }
  await adminPage.getByRole('button', { name: /New Entry/i }).click();
  const vendorDialog = adminPage.getByRole('dialog', { name: 'เพิ่มบริษัทใหม่' });
  await vendorDialog.waitFor();
  await vendorDialog.getByLabel('ชื่อบริษัท').fill('บริษัททดสอบ');
  await vendorDialog.getByText('ไม่สามารถบันทึกชื่อซ้ำได้', { exact: true }).waitFor();
  if (await vendorDialog.getByRole('button', { name: 'เพิ่มบริษัท', exact: true }).isEnabled()) throw new Error('Exact duplicate vendor save button is enabled');
  await assertDialogFitsViewport(adminPage, '[aria-labelledby="vendor-dialog-title"]', 'Vendor duplicate modal');
  await assertA11y(adminPage, 'vendor duplicate modal', '[aria-labelledby="vendor-dialog-title"]');
  await vendorDialog.getByRole('button', { name: 'ปิด', exact: true }).click();

  await adminPage.getByRole('button', { name: /New Entry/i }).click();
  const similarVendorDialog = adminPage.getByRole('dialog', { name: 'เพิ่มบริษัทใหม่' });
  await similarVendorDialog.getByLabel('ชื่อบริษัท').fill('บริษัททดสอบ สาขาใหม่');
  await similarVendorDialog.getByText('พบชื่อใกล้เคียง กรุณาตรวจสอบ', { exact: true }).waitFor();
  if (await similarVendorDialog.getByRole('button', { name: 'เพิ่มบริษัท', exact: true }).isEnabled()) throw new Error('Similar vendor save button is enabled before confirmation');
  await similarVendorDialog.getByLabel(/ตรวจสอบแล้ว ยืนยันว่าเป็นคนละบริษัท/).check();
  if (!(await similarVendorDialog.getByRole('button', { name: 'เพิ่มบริษัท', exact: true }).isEnabled())) throw new Error('Similar vendor save button did not enable after confirmation');
  await similarVendorDialog.getByRole('button', { name: 'ปิด', exact: true }).click();

  await adminPage.getByRole('button', { name: /New Entry/i }).click();
  const uniqueVendorDialog = adminPage.getByRole('dialog', { name: 'เพิ่มบริษัทใหม่' });
  await uniqueVendorDialog.getByLabel('ชื่อบริษัท').fill('บริษัทใหม่เวนเดอร์');
  await uniqueVendorDialog.getByText('ไม่พบชื่อซ้ำหรือชื่อใกล้เคียง', { exact: true }).waitFor();
  const pendingAfterCreate = adminPage.waitForResponse(response => response.request().method() === 'HEAD'
    && new URL(response.url()).pathname.endsWith('/vendors') && response.ok());
  await uniqueVendorDialog.getByRole('button', { name: 'เพิ่มบริษัท', exact: true }).click();
  await adminPage.getByText('เพิ่มบริษัทสำเร็จ', { exact: true }).waitFor();
  await pendingAfterCreate;
  await adminPage.getByRole('row').filter({ hasText: 'บริษัทใหม่เวนเดอร์' }).waitFor();
  await adminPage.getByRole('button', { name: 'เก็บบริษัท บริษัททดสอบ' }).first().click();
  await adminPage.getByText('เก็บบริษัทแล้ว โดยยังรักษาข้อมูลเชื่อมโยงเดิม', { exact: true }).waitFor();
  await adminPage.getByRole('row').filter({ hasText: 'บริษัททดสอบ' }).waitFor({ state: 'hidden' });
  await adminPage.getByRole('row').filter({ hasText: 'บริษัทใหม่เวนเดอร์' }).waitFor();
  await adminPage.getByRole('button', { name: /^Personnel$/i }).click();
  const directoryVendor = adminPage.getByLabel('กรองบริษัทของผู้ใช้');
  const companySearch = adminPage.getByRole('searchbox', { name: 'ค้นหาชื่อบริษัท' });
  await companySearch.fill('no matching vendor');
  await adminPage.getByText('ไม่พบบริษัทที่ตรงกับคำค้น', { exact: true }).waitFor();
  if (await directoryVendor.inputValue() !== '') throw new Error('Typing a company query applied a directory filter');
  await companySearch.fill('northern');
  if (await directoryVendor.locator(`option[value="${vendorId}"]`).count()) throw new Error('Directory search kept a nonmatching company option');
  const directoryFilter = adminPage.waitForRequest((request) => request.url().endsWith('/rpc/admin_get_directory_page') &&
    request.postDataJSON()?.p_vendor_filter === alternateVendor.id);
  await directoryVendor.selectOption(alternateVendor.id);
  await directoryFilter;
  await directoryVendor.selectOption('');

  const personnelRow = adminPage.getByRole('row').filter({ hasText: 'ผู้ใช้ทดสอบระบบ' });
  await refreshData(adminPage, 'รีเฟรชรายชื่อผู้ใช้', '/rpc/admin_get_directory_page');
  await personnelRow.getByText('ผู้ใช้', { exact: true }).waitFor();
  await personnelRow.getByRole('button', { name: 'กำหนดสิทธิ์ของ ผู้ใช้ทดสอบระบบ' }).click();
  let roleDialog = adminPage.getByRole('dialog', { name: 'กำหนดสิทธิ์ผู้ใช้งาน' });
  await roleDialog.getByText('บทบาทปัจจุบัน', { exact: false }).waitFor();
  await adminPage.keyboard.press('Escape');
  await roleDialog.waitFor({ state: 'hidden' });

  await adminPage.getByRole('button', { name: 'แก้ไข ผู้ใช้ทดสอบระบบ' }).first().click();
  let user360Dialog = adminPage.getByRole('dialog', { name: 'User 360 Profile' });
  await user360Dialog.waitFor();
  await refreshData(adminPage, 'รีเฟรชข้อมูล User 360', '/rpc/admin_get_user360');
  await user360Dialog.getByText(`${userNationalId.slice(0, 3)}••••••${userNationalId.slice(-4)}`, { exact: true }).waitFor();
  await user360Dialog.getByRole('searchbox', { name: 'ค้นหาชื่อบริษัท' }).fill('NORTHERN');
  await user360Dialog.getByLabel('บริษัทของผู้ใช้', { exact: true }).selectOption(alternateVendor.id);
  if (await user360Dialog.getByText(userNationalId, { exact: true }).count()) throw new Error('User 360 dialog exposed a full national ID');
  const contractorProgram = user360Dialog.getByLabel('Contractor program');
  const supplierProgram = user360Dialog.getByLabel('Supplier and Outsource program');
  if (await contractorProgram.isChecked() || !(await supplierProgram.isChecked())) throw new Error('User 360 initial program state is incorrect');
  await user360Dialog.getByLabel('ชื่อผู้ใช้').fill('Draft name');
  if (!(await user360Dialog.getByRole('button', { name: 'รีเฟรชข้อมูล User 360' }).isDisabled())) {
    throw new Error('Refreshing User 360 would discard a draft');
  }
  await user360Dialog.getByText('ผู้ใช้', { exact: true }).waitFor();
  await user360Dialog.getByRole('button', { name: 'เปลี่ยนสิทธิ์', exact: true }).click();
  roleDialog = adminPage.getByRole('dialog', { name: 'กำหนดสิทธิ์ผู้ใช้งาน' });
  await roleDialog.getByRole('radio', { name: /ผู้ดูแลระบบ/ }).click();
  await roleDialog.getByRole('button', { name: 'ยืนยันการเปลี่ยนสิทธิ์' }).click();
  await user360Dialog.getByText('แอดมิน', { exact: true }).waitFor();
  await personnelRow.getByText('แอดมิน', { exact: true }).waitFor();
  if (await user360Dialog.getByLabel('ชื่อผู้ใช้').inputValue() !== 'Draft name') throw new Error('Role change discarded an unsaved profile edit');
  await user360Dialog.getByLabel('ชื่อผู้ใช้').fill('ผู้ใช้ทดสอบระบบ');
  await user360Dialog.getByRole('button', { name: 'เปลี่ยนสิทธิ์', exact: true }).click();
  await roleDialog.getByRole('radio', { name: /ผู้ใช้งานทั่วไป/ }).click();
  await roleDialog.getByRole('button', { name: 'ยืนยันการเปลี่ยนสิทธิ์' }).click();
  await user360Dialog.getByText('ผู้ใช้', { exact: true }).waitFor();
  await personnelRow.getByText('ผู้ใช้', { exact: true }).waitFor();
  if (adminAuthDiagnostics.userRoleUpdates.map((update) => update.role_param).join(',') !== 'ADMIN,USER'
      || adminAuthDiagnostics.userRoleUpdates.some((update) => update.user_id_param !== userId)) {
    throw new Error('Role updates did not target the correct user through the admin RPC');
  }
  await contractorProgram.check();
  await user360Dialog.getByLabel('เหตุผลการแก้ไข User 360').fill('Assign Contractor and retain Supplier access');
  await user360Dialog.getByRole('button', { name: 'Save Protocol' }).click();
  await adminPage.getByText('อัปเดตข้อมูลพนักงานสำเร็จ', { exact: true }).waitFor();
  if (adminAuthDiagnostics.user360UpdateRequests !== 1) throw new Error('User 360 save did not use the atomic RPC exactly once');
  await personnelRow.getByText(alternateVendor.name, { exact: true }).waitFor();
  const successfulUser360Payload = adminAuthDiagnostics.user360UpdatePayloads[0];
  if (!successfulUser360Payload.program_codes_param.includes('CONTRACTOR')
      || !successfulUser360Payload.program_codes_param.includes('SUPPLIER_OUTSOURCE')
      || successfulUser360Payload.vendor_id_param !== alternateVendor.id
      || successfulUser360Payload.reason_param !== 'Assign Contractor and retain Supplier access') {
    throw new Error('User 360 atomic RPC payload did not preserve both programs, the selected company and the audit reason');
  }

  await adminPage.getByRole('button', { name: 'แก้ไข ผู้ใช้ทดสอบระบบ' }).first().click();
  user360Dialog = adminPage.getByRole('dialog', { name: 'User 360 Profile' });
  await user360Dialog.waitFor();
  await user360Dialog.getByLabel('Contractor program').uncheck();
  await user360Dialog.getByText(/มี Work Permit ที่ Active 1 รายการ/).waitFor();
  await user360Dialog.getByLabel('เหตุผลการแก้ไข User 360').fill('Attempt Contractor removal while permit is active');
  await user360Dialog.getByRole('button', { name: 'Save Protocol' }).click();
  await adminPage.getByText('ไม่สามารถถอด Contractor ได้ เนื่องจากยังมี Work Permit ที่ Active', { exact: true }).waitFor();
  if (adminAuthDiagnostics.user360UpdateRequests !== 1) throw new Error('Blocked Contractor removal called the atomic RPC');
  await user360Dialog.getByRole('button', { name: 'ปิดหน้าต่างแก้ไขผู้ใช้' }).click();

  await adminPage.getByRole('button', { name: 'แก้ไข ผู้ใช้ทดสอบระบบ' }).first().click();
  user360Dialog = adminPage.getByRole('dialog', { name: 'User 360 Profile' });
  await user360Dialog.waitFor();
  if (!(await user360Dialog.getByLabel('Contractor program').isChecked())) throw new Error('Blocked update did not preserve the server-side Contractor program');
  await adminPage.getByText('ไม่สามารถถอด Contractor ได้ เนื่องจากยังมี Work Permit ที่ Active', { exact: true }).waitFor({ state: 'hidden' });

  await user360Dialog.getByLabel('Admin PIN สำหรับข้อมูลส่วนบุคคล').fill('999999');
  await user360Dialog.getByRole('button', { name: /Verify PIN/ }).click();
  await user360Dialog.getByText(/PIN verified — protected actions available/).waitFor();
  await user360Dialog.getByLabel('เหตุผลสำหรับการจัดการเลขบัตร').fill('Verify protected employee document');
  await user360Dialog.getByRole('button', { name: /Reveal 60 seconds/ }).click();
  await user360Dialog.getByText(userNationalId, { exact: true }).waitFor();
  await user360Dialog.getByRole('button', { name: 'ซ่อนเลขบัตรประชาชน' }).click();
  if (await user360Dialog.getByText(userNationalId, { exact: true }).count()) throw new Error('Reveal value remained after explicit hide');

  await user360Dialog.getByLabel('ยืนยัน Full-ID Export').check();
  const protectedDownloadPromise = adminPage.waitForEvent('download');
  await user360Dialog.getByRole('button', { name: /Full-ID Export/ }).click();
  const protectedDownload = await protectedDownloadPromise;
  if (protectedDownload.suggestedFilename() !== 'protected-identities-e2e.csv') throw new Error('Protected export filename is incorrect');

  const correctedNationalId = '1444444444441';
  await user360Dialog.getByLabel('เลขบัตรประชาชนใหม่').fill(correctedNationalId);
  await user360Dialog.getByLabel('ยืนยันแก้เลขบัตรประชาชน').check();
  await user360Dialog.getByRole('button', { name: /Correct Identity/ }).click();
  await user360Dialog.getByText(`${correctedNationalId.slice(0, 3)}••••••${correctedNationalId.slice(-4)}`, { exact: true }).waitFor();
  if (await user360Dialog.getByText(correctedNationalId, { exact: true }).count()) throw new Error('Corrected full national ID remained in User 360 DOM');
  if (adminAuthDiagnostics.identityStepUpRequests !== 3
      || adminAuthDiagnostics.identityRevealRequests !== 1
      || adminAuthDiagnostics.identityExportRequests !== 1
      || adminAuthDiagnostics.identityCorrectionRequests !== 1) {
    throw new Error('Privileged identity actions did not use the existing protected API boundary exactly once');
  }
  await assertA11y(adminPage, 'User 360 edit modal', '[aria-labelledby="edit-profile-dialog-title"]');
  await user360Dialog.getByRole('button', { name: 'ปิดหน้าต่างแก้ไขผู้ใช้' }).click();

  const workbook = new ExcelJSModule.Workbook();
  const sheet = workbook.addWorksheet('Users');
  sheet.addRow(['Name', 'National ID', 'Vendor', 'Role', 'Age', 'Nationality']);
  sheet.addRow(['ผู้ใช้ Import ทดสอบ', '1229900123456', 'บริษัททดสอบ', 'USER', 28, 'ไทย (Thai)']);
  const workbookBuffer = Buffer.from(await workbook.xlsx.writeBuffer());
  await adminPage.locator('input[type="file"][accept=".xlsx"]').first().setInputFiles({
    name: 'production-assurance-users.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: workbookBuffer,
  });
  const importPreviewDialog = adminPage.getByRole('dialog', { name: /Preview Import/ });
  await importPreviewDialog.waitFor();
  await assertDialogFitsViewport(adminPage, '[aria-labelledby="import-preview-title"]', 'Excel import preview');
  await assertA11y(adminPage, 'Excel import preview', '[aria-labelledby="import-preview-title"]');
  await importPreviewDialog.getByRole('button', { name: /ยืนยันนำเข้า 1 รายการ/ }).click();
  await adminPage.getByText(/นำเข้าพนักงานสำเร็จ 1 รายการ/).waitFor();
  await assertA11y(adminPage, 'desktop admin users');
  await adminPage.getByRole('button', { name: 'รีเซ็ต PIN ของ ผู้ใช้ทดสอบระบบ' }).first().click();
  await adminPage.getByText(/รีเซต PIN ของ ผู้ใช้ทดสอบระบบ แล้ว กรุณาแจ้งให้ใช้เลขบัตร 6 หลักท้ายภายใน 30 นาที/).waitFor();
  await adminPage.getByRole('button', { name: 'เก็บผู้ใช้ ผู้ใช้ทดสอบระบบ' }).first().click();
  await adminPage.getByText(/เก็บบัญชี ผู้ใช้ทดสอบระบบ แล้ว โดยรักษาประวัติทั้งหมด/).waitFor();
  if (adminAuthDiagnostics.archiveVendorRequests !== 1 || adminAuthDiagnostics.archiveUserRequests !== 1
      || adminAuthDiagnostics.adminPinResetRequests !== 1) {
    throw new Error('Admin protected user actions did not use their authorized boundaries exactly once');
  }
  if (adminAuthDiagnostics.directHighIntegrityWrites !== 0) {
    throw new Error('Admin workflow wrote a high-integrity table directly');
  }

  await adminPage.getByRole('button', { name: /^Questions$/i }).click();
  await adminPage.getByText('Assessment Manager', { exact: false }).waitFor();
  await adminPage.getByText('Master Repository', { exact: true }).waitFor();
  await adminPage.getByRole('button', { name: 'หน้าถัดไป', exact: true }).click();
  await refreshData(adminPage, 'รีเฟรชคลังข้อสอบ', '/questions');
  await adminPage.getByText('Page 2 / 2', { exact: true }).waitFor();
  await adminPage.getByRole('button', { name: 'หน้าก่อนหน้า', exact: true }).click();
  await adminPage.getByText('เฉลย: ตัวเลือก 1 — คำตอบ ก', { exact: true }).first().waitFor();
  await adminPage.getByRole('button', { name: /ข้อมูลไม่ครบ\s*1/ }).click();
  await adminPage.getByText('แสดง 1 จาก 10 คำถาม', { exact: true }).waitFor();
  await adminPage.getByText('ดูจุดที่ต้องแก้ 1 จุด', { exact: true }).click();
  await adminPage.getByText('มีตัวเลือก 3/4', { exact: true }).waitFor();
  await adminPage.getByRole('button', { name: /ตัวกรอง/ }).click();
  await adminPage.getByLabel('รูปแบบคำถาม').selectOption('MULTIPLE_CHOICE');
  await adminPage.getByLabel('สถานะใช้งาน').selectOption('ACTIVE');
  await adminPage.getByRole('button', { name: 'ล้างตัวกรองทั้งหมด' }).click();
  await adminPage.getByText('แสดง 10 จาก 10 คำถาม', { exact: true }).waitFor();
  await adminPage.getByRole('button', { name: /อาจซ้ำ\s*2/ }).click();
  await adminPage.getByText('แสดง 2 จาก 10 คำถาม', { exact: true }).waitFor();
  await adminPage.getByText('อาจซ้ำ 2 รายการ', { exact: true }).first().waitFor();
  await adminPage.locator('[aria-label="สรุปคุณภาพคำถาม"] button').first().click();
  await adminPage.getByRole('button', { name: 'ดูตัวเลือกและเฉลย' }).first().click();
  await adminPage.getByText('ตัวเลือกและเฉลย', { exact: true }).first().waitFor();
  await assertA11y(adminPage, 'desktop question manager');
  const firstQuestionCard = adminPage.locator('[id="question-card-30000000-0000-4000-8000-000000000001"]');
  await firstQuestionCard.getByRole('button', { name: /ดูประวัติคำถาม/ }).click();
  await adminPage.getByRole('dialog', { name: 'ประวัติและการกู้คืนคำถาม' }).waitFor();
  await refreshData(adminPage, 'รีเฟรชประวัติคำถาม', '/rpc/admin_get_question_revisions');
  await adminPage.getByText('รุ่นที่ 2', { exact: true }).waitFor();
  await adminPage.getByText('รุ่นที่ 1', { exact: true }).waitFor();
  await adminPage.getByText('ข้อมูลตั้งต้น', { exact: true }).waitFor();
  await assertDialogFitsViewport(adminPage, '[aria-labelledby="question-history-title"]', 'Question history modal');
  await assertA11y(adminPage, 'question revision history');
  await adminPage.getByRole('button', { name: 'กู้คืนรุ่นนี้' }).click();
  await adminPage.getByText(/กู้คืน Q-000001 เป็นรุ่นที่ 1 สำเร็จ/).waitFor();
  await adminPage.getByText('กู้คืนข้อมูล', { exact: true }).waitFor();
  await adminPage.getByText('รุ่นที่ 3', { exact: true }).waitFor();
  await adminPage.getByRole('button', { name: 'ปิดประวัติคำถาม' }).click();
  await firstQuestionCard.getByRole('button', { name: 'เผยแพร่ Q-000001' }).click();
  await adminPage.getByText(/เผยแพร่ Q-000001 สำเร็จ/).waitFor();
  await adminPage.getByRole('button', { name: /แก้ไขคำถาม Q-/ }).first().click();
  await adminPage.getByRole('dialog', { name: 'Edit Question' }).waitFor();
  await adminPage.getByText('ข้อ 1 จาก 10', { exact: true }).waitFor();
  await assertDialogFitsViewport(adminPage, '#question-edit-dialog', 'Question edit modal');
  await assertA11y(adminPage, 'question edit modal', '#question-edit-dialog');
  await adminPage.getByRole('button', { name: /ข้อถัดไป/ }).first().click();
  await adminPage.locator('#question-content-th').waitFor();
  if (await adminPage.locator('#question-content-th').inputValue() !== 'คำถามทดสอบ 2') throw new Error('Question next navigation did not open question 2');
  await adminPage.getByRole('button', { name: /ข้อก่อนหน้า/ }).click();
  if (await adminPage.locator('#question-content-th').inputValue() !== 'คำถามทดสอบ 1') throw new Error('Question previous navigation did not return to question 1');
  await adminPage.getByRole('button', { name: /บันทึกและไปข้อถัดไป/ }).click();
  await adminPage.getByText(/บันทึก Q-\d{6} แล้ว กำลังเปิด Q-\d{6}/).waitFor();
  if (await adminPage.locator('#question-content-th').inputValue() !== 'คำถามทดสอบ 2') throw new Error('Save and continue did not open the next question');
  await adminPage.getByRole('button', { name: 'ปิดหน้าต่างแก้ไขคำถาม' }).click();
  await adminPage.getByText('บันทึกแล้ว • เมื่อสักครู่', { exact: true }).waitFor();
  await adminPage.getByRole('button', { name: /ทำสำเนาคำถาม Q-/ }).first().click();
  await adminPage.getByRole('dialog', { name: 'Edit Question' }).waitFor();
  if (!(await adminPage.locator('#question-content-th').inputValue()).endsWith('(สำเนา)')) throw new Error('Duplicated question is missing the copy suffix');
  await adminPage.getByText(/คำถามนี้ปิดใช้งานอยู่/).waitFor();
  await assertA11y(adminPage, 'duplicated question edit modal', '#question-edit-dialog');
  await adminPage.setViewportSize({ width: 390, height: 844 });
  await assertDialogFitsViewport(adminPage, '#question-edit-dialog', 'Mobile question edit modal');
  await adminPage.setViewportSize({ width: 1365, height: 900 });
  await adminPage.getByRole('button', { name: 'ปิดหน้าต่างแก้ไขคำถาม' }).click();
  await adminPage.getByText('แสดง 11 จาก 11 คำถาม', { exact: true }).waitFor();
  await adminPage.getByRole('button', { name: 'ลบคำถาม Q-999999', exact: true }).click();
  await adminPage.getByText('แสดง 10 จาก 10 คำถาม', { exact: true }).waitFor();
  await adminPage.getByRole('button', { name: 'Supplier & Outsource', exact: true }).click();
  await adminPage.getByText('Program Control & Reporting', { exact: true }).waitFor();
  await refreshData(adminPage, 'รีเฟรชข้อมูล Supplier & Outsource', '/rpc/admin_supplier_outsource_report');
  await assertA11y(adminPage, 'desktop supplier manager');
  await adminPage.getByRole('button', { name: 'Export', exact: true }).click();
  await assertReportExport('รายงาน Supplier & Outsource', 'Sheet1', 'F3');
  if (adminAuthDiagnostics.reportExportRequests.join(',') !== 'CONTRACTOR,SUPPLIER_OUTSOURCE,SUPPLIER_OUTSOURCE') {
    throw new Error('A report bypassed the protected identity export');
  }
  await adminPage.getByRole('button', { name: /^Settings$/i }).click();
  await adminPage.getByText('Threshold Settings', { exact: false }).waitFor();
  const slider = adminPage.getByRole('slider', { name: 'เกณฑ์ผ่าน Induction' });
  await slider.press('ArrowRight');
  if (!(await adminPage.getByRole('button', { name: 'รีเฟรชการตั้งค่าระบบ' }).isDisabled())) {
    throw new Error('Settings refresh would discard unsaved changes');
  }
  await slider.press('ArrowLeft');
  await adminPage.route('**/rpc/get_runtime_system_settings', route =>
    json(route, [{ key: 'PASSING_SCORE_INDUCTION', value: '90' }]), { times: 1 });
  await refreshData(adminPage, 'รีเฟรชการตั้งค่าระบบ', '/rpc/get_runtime_system_settings');
  if (await slider.inputValue() !== '90') throw new Error('Settings did not show the latest value');
  const savedSettings = new Map();
  await adminPage.route('**/rpc/admin_update_system_setting', route => {
    const { key_param, value_param } = route.request().postDataJSON();
    savedSettings.set(key_param, value_param);
    return json(route, null);
  });
  await adminPage.route('**/rpc/get_runtime_system_settings', route =>
    json(route, Array.from(savedSettings, ([key, value]) => ({ key, value }))));
  await slider.press('ArrowLeft');
  const confirmedSettings = adminPage.waitForResponse(response => response.url().endsWith('/rpc/get_runtime_system_settings'));
  await adminPage.getByRole('button', { name: /Save Changes/i }).click();
  await confirmedSettings;
  await adminPage.getByRole('button', { name: 'รีเฟรชการตั้งค่าระบบ', disabled: false }).waitFor();
  if (savedSettings.get('PASSING_SCORE_INDUCTION') !== '85' || await slider.inputValue() !== '85') {
    throw new Error('Saved configuration was not reconciled with the server');
  }
  await refreshData(adminPage, 'รีเฟรชรายชื่อผู้รับ', '/rpc/admin_get_external_registration_notification_recipients');
  await assertA11y(adminPage, 'desktop settings');

  const externalApplication = {
    id: 'external-company-search-test', request_no: 'EXT-2026-000501', status: 'SUBMITTED',
    company_name_submitted: 'Northern', company_resolution: 'UNRESOLVED',
    first_name_th: 'ผู้สมัคร', last_name_th: 'ทดสอบ', login_email: 'test@example.com',
    submitted_at: '2026-07-29T00:00:00.000Z', types: [], coordinators: [],
  };
  await adminPage.route('**/rpc/admin_get_external_access_applications', (route) => json(route, [externalApplication]));
  await adminPage.route('**/rpc/admin_get_external_access_application', (route) => json(route, {
    application: externalApplication, vendor: externalApplication.status === 'APPROVED' ? alternateVendor : null, types: [], coordinators: [], history: [],
  }));
  await adminPage.route(/\/rpc\/admin_get_external_registration_vendors\?/, (route) => json(route, [
    { id: vendorId, name: 'บริษัททดสอบ', status: 'APPROVED' },
    { ...alternateVendor, status: 'PENDING' },
  ]));
  await adminPage.route('**/rpc/admin_resolve_external_access_application', (route) => {
    externalApplication.status = 'APPROVED';
    externalApplication.vendor_name = alternateVendor.name;
    return json(route, { application_id: externalApplication.id, request_no: externalApplication.request_no, status: 'APPROVED', saved: true });
  });
  await adminPage.route('**/api/send-external-registration-result', (route) => json(route, { success: true, sent: 1 }));
  await adminPage.getByRole('button', { name: 'External Requests' }).click();
  await adminPage.getByRole('button', { name: /EXT-2026-000501/ }).click();
  await adminPage.getByRole('button', { name: /ใช้บริษัทเดิม/ }).click();
  await adminPage.getByRole('searchbox', { name: 'ค้นหาชื่อบริษัท' }).fill('northern');
  await adminPage.getByLabel('บริษัทเดิม', { exact: true }).selectOption({ label: `${alternateVendor.name} (PENDING)` });
  await refreshData(adminPage, 'รีเฟรชรายละเอียดคำขอ', '/rpc/admin_get_external_access_application');
  if (await adminPage.getByLabel('บริษัทเดิม', { exact: true }).inputValue() !== alternateVendor.id) {
    throw new Error('Request refresh discarded draft vendor');
  }
  await adminPage.getByRole('button', { name: 'อนุมัติและส่ง Email', exact: true }).click();
  await adminPage.getByText(`ใช้บริษัทเดิม: ${alternateVendor.name}`, { exact: true }).waitFor();
  const externalApproval = adminPage.waitForRequest((request) => request.url().endsWith('/rpc/admin_resolve_external_access_application'));
  await adminPage.getByRole('button', { name: 'ยืนยันอนุมัติและส่ง Email', exact: true }).click();
  if ((await externalApproval).postDataJSON().vendor_id_param !== alternateVendor.id) throw new Error('External request approval did not link the selected company');
  await adminPage.getByText(/บันทึกสถานะและส่ง Email ให้ผู้สมัครแล้ว/).waitFor();
  await adminPage.getByRole('dialog', { name: 'รายละเอียดคำขอ' }).getByText('อนุมัติแล้ว', { exact: true }).first().waitFor();
  await adminPage.getByRole('button', { name: 'ปิดรายละเอียดคำขอ' }).click();
  await adminPage.getByRole('button', { name: /EXT-2026-000501.*อนุมัติแล้ว/ }).waitFor();
  await refreshData(adminPage, 'รีเฟรชรายการคำขอลงทะเบียน', '/rpc/admin_get_external_access_applications');
  if (await adminPage.getByRole('dialog', { name: 'รายละเอียดคำขอ' }).count()) {
    throw new Error('Request refresh reopened a closed drawer');
  }

  await assertAdminAuditHistory(adminPage);
  await adminPage.setViewportSize({ width: 390, height: 844 });
  await adminPage.getByRole('button', { name: /^Users$/i }).click();
  await adminPage.getByText('User & Vendor Compliance', { exact: false }).waitFor();
  await adminPage.getByRole('button', { name: /^Personnel$/i }).click();
  await adminPage.getByRole('searchbox', { name: 'ค้นหาชื่อบริษัท' }).fill('northern');
  const overflow = await adminPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (overflow > 2) throw new Error(`Admin mobile view has ${overflow}px horizontal overflow`);
  await assertA11y(adminPage, 'mobile admin users');
  await adminContext.close();

  const legacyAdminContext = await browser.newContext({ viewport: { width: 1365, height: 900 }, reducedMotion: 'reduce' });
  const legacyAdminPage = await legacyAdminContext.newPage();
  await legacyAdminPage.clock.install();
  const legacyAdminDiagnostics = await installMocks(legacyAdminPage, { user360Enabled: false });
  await login(legacyAdminPage, adminNationalId);
  await legacyAdminPage.getByText('Dashboard Analytics', { exact: false }).waitFor();
  await legacyAdminPage.getByRole('button', { name: /Vendors & Users/i }).click();
  await legacyAdminPage.getByText('User & Vendor Compliance', { exact: false }).waitFor();
  await legacyAdminPage.getByRole('row').filter({ hasText: 'บริษัททดสอบ' }).waitFor();
  await assertDirectoryIdle(legacyAdminPage, 'รีเฟรชรายชื่อบริษัท');
  await legacyAdminPage.getByRole('button', { name: /^Personnel$/i }).click();
  await legacyAdminPage.getByRole('row').filter({ hasText: 'ผู้ใช้ทดสอบระบบ' }).waitFor();
  await assertDirectoryIdle(legacyAdminPage, 'รีเฟรชรายชื่อผู้ใช้');
  await legacyAdminPage.getByRole('button', { name: 'แก้ไข ผู้ใช้ทดสอบระบบ' }).first().click();
  const legacyEditDialog = legacyAdminPage.getByRole('dialog', { name: 'Edit Profile' });
  await legacyEditDialog.waitFor();
  if (await legacyEditDialog.getByText('Training Programs', { exact: true }).count()) throw new Error('Feature flag off exposed User 360 controls');
  await legacyEditDialog.getByLabel('ชื่อผู้ใช้').fill('ชื่อหลังบันทึก');
  await legacyEditDialog.getByRole('button', { name: 'Save Protocol' }).click();
  await legacyAdminPage.getByText('อัปเดตข้อมูลพนักงานสำเร็จ', { exact: true }).waitFor();
  await legacyAdminPage.getByRole('row').filter({ hasText: 'ชื่อหลังบันทึก' }).waitFor();
  if (legacyAdminDiagnostics.legacyUserProfileUpdateRequests !== 1
      || legacyAdminDiagnostics.user360ReadRequests !== 0
      || legacyAdminDiagnostics.user360UpdateRequests !== 0) {
    throw new Error('Feature flag off did not preserve the legacy profile RPC path');
  }
  await legacyAdminContext.close();

  console.log('Production Assurance E2E passed (login, user, retake/resume, admin, import/export, mobile and accessibility).');
} finally {
  await browser?.close();
  await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()));
}
