# Deployment Guide

The admin is a Next.js app hosted on Vercel. Its data lives in the two Supabase projects of
TheResto (staging and production): no Firebase, no Cloud Functions. Server work goes through
Server Actions (`lib/actions/`, service-role client) and the Supabase Edge Functions of the
`theresto_app` repository.

## Vercel Deployment

### Prerequisites
- Vercel project connected to this GitHub repository (Git integration)
- Access to the Supabase projects (staging and production) to read their URL and keys
- Domain `admin.theresto.fr` configured (IONOS DNS → Vercel)
- Node.js 22 locally (Next 16 requires Node >= 20.9), like the CI

### Environment Variables

Names only (read in `lib/supabase/config.ts`); set the values in the Vercel dashboard
(Settings → Environment Variables), never in the repository:

| Variable | Exposed to the browser | Purpose |
|----------|------------------------|---------|
| `NEXT_PUBLIC_SUPABASE_URL_STAGING` | yes | API URL of the staging project |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY_STAGING` | yes | anon key of the staging project |
| `NEXT_PUBLIC_SUPABASE_URL_PROD` | yes | API URL of the production project |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY_PROD` | yes | anon key of the production project |
| `SUPABASE_SERVICE_ROLE_KEY_STAGING` | **no** (server only) | service-role key, staging |
| `SUPABASE_SERVICE_ROLE_KEY_PROD` | **no** (server only) | service-role key, production |

The environment is chosen on the login page and kept in the `theresto_env` cookie (staging by
default). The Supabase URLs are also allowed in the CSP (`connect-src`, `middleware.ts`).
Set the variables for every Vercel environment that needs them (Production, Preview, Development).

### Deploy to Production

1. **Merge to `master`**
   ```bash
   # Pull request → review → merge to master
   ```

2. **GitHub Actions runs the tests** (`.github/workflows/ci.yml`)
   - On every pull request to `master` and every push to `master`
     (not for documentation-only changes: `**/*.md`, `docs/**`)
   - Lint, type-check and Jest (`npm test -- --ci`), Node 22
   - Tests only: the workflow deploys nothing and uses no secret
   - In a PR, a new push cancels the running CI; on `master` the running CI goes to the end

3. **Vercel deploys to production**
   - Done by Vercel's Git integration on every push to `master`, independently of
     GitHub Actions (by default it does not wait for the tests: check the CI before merging)
   - Deployment typically takes 2-3 minutes

4. **Verify deployment**
   - Check Vercel dashboard for deployment status
   - Visit https://admin.theresto.fr
   - Log in with an admin account (TOTP MFA) on staging, then on production

### Preview Deployments

Vercel builds a preview of every pull request; its URL is shown on the PR. Useful for testing
before merging to `master`.

### Manual Deployment via CLI

If needed, deploy via Vercel CLI:

```bash
npm i -g vercel
vercel login
vercel --prod
```

## Rollback Procedure

If issues occur in production:

1. **Via Vercel Dashboard**
   - Navigate to Vercel project → Deployments
   - Find the previous stable deployment
   - Click "Promote to Production"
   - Verify rollback at https://admin.theresto.fr

2. **Via Git**
   - Revert the problematic commit: `git revert <commit-hash>`
   - Merge the revert to `master`
   - Vercel will automatically redeploy

## Custom Domain Setup

### At Vercel
1. Go to Vercel project → Settings → Domains
2. Add `admin.theresto.fr`
3. Note the target CNAME: `cname.vercel-dns.com`

### At IONOS DNS
1. Log in to IONOS account
2. Go to DNS settings for theresto.fr
3. Add CNAME record:
   - **Name:** `admin`
   - **Type:** CNAME
   - **Target:** `cname.vercel-dns.com`
4. Wait for DNS propagation (typically 5-15 minutes)

### HTTPS
Vercel automatically provisions the SSL certificate. HTTPS is enforced by Vercel.

## Build Configuration

- `next.config.ts`: fixed security headers (`lib/security/securityHeaders.ts`)
- `middleware.ts`: per-request CSP with a nonce
- `vercel.json`: `npm run build`, output `.next`

## Monitoring

- Vercel: deployment history, build and function logs
- Supabase (staging / production): API, Auth and Edge Function logs
- Admin actions: `platform_logs`, shown on the Monitoring page

## Troubleshooting

### Deployment fails with environment variable error
- Verify the `NEXT_PUBLIC_SUPABASE_*` and `SUPABASE_SERVICE_ROLE_KEY_*` variables are set in Vercel
- Check that variables are set for the correct environments
- Redeploy after updating variables

### Build fails with TypeScript errors
- Run locally: `npm run type-check`
- Fix issues before merging to `master`
- Check GitHub Actions logs for details

### Deployment succeeds but app shows blank page or cannot log in
- Check browser console for errors (CSP violations included)
- Verify the Supabase URL and keys of the chosen environment
- Check Vercel function logs for 500 errors

### HTTPS not working
- Verify domain is added to Vercel project
- Check CNAME record in IONOS DNS
- Wait for DNS propagation (can take 24 hours)

## Database Migrations

None in this repository: the Supabase schema (migrations, RLS, Edge Functions) is managed and
deployed by the `theresto_app` repository.

## Security Considerations

- Only the Supabase URLs and anon keys use the `NEXT_PUBLIC_` prefix; service-role keys stay
  on the server (Server Actions)
- HTTPS enforced, CSP with nonce (`middleware.ts`)
- Admin access: `admin` claim, AAL2 session with a TOTP verified less than 2 hours ago
  (`requireAdmin`, `AdminGuard`)

## Post-Deployment Checklist

- [ ] Deployment successful in Vercel dashboard
- [ ] Login works on staging and production (Supabase Auth)
- [ ] MFA enrollment and challenge pages load
- [ ] Admin dashboard loads and displays data
- [ ] Navigation to restaurants page works
- [ ] No errors (CSP included) in browser console
