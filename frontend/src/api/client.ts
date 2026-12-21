import axios from 'axios'

// One shared Axios client for talking to our Django API.
//
// withCredentials  -> the browser sends the login cookie with every request
// xsrf settings    -> Axios copies Django's "csrftoken" cookie into the
//                     X-CSRFToken header, which Django requires on POST requests
//
// In development use "localhost" (not 127.0.0.1) for BOTH the site and the API,
// so the browser treats them as one site and keeps the cookie.
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? 'http://localhost:8000/api',
  withCredentials: true,
  withXSRFToken: true,
  xsrfCookieName: 'csrftoken',
  xsrfHeaderName: 'X-CSRFToken',
})

// Pulls a friendly message out of a failed request.
export function errorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    if (error.response?.data?.detail) return String(error.response.data.detail)
    if (!error.response) return 'Could not reach the server. Is the backend running?'
  }
  return fallback
}
