class ApiError extends Error {}

export async function readApiError(response, fallback) {
  const body = await response.json().catch(() => null);
  const message = body?.success === false && body.status === response.status
    ? body.message
    : body?.mensaje;
  return new ApiError(typeof message === 'string' && message.trim() ? message : fallback);
}

export function publicErrorMessage(error, fallback) {
  return error instanceof ApiError ? error.message : fallback;
}
