# Deploying the timetable

The page at `https://little.tools/timetable/`. A Mac rebuilds it twice a day from
the school's public data.

    launchd on a Mac  →  tt.py  →  S3 (private)  →  CloudFront  →  readers

The Mac does it because EduPage refuses AWS addresses, for weeks at a time. The
build Lambda that did it before is still here, with its timer off, behind the
publish workflow.

**The site is a stack of its own**, at
[nemecec/little-tools](https://github.com/nemecec/little-tools): the domain, the
certificate, the bucket, CloudFront, the landing page and the endpoint a page
posts a fault to. Bring that up first. Everything here reads what it needs from
that stack's outputs — the bucket, the distribution, the alarm topic, the
analytics code, and whether `/report` is answered.

Nothing sits in the request path. Readers get a static object from an edge
cache, so a failed build leaves yesterday's page in service rather than an
error. The generator is deterministic, so a day with no timetable change gives
byte-identical output and the run publishes nothing at all.

The Mac's key does not expire, because the job runs with nobody there to log in.
It belongs to a user that can replace `index.html` and `checked.json` under this
tool's prefix and tell CloudFront about it, and can do nothing else. It lives in
the Mac's Keychain.

## What is here

| file | |
| --- | --- |
| `tool.conf` | the prefix, the domain and the region — read by everything else |
| `tool.yaml` | the Mac's user, the build Lambda, its alarms, the publish role |
| `publish.py` | build and publish — run by the Mac, the Lambda, and by hand |
| `lambda_function.py` | the entry point for the publish workflow |
| `local.sh` | one update from the Mac, run by launchd |
| `deploy.sh` | the commands below |

## Bringing it up

    export AWS_PROFILE=little-tools

    ./deploy.sh stack      the Mac's user, the Lambda, the alarms, the role
    ./deploy.sh code       push the generator into the Lambda
    ./deploy.sh secrets    hand the stack's outputs to the repository
    ./deploy.sh publish    build and publish now, without waiting
    ./deploy.sh mac        have this Mac publish twice a day

`mac` keeps a clone of `main` of its own, under `~/Library/Application Support`,
and brings it up to date before every run. So a change reaches the site by being
pushed, and work in progress in a checkout never does. Run it again to replace
the key.

`stack` runs `code` after itself, because a Lambda with no code in it is not
worth having. `secrets` sets `AWS_PUBLISH_ROLE` and `AWS_BUILD_FUNCTION`; the
workflow needs both and stops if either is missing, so a fork can never
authenticate against somebody else's account by accident. It writes to `REPO`,
which defaults to `nemecec/edupage-timetable`.

Two environment variables on the build function decide where the page opens and
which language it starts in. `./deploy.sh code` sets them from `INITIAL_SCHOOL`,
`INITIAL_CLASS` and `SITE_LANGUAGE`, whose defaults are ProTERA, 8 and et.

A change to the generator reaches the site on the Mac's next run after it is
pushed. To have it at once, `launchctl kickstart gui/$(id -u)/little-tools.timetable`.

## When it publishes

At 6.30 and 13.30, by the Mac's clock. A Mac that was asleep runs it on waking,
and one that was off waits for the next hour. It never happens on a push. The
school's server limits how often one address can ask for everything, and starts
to time out a caller that has just done so several times over. For the same
reason, the determinism check in `check.yml` fetches only when you run it by hand.

A fetch that stalls is retried three times, after 5, 20 and 60 seconds. If it
still fails, nothing is published and the last page stays in service. When no
run has finished for four days, the daily check fails and GitHub writes to you.

## Before it is public

The page republishes TERA's timetable under your domain: every class, the full
names of teachers, and the rooms. All of it is already public on
`tera.edupage.org`, which is where the script reads it from, anonymously and
without a login. Nothing new is exposed.

But an aggregated copy on somebody else's domain can read as official. It also
goes stale in silence if the build stops.

The page says that it is unofficial, under its heading, beside a link to the
school's own page and the date the data was read. A printed sheet carries the
date, and a QR code back to the page if the reader asks for one, rather than the
whole notice. That is worth knowing if sheets are what circulate. Tell the
school before you publish. It takes five minutes.

## When it goes wrong

**A run publishes nothing.** The log is `log.txt` beside the Mac's clone. Two reasons are normal. Either the
timetable did not change, and the page is byte-identical because the generator
is deterministic. Or a school failed to fetch, and the run refused to replace a
full page with a smaller one. The second reason is a hard error, and the log
names the counts. Once you know the cause, `PUBLISH_ANYWAY=1 ./deploy.sh
publish` overrides it.

**Nothing was told about it.** The alarms write to a topic the site's stack
owns, because every tool writes to the same one. If `AlarmTopicArn` came back
empty, the site was brought up without an alarm address: set `ALARM_EMAIL` and
deploy the site again, then `./deploy.sh stack` here.

**The workflow cannot assume the role.** The trust policy names one repository
and one branch. After a rename, deploy the stack again so it names the new one.
