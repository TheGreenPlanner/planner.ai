# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Deploy to Vercel with a custom domain

1. Import `TheGreenPlanner/planner.ai` into Vercel and deploy the production branch. The repository's `vercel.json` configures the Vite build (`npm run build`) and `dist` output.
2. In the Vercel project, add `thegreenplanner.in` under **Settings → Domains**. Add `www.thegreenplanner.in` too if you want Vercel to redirect `www` to the root domain.
3. In Hostinger's DNS Zone editor, replace the existing Wix web records with the exact records Vercel displays for this project. DNS requirements can vary by project; use Vercel's displayed values.
4. Leave unrelated DNS records (especially MX and mail-related TXT records) unchanged. Keep Hostinger nameservers unless you intentionally want Vercel to manage all DNS.
5. Wait for Vercel to verify the domain and provision HTTPS.
