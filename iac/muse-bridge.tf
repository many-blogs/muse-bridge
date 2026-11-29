# muse-bridge — IaC resource draft for many-blogs/github.iac
#
# Paste into main.tf (flat layout). No import block: a brand-new repo
# is created by apply (cloudflare.iac precedent). Plan must show
# exactly 1 to add. Mirrors the coltonenglish public blog repo:
# issues, projects, and wiki on.
#
# Apply flow (see github.iac README.md and .github/workflows/tofu.yml):
# PR to main runs fmt -check, init, validate, plan; merge to main
# runs tofu apply -auto-approve in the production environment, with
# runs serialized by the `tofu` concurrency group. Auth is the
# many-blogs-muse-ai-agent GitHub App (PEM from 1Password); state is
# in Backblaze B2 bucket many-blogs-iac. Do not apply from a laptop.

# Muse Bridge: public Jekyll blog about how Muse works, plus the
# push-bridge Worker. Created by apply, no import block.
resource "github_repository" "muse_bridge" {
  name        = "muse-bridge"
  description = "Public notes on how Muse works, and the bridge that lets events reach it."
  visibility  = "public"

  has_issues   = true
  has_projects = true
  has_wiki     = true

  delete_branch_on_merge = true
  vulnerability_alerts   = true
  archive_on_destroy     = true

  lifecycle {
    prevent_destroy = true
  }
}
