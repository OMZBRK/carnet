export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    const err = new Error('Le serveur Carnet ne répond pas. Vérifie que la fenêtre du serveur est toujours ouverte.');
    err.code = 'offline';
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Erreur ${res.status}`);
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data;
}
