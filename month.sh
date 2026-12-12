#!/bin/bash
# Fetches the fund houses' portfolios from this Mac and puts them online: the same as the GitHub job, from an Indian
# connection (some fund house sites refuse GitHub's computers, which are in the US). Run it when GitHub emails you
# that a fund house is still missing after the 10th, or whenever you like: what is already there is not fetched again.
#
#   ./month.sh              last month
#   ./month.sh 2026-11      a month of your choice
#   ./month.sh --house=sbi  only these fund houses (ids from fund-houses.json)
#
# Chrome opens a few pages by itself while it runs: leave it until this says it is done. Nothing is installed on the
# Mac and nothing keeps running afterwards.
set -e
cd "$(dirname "$0")"
if [ "$(git branch --show-current)" != "main" ]; then echo "Switch to main first:  git checkout main"; exit 1; fi

echo "Getting what GitHub has published..."
git pull --rebase --autostash --quiet
npm install --no-audit --no-fund --silent
if ! npm test --silent > /dev/null 2>&1; then echo "The tests fail, so nothing was published. Run  npm test  to see why."; exit 1; fi

npm run month --silent -- "$@"

git add -A docs data
if git diff --cached --quiet; then echo; echo "Nothing new to publish."; exit 0; fi
git commit -q -m "Update holdings data"
git pull --rebase --quiet
git push -q
echo
echo "Done: published and pushed. The site has it in a minute or two."
