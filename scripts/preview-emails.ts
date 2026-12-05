/**
 * Local preview of the real email templates.
 *
 * Starts a tiny HTTP server that plays the part of the Apps Script relay,
 * points the email transport at it, and captures the EXACT HTML/text the
 * backend would deliver (dispatcher -> transport -> payload, no mocking of
 * the templates themselves). Writes preview files with the crest inlined as
 * a data URI so they render offline — production emails keep the hosted URL.
 *
 * Run: npx tsx scripts/preview-emails.ts
 * Out: /home/z/my-project/download/email-previews/*.html|*.txt
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 8943;
const OUT_DIR = '/home/z/my-project/download/email-previews';
const CREST_PROD_URL = 'https://basimbuziv1.vercel.app/logo-email.png';

fs.mkdirSync(OUT_DIR, { recursive: true });

const captured: Array<Record<string, string>> = [];
const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', chunk => {
    raw += chunk;
  });
  req.on('end', () => {
    try {
      captured.push(JSON.parse(raw || '{}'));
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true, messageId: `preview-${captured.length}` }));
    } catch (err) {
      res.statusCode = 400;
      res.end(JSON.stringify({ ok: false, error: String(err) }));
    }
  });
});

server.listen(PORT, '127.0.0.1', 0, async () => {
  process.env.APPS_SCRIPT_EMAIL_URL = `http://127.0.0.1:${PORT}/exec`;
  process.env.APPS_SCRIPT_EMAIL_SECRET = 'preview-secret';
  process.env.APPS_SCRIPT_SENDER_NAME = 'SC Basimbuzi';
  process.env.EMAIL_PROVIDER = 'apps_script';
  delete process.env.BREVO_API_KEY;

  const { sendReceiptEmail, sendOtpEmail } = await import('../lib/backend/email');

  const crestB64 = fs
    .readFileSync(path.join(process.cwd(), 'public', 'logo-email.png'))
    .toString('base64');
  const crestDataUri = `data:image/png;base64,${crestB64}`;

  const inflowTx = {
    transactionId: 'preview-1',
    receiptNumber: 'SB-2026-00067',
    type: 'INFLOW',
    payerName: 'Nagaba Passion',
    amount: 50000,
    date: '2026-12-05',
    time: '14:32',
    paymentPurpose: 'Membership Subscription - 2026/2027',
    paymentMethod: 'Mobile Money (Airtel/MTN)',
    paymentReference: 'OP2612051432A123456',
    generatedBy: 'SC Basimbuzi System',
    paymentStatus: 'COMPLETED',
    email: 'nagabapassion@gmail.com',
    emailStatus: 'NOT_PROVIDED'
  } as any;

  const outflowTx = {
    transactionId: 'preview-2',
    receiptNumber: 'EXP-2026-00008',
    type: 'OUTFLOW',
    payerName: 'Uganda Registration Services Bureau',
    amount: 200000,
    date: '2026-12-04',
    time: '09:15',
    paymentPurpose: 'Annual club registration (URSB)',
    paymentMethod: 'Bank Transfer',
    paymentReference: 'FT2526XYZ9981',
    approvedBy: 'Nagaba Passion',
    generatedBy: 'Treasurer JIB',
    paymentStatus: 'COMPLETED',
    email: 'nagabapassion@gmail.com',
    emailStatus: 'NOT_PROVIDED'
  } as any;

  const jobs: Array<[string, Promise<unknown>]> = [
    ['receipt-inflow', sendReceiptEmail(inflowTx)],
    ['voucher-outflow', sendReceiptEmail(outflowTx)],
    ['otp-code', sendOtpEmail('nagabapassion@gmail.com', '482913', 'STAFF_LOGIN')]
  ];

  let failed = false;
  for (const [name, promise] of jobs) {
    const result = (await promise) as { status: string; detail?: string };
    if (result.status !== 'ok') {
      console.error(`SEND FAILED for ${name}:`, result);
      failed = true;
      continue;
    }
    const body = captured[captured.length - 1];
    const html = String(body.html || '').split(CREST_PROD_URL).join(crestDataUri);
    fs.writeFileSync(path.join(OUT_DIR, `${name}.html`), html);
    fs.writeFileSync(path.join(OUT_DIR, `${name}.txt`), String(body.text || ''));
    console.log(`OK ${name}: subject="${body.subject}" (${(html.length / 1024).toFixed(1)} kb html)`);
  }

  server.close();
  if (failed) process.exit(1);
  console.log('Previews written to', OUT_DIR);
});
