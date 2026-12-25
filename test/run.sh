#!/usr/bin/env bash
# Runs the given test files (or all), four at a time, and prints one line per file, then every failure.
cd "$(dirname "$0")/.." && mkdir -p data/test-logs
[ $# -eq 0 ] && set -- $(ls test/*.test.ts | grep -v 00-template)
# Migrations run once, into a template that every file copies. It is only rebuilt when something it is made from changed.
sum=$(cat server/db/migrations/* server/db/migrate.ts server/auth.ts package-lock.json test/00-template.test.ts test/db.ts | sha256sum); if [ "$sum" != "$(cat data/test-logs/template.sum 2>/dev/null)" ]; then
node --disable-warning=ExperimentalWarning --env-file=.env.test --test test/00-template.test.ts > data/test-logs/00-template.log 2>&1 || { cat data/test-logs/00-template.log; exit 1; }; echo "$sum" > data/test-logs/template.sum; fi
for f in "$@"; do n=$(basename "$f" .test.ts); while [ "$(jobs -rp | wc -l)" -ge ${TEST_JOBS:-4} ]; do wait -n; done; (timeout ${TEST_TIME:-300} node --disable-warning=ExperimentalWarning --env-file=.env.test --test "test/$n.test.ts" > "data/test-logs/$n.log" 2>&1; echo "$n $(grep -E '^. (pass|fail) ' "data/test-logs/$n.log" | tr '\n' ' ')") & done; wait
for f in "$@"; do n=$(basename "$f" .test.ts); grep -E '^ *not ok|^  error:|^    [^ ].*(rror|!==)|test.ts:[0-9]+:[0-9]+\)|expected:|actual:' "data/test-logs/$n.log" | grep -v 'location' | sed "s/^/[$n] /" | cut -c1-400; done
bad=0; for f in "$@"; do grep -qE "^. fail 0" "data/test-logs/$(basename "$f" .test.ts).log" || bad=1; done; exit $bad
