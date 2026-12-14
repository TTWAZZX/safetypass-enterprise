import { describe, expect, it } from 'vitest';
import { renderPinResetNotice } from '../../api/_pinResetEmail.js';

describe('PIN reset notification', () => {
  it('shows the deadline in Bangkok time and the same instructions in both formats', () => {
    const { subject, text, html } = renderPinResetNotice({ expiresAt: '2026-12-14T17:05:00Z' });
    expect(subject).toContain('รีเซต PIN สำเร็จ');
    for (const body of [text, html]) {
      expect(body).toContain('30 นาที');
      expect(body).toContain('15 ธ.ค. 2569 เวลา 00:05 น. (เวลาไทย)');
      expect(body).toContain('รีเฟรชหน้าเข้าสู่ระบบก่อน');
      expect(body).toContain('เลขท้ายบัตร 6 หลักเป็น PIN');
      expect(body).toContain('ตั้ง PIN ใหม่ 6 หลัก');
      expect(body).toContain('ติดต่อผู้ดูแลระบบทันที');
    }
    expect(html).toContain('href="https://');
    expect(html).toContain('เปิดหน้าเข้าสู่ระบบ');
  });

  it('does not invent a new deadline when the reset result is missing or invalid', () => {
    expect(() => renderPinResetNotice({ expiresAt: null })).toThrow(RangeError);
    expect(() => renderPinResetNotice({ expiresAt: 'invalid' })).toThrow(RangeError);
  });
});
