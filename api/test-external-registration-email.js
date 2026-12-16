import { cleanText, isRateLimited, requireAdminUser } from './_auth.js';
import { renderExternalRegistrationTestEmail, sendExternalRegistrationEmail } from './_externalRegistrationEmail.js';
import { emailStatus, recordNotificationAudit } from './_notificationAudit.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method Not Allowed' });
  const auth = await requireAdminUser(req, res);
  if (!auth) return;
  if (await isRateLimited(`external-registration-email-test:${auth.user.id}`, 60 * 1000)) {
    return res.status(429).json({ message: 'Please wait before sending another test email' });
  }

  const recipientEmail = cleanText(req.body?.recipientEmail, 320);
  const recipientName = cleanText(req.body?.recipientName, 160) || '';
  if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
    return res.status(400).json({ message: 'Invalid recipient email' });
  }

  const event = { channel: 'EMAIL', audience: 'ADMIN', flow: 'REGISTRATION_TEST', actor_id: auth.user.id };
  try {
    const message = renderExternalRegistrationTestEmail(recipientName);
    const delivery = await sendExternalRegistrationEmail({ to: recipientEmail, ...message });
    await recordNotificationAudit([{ ...event, status: emailStatus(delivery) }]);
    return res.status(200).json({ success: true });
  } catch (error) {
    await recordNotificationAudit([{ ...event, status: emailStatus(null, error) }]);
    console.error('External registration test email failed');
    return res.status(503).json({ message: error?.message || 'Email service is unavailable' });
  }
}
