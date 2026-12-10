// GET /api/health — liveness check for the Vercel deploy.
// Reports which env vars are *present* (never their values).
export function GET(): Response {
  const present = (name: string): boolean => Boolean(process.env[name]);
  return Response.json({
    ok: true,
    env: {
      VITE_SUPABASE_URL: present('VITE_SUPABASE_URL'),
      VITE_SUPABASE_ANON_KEY: present('VITE_SUPABASE_ANON_KEY'),
      SUPABASE_SERVICE_ROLE_KEY: present('SUPABASE_SERVICE_ROLE_KEY'),
      AI_API_KEY: present('AI_API_KEY'),
    },
  });
}
