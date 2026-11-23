#!/usr/bin/env bash
#
# deploy.sh — build (optional), sync dist/ to S3, invalidate CloudFront.
#
# Bucket name and CloudFront distribution ID are read from Terraform state
# (`terraform output` in infra/). Falls back to the values baked into this
# script if Terraform isn't available or the outputs are empty.
#
# Usage:
#   scripts/deploy.sh             # build, then deploy
#   scripts/deploy.sh --no-build  # deploy existing dist/ without building
#   scripts/deploy.sh --build     # build first (default)
#
# Env overrides (take precedence over Terraform output):
#   S3_BUCKET, CLOUDFRONT_DISTRIBUTION_ID, AWS_REGION

set -euo pipefail

# --- config -----------------------------------------------------------------

# Fallbacks — kept in sync with infra/outputs.tf. Updated automatically when
# Terraform is available, so these only matter if `terraform output` fails.
DEFAULT_S3_BUCKET="grafly.io"
DEFAULT_CLOUDFRONT_DIST_ID="E1J8VI1RGWC94Y"
DEFAULT_AWS_REGION="us-east-1"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST_DIR="$ROOT_DIR/dist"
TF_DIR="$ROOT_DIR/infra"

# --- parse args --------------------------------------------------------------

BUILD=1
for arg in "$@"; do
  case "$arg" in
    --build)    BUILD=1 ;;
    --no-build) BUILD=0 ;;
    -h|--help)
      sed -n '2,16p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

# --- helpers -----------------------------------------------------------------

log()  { printf '\033[1;34m▶\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m✓\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m✗\033[0m %s\n' "$*" >&2; exit 1; }

# Read a single Terraform output as a raw string. Empty/failure => "".
tf_output() {
  local name="$1"
  (cd "$TF_DIR" && terraform output -raw "$name" 2>/dev/null) || true
}

# --- resolve bucket + distribution id ----------------------------------------

resolve() {
  # $1 = env var name, $2 = tf output name, $3 = default value
  local env_name="$1" tf_name="$2" default="$3"
  local val
  val="${!env_name:-}"
  if [ -z "$val" ]; then val="$(tf_output "$tf_name")"; fi
  if [ -z "$val" ]; then val="$default"; fi
  echo "$val"
}

S3_BUCKET="$(resolve S3_BUCKET s3_bucket_name "$DEFAULT_S3_BUCKET")"
CF_DIST_ID="$(resolve CLOUDFRONT_DISTRIBUTION_ID cloudfront_distribution_id "$DEFAULT_CLOUDFRONT_DIST_ID")"
AWS_REGION="${AWS_REGION:-$(tf_output aws_region)}"
AWS_REGION="${AWS_REGION:-$DEFAULT_AWS_REGION}"

[ -n "$S3_BUCKET" ]  || die "Could not resolve S3 bucket name."
[ -n "$CF_DIST_ID" ] || die "Could not resolve CloudFront distribution ID."

# --- preflight ---------------------------------------------------------------

command -v aws >/dev/null 2>&1 || die "aws CLI not found in PATH. Install: https://aws.amazon.com/cli/"
[ -d "$DIST_DIR" ] || die "dist/ not found at $DIST_DIR — run with --build or build first."
[ -n "$(ls -A "$DIST_DIR" 2>/dev/null)" ] || die "dist/ is empty — run with --build or build first."

# --- build -------------------------------------------------------------------

if [ "$BUILD" -eq 1 ]; then
  log "Building (npm run build)…"
  (cd "$ROOT_DIR" && npm run build)
  ok "Build complete."
fi

# --- deploy ------------------------------------------------------------------

log "Deploying dist/ → s3://$S3_BUCKET/  (region: $AWS_REGION)"
aws s3 sync "$DIST_DIR/" "s3://$S3_BUCKET/" \
  --region "$AWS_REGION" \
  --delete
ok "S3 sync complete."

log "Invalidating CloudFront distribution $CF_DIST_ID (/*)…"
INVALIDATION_ID="$(
  aws cloudfront create-invalidation \
    --distribution-id "$CF_DIST_ID" \
    --paths '/*' \
    --query 'Invalidation.Id' \
    --output text
)"
ok "Invalidation created: $INVALIDATION_ID"

cat <<EOF

  Done.
  Bucket:       s3://$S3_BUCKET/
  Invalidate:   $INVALIDATION_ID  ($CF_DIST_ID)
  Site:         https://$S3_BUCKET

EOF
