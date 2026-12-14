export function allowedOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  return origin === new URL(request.url).origin || (!!process.env.APP_ORIGIN && origin === process.env.APP_ORIGIN);
}
