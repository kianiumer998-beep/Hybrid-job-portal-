# Google Indexing API setup for JobMarkaz

The code integration is deliberately disabled by default. It is limited to individual public job-detail URLs that use the site's JobPosting structured data. Category pages, employer pages, career guides and the general sitemap continue to rely on normal search-engine crawling.

## Required server environment variables

- `GOOGLE_INDEXING_API_ENABLED=true`
- `GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON` = the full service-account JSON document stored as a secret environment variable on the backend (Render). Do not commit the JSON, private key or token to GitHub or expose them to the browser.

Before enabling it, the service account must be authorized for the verified JobMarkaz site property in Google Search Console and the Google Indexing API must be enabled for its Google Cloud project. Search Console/Bing account setup and verification remain on hold until the user approves that separate step.

## Safety behavior

- Only eligible, approved, non-duplicate, non-suspended and non-expired job detail URLs are queued for `URL_UPDATED`.
- When a previously live job is removed, demoted, or expired through the supported job lifecycle, its detail URL can be queued for `URL_DELETED`.
- Queue records are stored in MongoDB collection `google_indexing_outbox`.
- The worker submits one URL every ten minutes to reduce the risk of exhausting Google's daily quota, and retries transient failures with exponential backoff; after eight unsuccessful attempts a record is marked failed.
- Admins with SEO management permission can inspect queue counts, queue active job URLs in batches of up to 1,000, and return failed records to the queue from Admin → SEO Settings.
- A successful API submission is only a notification to Google. It does not guarantee indexing, ranking, or a rich result.

Do not enable the integration until site ownership and service-account permissions are confirmed.
