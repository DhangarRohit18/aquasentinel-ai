import type { NavPageId } from '../types';

export type UiLang = string;

export interface UiLanguageOption {
  code: string;
  badge: string;
  native: string;
  label: string;
}

export const UI_LANGUAGES: UiLanguageOption[] = [
  { code: 'en', badge: 'EN', native: 'English', label: 'English' },
  { code: 'mr', badge: 'MR', native: 'मराठी', label: 'Marathi' },
  { code: 'hi', badge: 'HI', native: 'हिन्दी', label: 'Hindi' },
  { code: 'gu', badge: 'GU', native: 'ગુજરાતી', label: 'Gujarati' },
  { code: 'ta', badge: 'TA', native: 'தமிழ்', label: 'Tamil' },
  { code: 'te', badge: 'TE', native: 'తెలుగు', label: 'Telugu' },
  { code: 'kn', badge: 'KN', native: 'ಕನ್ನಡ', label: 'Kannada' },
  { code: 'ml', badge: 'ML', native: 'മലയാളം', label: 'Malayalam' },
  { code: 'bn', badge: 'BN', native: 'বাংলা', label: 'Bengali' },
  { code: 'or', badge: 'OR', native: 'ଓଡ଼ିଆ', label: 'Odia' },
  { code: 'pa', badge: 'PA', native: 'ਪੰਜਾਬੀ', label: 'Punjabi' },
  { code: 'as', badge: 'AS', native: 'অসমীয়া', label: 'Assamese' },
  { code: 'ur', badge: 'UR', native: 'اردو', label: 'Urdu' },
  { code: 'ne', badge: 'NE', native: 'नेपाली', label: 'Nepali' },
  { code: 'kok', badge: 'KOK', native: 'कोंकणी', label: 'Konkani' },
  { code: 'mai', badge: 'MAI', native: 'मैथिली', label: 'Maithili' },
  { code: 'sa', badge: 'SA', native: 'संस्कृतम्', label: 'Sanskrit' },
  { code: 'sd', badge: 'SD', native: 'सिंधी', label: 'Sindhi' },
  { code: 'doi', badge: 'DOI', native: 'डोगरी', label: 'Dogri' },
  { code: 'mni', badge: 'MNI', native: 'ꯃꯩꯇꯩꯂꯣꯟ', label: 'Manipuri' },
  { code: 'sat', badge: 'SAT', native: 'ᱥᱟᱱᱛᱟᱲᱤ', label: 'Santali' },
  { code: 'ks', badge: 'KS', native: 'कॉशुर', label: 'Kashmiri' },
  { code: 'brx', badge: 'BRX', native: 'बड़ो', label: 'Bodo' },
];

const NAV_EN: Record<NavPageId, string> = {
  overview: 'Overview',
  'crisis-command': 'Crisis Alerts',
  'forecast-studio': 'Forecasts',
  'field-operations': 'Field Ops',
  gis: 'GIS Map',
  monitoring: 'Sensor Data',
  'sensor-qc': 'Sensor QC',
  'fault-depletion': 'Fault vs Drop',
  'recharge-extraction': 'Recharge & Stage',
  'digital-twin': 'Digital Twin',
  'policy-rag': 'Policy Lookup',
  'intervention-simulator': 'Simulator',
  'multilingual-alerts': 'Multilingual & Bot',
  reports: 'Reports',
  'evaluation-lab': '60s Lab',
  'realtime-iot': 'Real time IoT node',
  administration: 'Admin',
};

const PHRASES_EN: Record<string, string> = {
  regionTag: 'Nagpur & Vidarbha',
  signOut: 'Sign Out',
  signIn: 'Sign In',
  createAccount: 'Create Account',
  languageLabel: 'Language',
  overviewTitle: 'Groundwater Overview',
  overviewSub: 'Live water levels, sensor checks, and alerts for Nagpur & Vidarbha.',
  policymakerTitle: 'Policymaker Decision Desk',
  policymakerSub: 'Priority blocks, forecasts, village funding needs, and project approvals.',
  gisTitle: 'Nagpur & Vidarbha Groundwater Map',
  gisSub: 'Click any station marker to inspect depth, aquifer type, and active field tickets.',
  monitoringTitle: 'Live Sensor Data (DWLR)',
  monitoringSub: 'Inspect clean vs. faulty sensor readings or upload a new station CSV.',
  qcTitle: 'Sensor Quality Control',
  qcSub: 'Filters out sudden spikes, stuck readings, and drift before forecasting.',
  faultDropTitle: 'Fault vs. Real Water Drop',
  faultDropSub: 'Evaluates sensor faults separately from genuine aquifer decline.',
  forecastTitle: 'Water Level Forecasts (7d · 1m · 6m)',
  forecastSub: 'Short- and long-term predictions tested strictly on past-to-future splits.',
  rechargeTitle: 'Recharge & Extraction Analytics',
  rechargeSub: 'Tracks water-table trends, rainfall recharge, and pumping pressure.',
  crisisTitle: 'Crisis Command Centre',
  crisisSub: 'Active alerts with policy guidance and field response tracking.',
  policyTitle: 'Policy & Guideline Lookup',
  policySub: 'Searches CGWB guidelines, Maharashtra Groundwater Act 2009, and Atal Bhujal Yojana.',
  simTitle: 'What-If Recovery Simulator',
  simSub: 'Test how pumping reductions and rainwater recharge improve water levels.',
  fieldTitle: 'Field Operations',
  fieldSub: 'Assigned site tasks, GPS capture, photos, and offline report sync.',
  multilingualTitle: 'Multilingual Crisis Alerts',
  multilingualSub: '23 languages supported with automatic English offline backup.',
  reportsTitle: 'Reports & Exports (PDF / CSV)',
  reportsSub: 'Download district briefs, station summaries, sensor logs, and research datasets.',
  evalTitle: '60-Second Live Test Lab',
  evalSub: 'Test unseen streams end-to-end: filter faults, refresh forecasts, and log a ticket under 60s.',
  twinTitle: 'Station Digital Twin',
  twinSub: 'Slide through past readings to watch water levels and sensor checks over time.',
  heroHeadline1: 'Filter every sensor fault.',
  heroHeadline2: 'Catch real water crises fast.',
  heroSub: 'Real-time groundwater monitoring, 7-day to 6-month forecasts, and policy-backed field dispatch for Nagpur and Vidarbha.',
};

// Keep signature `(id, lang)` and `(key, lang)` compatible; render canonical English source
// strings so GoogleTranslateSync translates the entire DOM uniformly across all 23 languages.
export function getNavLabel(id: NavPageId, _lang?: UiLang): string {
  return NAV_EN[id];
}

export function tr(key: string, _lang?: UiLang): string {
  return PHRASES_EN[key] || key;
}
