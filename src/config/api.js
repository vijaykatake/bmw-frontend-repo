// src/config/api.js
const configuredBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim()
const defaultBaseUrl = import.meta.env.DEV ? '' : 'https://bmwsupport2026-001-site1.ftempurl.com/'

export const API_BASE_URL = (configuredBaseUrl || defaultBaseUrl)
  .replace(/\/+$/, '')
  .replace(/\/api$/i, '')
