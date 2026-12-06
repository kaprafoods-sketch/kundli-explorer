// Contact details shown on the /privacy page.
//
// Kept in its own module (not exported from page.tsx) because App Router
// page files may only export Next.js page fields (default, metadata, …);
// any other export fails the build's page type check.
//
// TODO(launch): replace placeholders. Every value below must be filled in
// before launch. The grievance contact is required under India's DPDP Act 2023.
export const PRIVACY_CONTACT = {
  /** Legal name of the entity that runs GRAHA (the "Data Fiduciary"). */
  operatorName: "[Company legal name]",
  /** Inbox for privacy requests: access, correction, deletion, grievances. */
  email: "privacy@YOUR-DOMAIN",
  /** Name (or title) of the person who handles grievances. */
  grievanceOfficer: "[Grievance Officer name]",
  /** Registered postal address. */
  postalAddress: "[Registered address, City, State, PIN, India]",
} as const;
