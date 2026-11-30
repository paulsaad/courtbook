# Certificates trusted by the live-database workflow

`supabase-ca.crt` is the Supabase CA certificate the live-database job (`.github/workflows/live-db.yml`) trusts with `sslmode=verify-full`. It is a public certificate, not a secret.

The reviewed commit that adds it must:
1. Take the file from Supabase → **live** project → Database Settings → SSL Configuration → **Download certificate** (`prod-ca-2021.crt`), unchanged.
2. Save it here as `supabase-ca.crt`.
3. Set `PINNED_SHA256` in `.github/scripts/live-ca-check.sh` to its SHA-256 fingerprint:
   `openssl x509 -in supabase-ca.crt -noout -fingerprint -sha256`, lower case, colons removed.

The reviewer checks that fingerprint against their own download from the dashboard. Until both are present, `live-ca-check.sh` refuses every live-db run.

Only the CA is trusted, never an individual server certificate: `live-ca-check.sh` refuses a certificate without `CA:TRUE`. libpq then checks that the server's certificate chains to this CA and names the pooler host the string's checker accepts (verify-full): `aws-1-eu-central-1.pooler.supabase.com` for live, `aws-0-eu-central-1.pooler.supabase.com` for staging.

Added 30 Nov 2026: Supabase Root 2021 CA, SHA-256 `807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa`, valid until 26 Apr 2031. The fingerprint of the live project's dashboard download (checked by Paul and ChatGPT) equals the CA bundled in the Supabase CLI v3.2.0 and the one staging backup rehearsal #17 verified against.
