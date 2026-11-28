// Dynamic API configuration
// In production or when VITE_API_BASE_URL is not set, use relative URLs so all requests
// seamlessly route through the deployed domain without hardcoded localhost dependencies.
const envBase = import.meta.env.VITE_API_BASE_URL;
export const API_BASE = envBase !== undefined ? envBase : (import.meta.env.PROD ? '' : 'http://localhost:3001');
export const API_URL = `${API_BASE}/api`;
export const BACKEND_URL = API_BASE;

export function getFullUrl(url) {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  const path = url.startsWith('/') ? url : `/${url}`;
  return `${API_BASE}${path}`;
}

export default {
  API_BASE,
  API_URL,
  BACKEND_URL,
  getFullUrl,
};
