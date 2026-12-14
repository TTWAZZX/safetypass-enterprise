import {
  escapeHtml, EXTERNAL_REGISTRATION_BRAND as brand, MAIN_SYSTEM_LOGIN_URL,
} from './_externalRegistrationEmail.js';

const title = 'รีเซต PIN สำเร็จแล้ว';
const validity = 'PIN ชั่วคราวมีอายุ 30 นาที';
const steps = [
  ['รีเฟรชหน้าเข้าสู่ระบบก่อน', 'ใช้เบราว์เซอร์เดิมบนเครื่องที่รีเซต PIN ถ้าเปิดหน้าเดิมค้างไว้ ให้โหลดหน้าใหม่ 1 ครั้ง เพื่อดูข้อมูลล่าสุด'],
  ['เข้าสู่ระบบด้วย PIN ชั่วคราว', 'กรอกเลขบัตรประชาชน 13 หลัก แล้วใช้เลขท้ายบัตร 6 หลักเป็น PIN'],
  ['ตั้ง PIN ใหม่ 6 หลัก', 'เลือก PIN ที่ต่างจากเลขท้ายบัตร แล้วกรอกซ้ำเพื่อยืนยัน'],
];
const action = 'เปิดหน้าเข้าสู่ระบบ';
const warning = 'หากคุณไม่ได้ขอรีเซต PIN โปรดติดต่อผู้ดูแลระบบทันที';
const footer = 'อีเมลอัตโนมัติจาก ' + brand + ' กรุณาอย่าตอบกลับ';

// Use the reset's actual deadline, even if mail delivery is delayed.
function formatExpiry(expiresAt) {
  const expiry = new Date(expiresAt);
  if (!expiresAt || !Number.isFinite(expiry.getTime())) throw new RangeError('Invalid PIN expiry');
  const options = { timeZone: 'Asia/Bangkok' };
  const date = expiry.toLocaleDateString('th-TH', { ...options, day: 'numeric', month: 'short', year: 'numeric' });
  const time = expiry.toLocaleTimeString('th-TH', { ...options, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return `หมดอายุ ${date} เวลา ${time} น. (เวลาไทย)`;
}

function renderStep([heading, detail], index) {
  return `<tr>
    <td width="44" valign="top" style="padding:0 0 20px;">
      <div style="width:30px;line-height:30px;text-align:center;border-radius:50%;background:#e8efff;color:#194ab4;font-size:16px;font-weight:bold;">${index + 1}</div>
    </td>
    <td valign="top" style="padding:0 0 20px;">
      <h2 style="margin:0 0 3px;font-size:17px;line-height:28px;color:#102141;">${heading}</h2>
      <p style="margin:0;color:#45556c;font-size:16px;line-height:1.65;text-wrap:pretty;">${detail}</p>
    </td>
  </tr>`;
}

export function renderPinResetNotice({ expiresAt }) {
  const expiry = formatExpiry(expiresAt);
  const loginUrl = new URL(MAIN_SYSTEM_LOGIN_URL);
  if (loginUrl.protocol !== 'https:') throw new Error('PIN notification requires an HTTPS login URL');

  return {
    subject: `[${brand}] ${title}`,
    text: [
      title, `${validity}\n${expiry}`,
      ...steps.map(([heading, detail], i) => `${i + 1}. ${heading}\n${detail}`),
      `${action} ${loginUrl.href}`, warning, footer,
    ].join('\n\n'),
    html: `<!doctype html>
<html lang="th">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} | ${brand}</title>
  <style>
    @media only screen and (max-width:480px) {
      .content { padding-left:18px !important; padding-right:18px !important; }
      .outer { padding:12px 8px !important; }
      h1 { font-size:23px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:#eff4fa;color:#102141;font-family:'Leelawadee UI',Tahoma,'Noto Sans Thai',Arial,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${validity} กรุณารีเฟรชหน้าเดิมก่อนเข้าสู่ระบบ</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#eff4fa">
    <tr><td align="center" class="outer" style="padding:32px 12px;">
      <!--[if mso]><table role="presentation" width="564"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width:564px;border-radius:22px;border:1px solid #dbe4ef;">
        <tr><td class="content" bgcolor="#102141" style="padding:26px 32px 24px;border-radius:21px 21px 0 0;text-align:left;">
          <table role="presentation" cellpadding="0" cellspacing="0">
            <tr>
              <td width="40"><div style="background:#3369ef;border-radius:7px 7px 15px 15px;width:29px;text-align:center;color:#fff;font-size:19px;line-height:32px;font-weight:bold;">&#10003;</div></td>
              <td style="font-size:15px;color:#d7e5ff;font-weight:bold;letter-spacing:0.6px;">${brand}</td>
            </tr>
          </table>
          <h1 style="margin:19px 0 0;color:#fff;font-size:28px;line-height:1.45;">${title}</h1>
        </td></tr>
        <tr><td class="content" style="padding:24px 32px 22px;text-align:left;">
          <div style="background:#ecfdf5;border-left:4px solid #059669;border-radius:0 12px 12px 0;padding:14px 16px;color:#065f46;margin:0 0 24px;">
            <strong style="font-size:17px;line-height:1.65;">${validity}</strong>
            <p style="margin:3px 0 0;font-size:14px;line-height:1.6;text-wrap:balance;">${expiry}</p>
          </div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            ${steps.map(renderStep).join('')}
          </table>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr><td align="center" bgcolor="#1d4ed8" style="border-radius:12px;mso-padding-alt:14px 20px;">
              <a href="${escapeHtml(loginUrl.href)}" style="display:block;padding:14px 20px;color:#fff;text-decoration:none;font-size:17px;line-height:24px;font-weight:bold;">${action}</a>
            </td></tr>
          </table>
          <p style="margin:19px 0 0;text-align:center;color:#475569;font-size:14px;line-height:1.7;">${warning}</p>
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
      <p style="margin:16px 0 0;color:#52637b;font-size:12px;line-height:1.65;">${footer}</p>
    </td></tr>
  </table>
</body>
</html>`,
  };
}
