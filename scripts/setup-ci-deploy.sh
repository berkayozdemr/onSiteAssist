#!/usr/bin/env bash
# One-time setup so GitHub Actions can deploy on every merge to main, without any key stored in GitHub.
#
# GitHub proves to Google which repository and branch a workflow runs for (Workload Identity Federation),
# and Google lets exactly that workflow act as a deploy account. There is no password or key file anywhere,
# so nothing can leak or expire.
#
# What it creates in the Google project (everything is found by name, so it is safe to run again):
#   - a Docker repository for the container images, which keeps the newest ten
#   - the account "svc-deployer", allowed to push images and to deploy Cloud Run services
#   - the trust between GitHub and that account, limited to this repository's main branch
# and it prints the three values GitHub needs. With the GitHub CLI installed (gh) it sets them itself.
#
# Needs: gcloud logged in as an owner of the project, and GCP_PROJECT_ID in .env.
# Usage: ./scripts/setup-ci-deploy.sh
# Cost: nothing. Image storage is a few cents a month.
set -euo pipefail
. "$(dirname "$0")/_common.sh" production

REPO_SLUG="${GITHUB_REPOSITORY:-$(git remote get-url origin | sed -E 's#(git@github\.com:|https://github\.com/)##; s#\.git$##')}"
POOL="github"
PROVIDER="github"
DEPLOYER="svc-deployer"
DEPLOYER_EMAIL="$DEPLOYER@$PROJECT.iam.gserviceaccount.com"
IMAGES="$BASE_SERVICE"
NUMBER="$(project_number)"

echo "Project $PROJECT, GitHub repository $REPO_SLUG"
gcloud services enable iamcredentials.googleapis.com artifactregistry.googleapis.com run.googleapis.com --project "$PROJECT" >/dev/null

# --- 1. Where the images go
if ! gcloud artifacts repositories describe "$IMAGES" --project "$PROJECT" --location "$REGION" >/dev/null 2>&1; then
  gcloud artifacts repositories create "$IMAGES" --project "$PROJECT" --location "$REGION" --repository-format docker --description "Site Visit Copilot container images" >/dev/null
  echo "Image repository $IMAGES created"
fi
POLICY="$(mktemp)"; trap 'rm -f "$POLICY"' EXIT
cat > "$POLICY" <<'JSON'
[
  { "name": "keep-newest-ten", "action": { "type": "Keep" }, "mostRecentVersions": { "keepCount": 10 } },
  { "name": "delete-after-30-days", "action": { "type": "Delete" }, "condition": { "tagState": "ANY", "olderThan": "30d" } }
]
JSON
gcloud artifacts repositories set-cleanup-policies "$IMAGES" --project "$PROJECT" --location "$REGION" --policy "$POLICY" --no-dry-run >/dev/null \
  || echo "Note: the clean-up rule for old images could not be set. Old images then stay until deleted by hand."

# --- 2. The deploy account and what it may do
gcloud iam service-accounts describe "$DEPLOYER_EMAIL" --project "$PROJECT" >/dev/null 2>&1 \
  || gcloud iam service-accounts create "$DEPLOYER" --project "$PROJECT" --display-name "GitHub Actions deploy" >/dev/null
# Deploy new revisions and move traffic. Not: change who may call the service, or read keys.
gcloud projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:$DEPLOYER_EMAIL" --role roles/run.developer --condition None >/dev/null
gcloud artifacts repositories add-iam-policy-binding "$IMAGES" --project "$PROJECT" --location "$REGION" --member "serviceAccount:$DEPLOYER_EMAIL" --role roles/artifactregistry.writer >/dev/null
# A deploy names the account the service runs as, which needs permission to "act as" it.
for target in "$BASE_SERVICE" "$BASE_SERVICE-staging"; do
  SERVICE="$target"
  gcloud iam service-accounts add-iam-policy-binding "$(runtime_account)" --project "$PROJECT" --member "serviceAccount:$DEPLOYER_EMAIL" --role roles/iam.serviceAccountUser >/dev/null
done

# --- 3. Trust between GitHub and the deploy account, for this repository's main branch only
gcloud iam workload-identity-pools describe "$POOL" --project "$PROJECT" --location global >/dev/null 2>&1 \
  || gcloud iam workload-identity-pools create "$POOL" --project "$PROJECT" --location global --display-name "GitHub Actions" >/dev/null
CONDITION="assertion.repository == '$REPO_SLUG' && assertion.ref == 'refs/heads/main'"
MAPPING="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref"
if gcloud iam workload-identity-pools providers describe "$PROVIDER" --project "$PROJECT" --location global --workload-identity-pool "$POOL" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools providers update-oidc "$PROVIDER" --project "$PROJECT" --location global --workload-identity-pool "$POOL" \
    --attribute-mapping "$MAPPING" --attribute-condition "$CONDITION" >/dev/null
else
  gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" --project "$PROJECT" --location global --workload-identity-pool "$POOL" \
    --issuer-uri "https://token.actions.githubusercontent.com" --attribute-mapping "$MAPPING" --attribute-condition "$CONDITION" >/dev/null
fi
gcloud iam service-accounts add-iam-policy-binding "$DEPLOYER_EMAIL" --project "$PROJECT" --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.repository/$REPO_SLUG" >/dev/null

PROVIDER_NAME="projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/providers/$PROVIDER"

# --- 4. The three values the workflow reads. They are names, not secrets.
echo
if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  gh variable set GCP_PROJECT_ID --repo "$REPO_SLUG" --body "$PROJECT"
  gh variable set GCP_WORKLOAD_IDENTITY_PROVIDER --repo "$REPO_SLUG" --body "$PROVIDER_NAME"
  gh variable set GCP_DEPLOY_SERVICE_ACCOUNT --repo "$REPO_SLUG" --body "$DEPLOYER_EMAIL"
  echo "Done. The three repository variables are set, and the next merge to main deploys by itself."
else
  echo "Almost done. Add these three repository variables on GitHub:"
  echo "  https://github.com/$REPO_SLUG/settings/variables/actions  ->  New repository variable"
  echo
  echo "  GCP_PROJECT_ID                  $PROJECT"
  echo "  GCP_WORKLOAD_IDENTITY_PROVIDER  $PROVIDER_NAME"
  echo "  GCP_DEPLOY_SERVICE_ACCOUNT      $DEPLOYER_EMAIL"
  echo
  echo "After that the next merge to main deploys by itself."
fi
echo "Optional: on https://github.com/$REPO_SLUG/settings/environments open \"production\" and add yourself as a"
echo "required reviewer. Then every production deploy waits for one click from you after staging has passed."
