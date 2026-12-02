# Deploy SAMAY on a VPS (Docker)

Tested locally with the exact images in this folder (all services healthy; browser end-to-end flow passes through Caddy HTTPS).

## Requirements
- Ubuntu 22.04/24.04 (or Debian 12) VPS, **2 vCPU / 4 GB RAM / 40 GB disk** minimum.
- Ports **80 and 443** open to the internet.
- An email address for Let's Encrypt notices.

## Install (≈10 minutes)
```bash
sudo apt-get update && sudo apt-get install -y git
git clone https://github.com/digitalsolution2078/samay.git && cd samay
git checkout claude/bold-heisenberg-mvnpx8
cd deploy && sudo ./install.sh --email you@example.com
```
Without a domain it serves:
- Website: `https://app-<your-ip-with-dashes>.sslip.io`
- API: `https://api-<your-ip-with-dashes>.sslip.io` (health: `/health`, docs: `/docs`)

With your own domain (point both DNS A records at the server first):
```bash
sudo ./install.sh --email you@example.com --api-host api.samay.example.com --web-host samay.example.com
```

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
| Update | `git pull && docker compose -f docker-compose.prod.yml --env-file .env up -d --build` (migrations run automatically) |
| Backup | `docker compose -f docker-compose.prod.yml exec db pg_dump -U postgres -Fc samay > samay-$(date +%F).dump` |
| Restore | `docker compose -f docker-compose.prod.yml exec -T db pg_restore -U postgres -d samay --clean < file.dump` |

Keep `deploy/.env` (database passwords, token pepper) backed up securely and never commit it.
