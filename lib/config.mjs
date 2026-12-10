// Study-level settings. Text shown to participants that depends on the institution or the
// recruiting platform is set through environment variables so it can change without a code change.
export const STUDY = {
  title: 'Subway Map Study',
  institution: process.env.STUDY_INSTITUTION || 'New York University',
  contact: process.env.STUDY_CONTACT || '',           // e.g. "Name, email" of the responsible researcher
  payment: process.env.STUDY_PAYMENT || '',           // e.g. "$4.00", shown to paid participants (Connect)
  irbNote: process.env.STUDY_IRB_NOTE || '',          // e.g. protocol number or class-project statement
  minutes: '20–25',
  minWindow: { width: 1000, height: 600 },
  revealAfterMs: 45000,   // "Show me" in the find phases becomes available after this long
};
