// The database: the URL of the Apps Script web app that fronts the Google Sheet (it ends in /exec; setup is in README.md).
// VITE_API_URL in .env.local overrides it; set it to an empty value (VITE_API_URL=) for browser-only mode.
const PROD_API_URL = 'https://script.google.com/macros/s/AKfycbxM-1M4mATyiitr0nvEes4RuE1CLCid-hcoC7Icwq6bUXpsRTeYuXBiqhIwW8S3kCh_qg/exec';
export const API_URL: string = import.meta.env.VITE_API_URL ?? PROD_API_URL;
export const REMOTE = !!API_URL;
