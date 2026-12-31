# Security Policy

## Reporting a Vulnerability

Please **do not** open public GitHub issues for suspected security vulnerabilities.

Instead, report vulnerabilities privately through GitHub Security Advisories:

- **Private Advisory:** [Open a draft security advisory](https://github.com/FOSSUChennai/podu.pics/security/advisories/new)

Include as much detail as possible so maintainers can reproduce and patch the issue quickly:

- Affected route, file, or component
- Clear reproduction steps or proof-of-concept request
- Potential impact (data exposure, storage abuse, unauthorized moderation, availability impact)

Reports will be reviewed by maintainers on a best-effort basis, and fixes will be coordinated before public disclosure.

## Scope

In scope for `podu.pics`:

- Upload signing and media-type validation (`app/api/upload/`, `lib/image-types.ts`, `lib/image-response.ts`)
- Object storage isolation across `live`, `held/`, and `temp/` prefixes (`lib/r2-client.ts`)
- Moderation report flows and review-link authorization (`app/api/report/`, `app/api/review/`, `lib/reports.ts`)
- Cross-site scripting, header security, and client/server trust boundaries

Out of scope:

- Automated spam, volumetric denial-of-service, or brute-force flooding against hosted instances
- Third-party analytics or upstream infrastructure outside this repository

## Self-Hosting Hardening Checklist

Maintainers and self-hosters deploying `podu.pics` should ensure:

1. **Private R2 bucket:** Keep direct public bucket access disabled so quarantined (`held/`) and deleted (`temp/`) objects remain inaccessible.
2. **Lifecycle expiration:** Configure an R2 lifecycle rule expiring `temp/` objects automatically (see [README.md](./README.md)).
3. **High-entropy signing secret:** Generate `REPORT_SECRET` with a CSPRNG (`openssl rand -base64 32`) and never reuse development secrets in production.
4. **Edge rate limiting:** Apply edge rate-limiting / bot protection on `/api/upload` and `/api/report`.
5. **CDN & cache purging:** Live images are served with `Cache-Control: public, max-age=31536000, immutable`. When taking down or hiding an image, purge edge/CDN caches for `/<id>` so cached copies do not outlive moderation.
