# Making Evolve public (T3a): manual steps

Code side is done in T3a: sign-ups closed by default, rate limits per client IP, every server function checked for a session in CI, and no Tailscale in the image. These are the steps only you can do, in this order.

`evolve.example.com` below stands for the subdomain you pick. It must be HTTPS on the standard port (443), because Claude's MCP connector (T3b) can't use a URL with a port.

## A. Before merging (Evolve stays up)

1. **Pick the subdomain**, for example `evolve.<your domain>`. A subdomain one level deep is simplest. Check your Railway plan allows another custom domain (Trial: 1, Hobby: 2 per service).
2. **Check the Railway variables** (service, Variables):
   - `SIGNUPS_ENABLED`: not set, or `false`. Sign-ups are then closed for everyone.
   - `ALLOWED_EMAILS`: your email. It only matters while sign-ups are open.
   - `CLIENT_IP_HEADERS`: not set. The default, `x-real-ip`, is the header Railway's edge sets.
   - Leave `TS_AUTHKEY`, `TS_HOSTNAME` and the Tailscale volume for now. They are the rollback path (step 12).
3. **Pick a quiet time.** From the merge until step 7, Evolve can't be reached at all: the tailnet URL stops working on deploy, and the new URL needs DNS and a certificate. Expect 10 to 60 minutes.

## B. Cut-over (Evolve offline until step 7)

4. **Merge the T3a PR.** Railway builds and deploys the new image. The deploy waits for `/api/auth/ok` to answer before switching over. The `*.ts.net` URL stops working here.
5. **Add the custom domain in Railway**: service, Settings, Networking, Public Networking, "+ Custom Domain". Enter `evolve.example.com` and choose port **3000**. Railway shows two records: a `CNAME` (target like `xxxxxx.up.railway.app`) and a `TXT` (for verifying you own the domain). Both are required: with only the CNAME, the domain answers 404.
6. **Add both records in Cloudflare** (your zone, DNS, Records):
   - `CNAME`: name `evolve`, target from Railway, **Proxy status: DNS only (grey cloud)**.
   - `TXT`: name and content exactly as Railway shows them.
   - DNS only matters: with Cloudflare's proxy on, every request reaches Evolve from a Cloudflare IP, so per-IP rate limits would lump all visitors together, and Railway may not be able to issue the certificate.
   - Wait until Railway shows the domain as verified, with a certificate. Usually minutes, up to an hour.
7. **Set `BETTER_AUTH_URL`** in Railway to `https://evolve.example.com` (exact, no trailing slash). Saving redeploys. Sign-in only works from this origin.

## C. Check it's locked down (5 minutes)

8. Open `https://evolve.example.com` and sign in. You'll need to sign in again on every device, because the old cookie belonged to the `ts.net` address. The login page shouldn't offer "Sign up".
9. **Sign-ups are refused** (expect `403`). Use a made-up email, not yours: your account already exists, so your email gets "already exists" (`422`), which doesn't prove the lock.

   ```sh
   curl -s -o /dev/null -w "%{http_code}\n" -X POST https://evolve.example.com/api/auth/sign-up/email \
     -H 'content-type: application/json' -H 'Origin: https://evolve.example.com' \
     -d '{"email":"new-person@example.com","password":"not-a-real-password","name":"x"}'
   ```

10. **The client IP can't be faked.** Railway's docs say `X-Real-IP` carries the client IP, but not whether a client-sent value is replaced. This sends 6 wrong sign-ins, each claiming a different IP:

    ```sh
    for i in 1 2 3 4 5 6; do
      curl -s -o /dev/null -w "%{http_code} " -X POST https://evolve.example.com/api/auth/sign-in/email \
        -H 'content-type: application/json' -H 'Origin: https://evolve.example.com' \
        -H "X-Real-IP: 198.51.100.$i" -d '{"email":"nobody@example.com","password":"wrong-password"}'
    done; echo
    ```

    - `401 401 401 401 401 429`: good. Railway replaced the fake IPs with yours, so the 6th try hit the limit. (Checked 16 Dec 2026: Railway does replace them.)
    - Six `401`s: the header can be faked, so the rate limit can be dodged. Tell Claude in a new T3a follow-up before going further.
    - Either way your own IP is blocked from signing in for about a minute afterwards.
11. Check the deploy log for `[selfcheck] OK` and no `Rate limiting could not determine a client IP` warning after your own requests.

## D. Clean up Tailscale (only once C passes)

12. **Rollback, if anything above fails:** revert the T3a merge on GitHub. Railway redeploys the old image, which joins the tailnet again with the variables and volume you kept. Then remove the custom domain and the Cloudflare records.
13. **In Railway**, delete the variables `TS_AUTHKEY`, `TS_HOSTNAME`, and `TRUSTED_PROXIES` and `SKIP_TAILSCALE` if they're set. Delete the volume mounted at `/var/lib/tailscale`.
14. **In the Tailscale admin console**: remove the `evolve` machine, and revoke the auth key it used (Settings, Keys).
15. **No second public address:** in Railway's Public Networking, don't generate a `*.up.railway.app` domain, and delete one if it exists. The custom domain should be the only way in.
16. **On the phone:** replace the old home-screen bookmark with the new URL.

Then tell Claude it's live, so the tracker can say T3a is done and T3b (the MCP server) can start.
