/**
 * Club-wide constants (Phase D) — universities/chapters list, diaspora
 * countries, merch order status presentation. The university list lives in
 * ONE file so adding a campus later is a one-line change.
 */

export const UNIVERSITY_OPTIONS: string[] = [
  'Makerere University',
  'Kyambogo University (KYU)',
  'UCU — Mukono',
  'UCU — Kampala',
  'KIU — Kampala',
  'KIU — Bushenyi',
  'MUST (Mbarara)',
  'Kabale University',
  'SEETA',
  'Ndejje University',
  'Other (Uganda)',
  'Diaspora (Abroad)'
];

export const UNIVERSITY_OTHER = 'Other (Uganda)';
export const UNIVERSITY_DIASPORA = 'Diaspora (Abroad)';

export const COUNTRY_OPTIONS: string[] = [
  'Uganda',
  'Kenya',
  'Tanzania',
  'Rwanda',
  'Burundi',
  'South Sudan',
  'Ethiopia',
  'DR Congo',
  'Somalia',
  'Sudan',
  'Nigeria',
  'Ghana',
  'South Africa',
  'United Kingdom',
  'Ireland',
  'Germany',
  'Netherlands',
  'Belgium',
  'Sweden',
  'Norway',
  'Denmark',
  'Finland',
  'France',
  'Italy',
  'Spain',
  'Portugal',
  'Poland',
  'Turkey',
  'United States',
  'Canada',
  'Brazil',
  'Australia',
  'New Zealand',
  'China',
  'Japan',
  'South Korea',
  'India',
  'Pakistan',
  'Saudi Arabia',
  'United Arab Emirates',
  'Qatar',
  'Kuwait',
  'Egypt',
  'Morocco',
  'Other'
];

export const MERCH_STATUS_META: Record<
  string,
  { label: string; chip: string; dot: string }
> = {
  PLACED: {
    label: 'Placed — proof pending',
    chip: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700',
    dot: 'bg-slate-400'
  },
  PAYMENT_SUBMITTED: {
    label: 'Awaiting verification',
    chip: 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800',
    dot: 'bg-amber-500'
  },
  PAYMENT_APPROVED: {
    label: 'Payment verified',
    chip: 'bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800',
    dot: 'bg-sky-500'
  },
  READY: {
    label: 'Ready for handover',
    chip: 'bg-violet-50 dark:bg-violet-950/40 text-violet-800 dark:text-violet-300 border border-violet-200 dark:border-violet-800',
    dot: 'bg-violet-500'
  },
  DELIVERED: {
    label: 'Delivered',
    chip: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800',
    dot: 'bg-emerald-500'
  },
  REJECTED: {
    label: 'Proof rejected',
    chip: 'bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-800',
    dot: 'bg-red-500'
  },
  CANCELLED: {
    label: 'Cancelled',
    chip: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700',
    dot: 'bg-slate-400'
  }
};

/** Reads a File as a data URL (used by proof + document uploads). */
export const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
