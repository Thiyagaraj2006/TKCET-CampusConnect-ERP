const API_BASE = import.meta.env.VITE_API_URL || '/api';

/** Clears any legacy client-side token artifacts if present from prior versions. */
export function clearLegacyTokens() {
  try {
    localStorage.removeItem('ccms_token');
    sessionStorage.removeItem('ccms_token');
  } catch {
    // ignore storage access issues
  }
}

function handleUnauthorized() {
  clearLegacyTokens();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('ccms:unauthorized'));
  }
}

export async function apiFetch(path, options = {}) {
  const isFormData = options.body instanceof FormData;
  const headers = {
    'X-Requested-With': 'CampusConnect',
    ...(!isFormData ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: 'include',
    headers,
    body: options.body && !isFormData && typeof options.body !== 'string'
      ? JSON.stringify(options.body)
      : options.body,
  });

  if (options.raw) {
    if (!res.ok) {
      if (res.status === 401 && !options.skipUnauthorizedEvent) handleUnauthorized();
      const errText = await res.text();
      throw new Error(errText || 'Download failed');
    }
    return res;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !options.skipUnauthorizedEvent) {
      handleUnauthorized();
    }
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export async function uploadFile(folder, file) {
  const fd = new FormData();
  fd.append('file', file);
  return apiFetch(`/uploads/${folder}`, { method: 'POST', body: fd });
}

/**
 * Downloads protected PDFs, spreadsheets, or authenticated /uploads/ files using HttpOnly session cookies.
 */
export async function downloadWithAuth(path, fallbackFilename = 'document', { openInNewTab = false } = {}) {
  const targetUrl = path.startsWith('/uploads/') || path.startsWith('http')
    ? path
    : `${API_BASE}${path}`;

  const res = await fetch(targetUrl, {
    credentials: 'include',
    headers: { 'X-Requested-With': 'CampusConnect' },
  });

  if (!res.ok) {
    if (res.status === 401) handleUnauthorized();
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Download failed (${res.status})`);
  }

  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);

  if (openInNewTab) {
    window.open(objectUrl, '_blank', 'noopener,noreferrer');
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    return;
  }

  const disp = res.headers.get('content-disposition') || '';
  const match = disp.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] || fallbackFilename;

  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}
