# NoSite Leads 📍

Finds Egyptian businesses that **don't have a website** so you can offer to build them one.
It's completely free: the data comes from OpenStreetMap, GitHub Actions runs the updates, and GitHub Pages hosts the site.

## How it works

1. `scraper/fetch_leads.py` asks the free [Overpass API](https://overpass-api.de) for businesses (restaurants, clinics, salons, shops, schools…) in each governorate.
2. It keeps businesses that have **no website** (a Facebook/Instagram link alone still counts as "no website") and that have at least one way to contact them.
3. It cleans up Egyptian phone numbers, works out which ones are mobile (WhatsApp), scores each lead, and writes `site/data/leads.json` + `leads.csv`.
4. Every Monday, GitHub Actions runs the script, commits the new data, and redeploys the site.

## The website

- Filter by governorate, category and status, search by name or area, and sort by best lead or newest.
- **WhatsApp** button opens a chat with your message already filled in, personalized with `{name}`, `{area}` and `{type}`.
- Track every lead (Not contacted → Contacted → Interested → Client) and add notes. These are saved in your browser only.
- Export the current filtered list to CSV (it opens fine in Excel with Arabic text).

## Setup (one time)

1. Push this folder to a new GitHub repo (branch `main`).
2. In the repo, go to **Settings → Pages → Source** and choose **GitHub Actions**.
3. Go to **Actions → "Update leads and deploy site" → Run workflow**.
4. Your site will be at `https://<your-user>.github.io/<repo>/`.

GitHub Actions and Pages are free for **public** repos. Note that the lead list is then public too.
It's all public OpenStreetMap data, but if you'd rather keep it private, make the repo private and use the CSV that Actions commits instead of the site. GitHub Pages on private repos needs a paid plan.

## Run locally

```bash
python3 scraper/fetch_leads.py            # all governorates (~10–20 min)
python3 scraper/fetch_leads.py EG-C EG-GZ # just Cairo and Giza
python3 -m http.server 8765 --directory site
```

Edit `scraper/config.json` to add governorates (ISO codes like `EG-C`) or business types (OpenStreetMap tags).

## Good to know

- OpenStreetMap is free and legal to use (credit "© OpenStreetMap contributors"), but in Egypt it has fewer businesses than Google Maps. The leads it does have are real and often include a phone number.
- Message people one at a time and personally. Sending lots of identical WhatsApp messages gets numbers banned. Stop if someone says no.
- The public Overpass servers are sometimes busy. The script retries, and if a governorate still fails it keeps last week's data for it.
