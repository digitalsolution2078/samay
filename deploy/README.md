# Deploy SAMAY on a VPS (Docker)

Tested locally with the exact images in this folder (all services healthy; browser end-to-end flow passes through Caddy HTTPS).

## Requirements
- Ubuntu 22.04/24.04 (or Debian 12) VPS, **2 vCPU / 4 GB RAM / 40 GB disk** minimum.
- Ports **80 and 443** open to the internet.
- An email address for Let's Encrypt notices.

## Install (≈10 minutes, one command)
In Hostinger hPanel → **VPS** → your server → **Browser terminal** (or SSH as root), paste:
```bash
curl -fsSL https://raw.githubusercontent.com/digitalsolution2078/samay/claude/bold-heisenberg-mvnpx8/deploy/bootstrap-vps.sh | bash -s -- --email you@example.com
```
It clones SAMAY into `/opt/samay` and runs `deploy/install.sh`, which:
- installs Docker if missing and generates secrets into `/opt/samay/deploy/.env` (chmod 600);
- runs SAMAY's API and website on **127.0.0.1 only** (free ports chosen automatically);
- if ports 80/443 are free: starts its own Caddy for automatic HTTPS;
- if **Nginx** already serves other sites: adds one file `/etc/nginx/sites-available/samay.conf` for SAMAY's hostnames, runs `nginx -t` before reloading (and removes only its own file if the test fails), then requests Let's Encrypt certificates for SAMAY's hostnames with certbot. Existing sites are not modified;
- anything else on 80/443: prints the two upstreams to add to your proxy.

Without a domain the addresses are `https://app-<ip-with-dashes>.sslip.io` (website) and `https://api-<ip-with-dashes>.sslip.io` (API). With your own domain (DNS A records pointing to the server first):
```bash
curl -fsSL https://raw.githubusercontent.com/digitalsolution2078/samay/claude/bold-heisenberg-mvnpx8/deploy/bootstrap-vps.sh | bash -s -- --email you@example.com --api-host api.samay.example.com --web-host samay.example.com
```
Re-running the same command later updates SAMAY (pulls the branch, rebuilds, migrates) and keeps the existing secrets and data.

## After installing
1. Open the website → **Create Free Organization**.
2. Mobile app: on the sign-in screen tap **Server address** and enter the API URL printed by the installer.
3. Optional providers — edit `deploy/.env`, then re-run `docker compose -f docker-compose.prod.yml --env-file .env up -d`:
   - `EMAIL_PROVIDER=resend`, `EMAIL_API_KEY=…`, `EMAIL_FROM="SAMAY <no-reply@yourdomain>"`
   - `SMS_PROVIDER=sparrow`, `SMS_API_TOKEN=…`, `SMS_FROM=<approved sender id>`
   - `KHALTI_SECRET_KEY`, `ESEWA_PRODUCT_CODE`, `ESEWA_SECRET_KEY`, `SELLER_PAN`
4. Make yourself platform super admin (once):
   ```bash
   docker compose -f docker-compose.prod.yml exec db psql -U postgres -d samay -c "UPDATE users SET platform_role='super_admin' WHERE lower(email)='you@example.com'"
   ```

## Operations
| Task | Command (from `deploy/`) |
|---|---|
| Status | `docker compose -f docker-compose.prod.yml ps` |
| Logs | `docker compose -f docker-compose.prod.yml logs -f api` |
| Update | re-run the install command above (or `cd /opt/samay && git pull && cd deploy && docker compose -f docker-compose.prod.yml --env-file .env up -d --build`) |
| Backup | `docker compose -f docker-compose.prod.yml exec db pg_dump -U postgres -Fc samay > samay-$(date +%F).dump` |
| Restore | `docker compose -f docker-compose.prod.yml exec -T db pg_restore -U postgres -d samay --clean < file.dump` |

Keep `deploy/.env` (database passwords, token pepper) backed up securely and never commit it.
