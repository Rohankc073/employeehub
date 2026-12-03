# Putting EmployeeHub on the Atlas server

EmployeeHub runs beside Atlas without touching it:

| | Atlas (unchanged) | EmployeeHub |
|---|---|---|
| Folder | `/home/atlas/atlas-app` | `/home/atlas/employeehub` |
| pm2 name | `atlas` (port 3001) | `employeehub` (port 4100) |
| Database | Postgres container `atlas-db` | MySQL 8.4 container `employeehub-db` (127.0.0.1:33306 only) |
| Backups | `/usr/local/bin/atlas-backup.sh` | `deploy/backup.sh` → `~/employeehub-backups` |

The Node app serves both the API and the web pages on one port, so no nginx is needed.

## 1. First time: send it and set it up

On your Mac, from the HRMS folder:

```bash
bash deploy/ship.sh
```

You type the server password once. The script builds the web app, uploads the code
(never your local `.env`, uploads or `node_modules`) and, because the server has no
`.env` yet, runs `deploy/server-setup.sh` there. It asks:

- **Port** – press Enter for 4100.
- **Address people will open** – press Enter to accept `http://<server IP>:4100` (e.g. `http://10.255.254.90:4100`).
- **Super admin** – name, email and password for the first login.

Database passwords and the session/encryption keys are generated on the server and stay
in `/home/atlas/employeehub/server/.env` (mode 600). **Back up that file** – without
`ENCRYPTION_KEY`, encrypted employee data cannot be read.

Optional: for smarter field detection when importing offer letters, add `GEMINI_API_KEY=...` to that `.env` on the server, then
`pm2 restart employeehub --update-env`.

The server needs Node 20+, pm2, Docker and openssl (Atlas already uses all of them).

## 2. Open it (plain HTTP, no nginx)

EmployeeHub runs on plain HTTP for now. Open `http://10.255.254.90:4100` from any computer
on the office network. If it doesn't load, allow the port: `sudo ufw allow 4100/tcp`.

Setup writes `COOKIE_SECURE=false` and `TRUST_PROXY=false` into `server/.env`, so login works
without HTTPS. Logins travel unencrypted on the network, so keep it on the office LAN only.

### Later: adding HTTPS

Use `deploy/nginx-employeehub.conf` (own hostname + certbot, or port 8443 on
`aaawala.dyndns.org`). Then in `server/.env` delete `COOKIE_SECURE` and `TRUST_PROXY`, set
`CLIENT_ORIGIN` to the https address, and run `bash ~/employeehub/deploy/update.sh`.

## 3. Nightly backups

```bash
crontab -e
```

Add:

```
0 2 * * * bash /home/atlas/employeehub/deploy/backup.sh >> /home/atlas/employeehub-backups/backup.log 2>&1
```

Each night saves the database dump and a copy of `.env` in a dated folder (the last 30 are
kept), and brings `~/employeehub-backups/uploads` up to date with the uploaded documents (only
new files are copied, so it stays the size of the documents themselves). Copy
`~/employeehub-backups` off the server now and then: a backup on the same disk doesn't survive
that disk failing.

## 4. Updating later

Make changes on the Mac, then run the same command:

```bash
bash deploy/ship.sh
```

This time it runs `deploy/update.sh`: installs new packages only if they changed, runs
database migrations, reloads pm2 and checks `/api/health/ready`.

## Useful commands on the server

```bash
pm2 logs employeehub          # live logs
pm2 status                    # is it running
bash ~/employeehub/deploy/update.sh   # restart after editing .env
docker logs employeehub-db    # database logs
```

## Turning offer letters back on

Set `offerLetters: true` in `client/src/lib/features.js` and ship again.

## PDFs and Chrome

The payroll PDF (and offer letters) are made by headless Chrome. `update.sh` and `server-setup.sh`
check it every time: they use a system Chrome/Chromium if there is one, otherwise they download a
private copy into `~/employeehub/.chrome` (no sudo) and write its path to `CHROME_PATH` in `server/.env`.
If they say Chrome won't start, run the `sudo apt-get install ...` line they print, then `update.sh` again.
