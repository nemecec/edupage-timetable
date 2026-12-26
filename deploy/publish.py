"""Build the timetable page and publish it to the site bucket.

Run by the repository's publish workflow, and usable by hand for the first
upload or a one-off. Talks to AWS through the CLI, so it needs nothing installed
beyond what `tt.py` already needs: nothing.

    BUCKET=... DISTRIBUTION=... python3 deploy/publish.py

The address it publishes to comes from tool.conf. The environment overrides
it.
"""

import base64
import contextlib
import datetime
import io
import json
import os
import pathlib
import re
import subprocess
import sys
import tarfile
import tempfile
import uuid

# Run from a checkout, tt.py is one directory up. Run from the Lambda bundle,
# it sits alongside. Both are on the path so neither layout is special.
_here = pathlib.Path(__file__).resolve().parent
for candidate in (_here.parent, _here):
    if str(candidate) not in sys.path:
        sys.path.insert(0, str(candidate))

import tt

HERE = _here


def configured(name, fallback=""):
    """From the environment, else from tool.conf, which is the one place the
    site's address is written down."""
    if os.environ.get(name):
        return os.environ[name]
    for line in (HERE / "tool.conf").read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line.startswith(f"{name}=") and not line.startswith("#"):
            return line.split("=", 1)[1].strip()
    return fallback


BUCKET = os.environ["BUCKET"]
DISTRIBUTION = os.environ["DISTRIBUTION"]
PREFIX = configured("PREFIX").strip("/")
GOATCOUNTER = configured("GOATCOUNTER")
# Where the page posts a fault it could not survive. Same origin, so the policy
# that lets the page reach nothing at all still lets it reach this. One switch
# with the stack, so the page cannot post to a path nothing answers.
REPORT_PATH = "/report" if configured("REPORT_ERRORS", "yes") == "yes" else ""
EDUPAGE = os.environ.get("EDUPAGE", "tera")
YEAR = int(configured("YEAR", str(tt.school_year())))
INITIAL_SCHOOL = os.environ.get("INITIAL_SCHOOL", "")
INITIAL_CLASS = os.environ.get("INITIAL_CLASS", "")
LANGUAGE = os.environ.get("SITE_LANGUAGE", "en")
REGION = os.environ.get("AWS_REGION") or configured("REGION", "eu-central-1")
CLOUDFRONT_REGION = "us-east-1"   # a global service, but the CLI wants a region

HTML = "text/html; charset=utf-8"
CACHE = "public, max-age=300"
# Left beside the page by every run that got to the end, whether or not there
# was anything to publish. The page itself cannot say so: a week that did not
# change is not uploaded again, so its date stands still.
NOTE = "checked.json"


# S3 and CloudFront are reached through boto3 where it exists — inside a Lambda
# — and through the CLI everywhere else, so a checkout needs nothing installed.
try:
    import boto3
except ImportError:
    boto3 = None


class ThroughCli:
    def get(self, key):
        with tempfile.TemporaryDirectory() as tmp:
            out = os.path.join(tmp, "current")
            done = subprocess.run(["aws", "--region", REGION, "s3", "cp",
                                   f"s3://{BUCKET}/{key}", out], capture_output=True)
            if done.returncode == 0:
                return pathlib.Path(out).read_bytes()
            why = done.stderr.decode("utf-8", "replace")
            if "does not exist" in why or "Not Found" in why or "NoSuchKey" in why:
                return None            # nothing published yet, which is fine
            raise SystemExit(f"cannot read what is live at {key}: {why.strip()}")

    def put(self, key, body, kind=HTML, cache=CACHE):
        with tempfile.TemporaryDirectory() as tmp:
            local = pathlib.Path(tmp, "upload")
            local.write_bytes(body)
            subprocess.run(["aws", "--region", REGION, "s3", "cp", str(local),
                            f"s3://{BUCKET}/{key}", "--content-type", kind,
                            "--cache-control", cache], check=True, capture_output=True)

    def invalidate(self, paths):
        subprocess.run(["aws", "--region", CLOUDFRONT_REGION, "cloudfront",
                        "create-invalidation", "--distribution-id", DISTRIBUTION,
                        "--paths", *paths], check=True, capture_output=True)


class ThroughBoto:
    def __init__(self):
        self.s3 = boto3.client("s3", region_name=REGION)
        self.cloudfront = boto3.client("cloudfront", region_name=CLOUDFRONT_REGION)

    def get(self, key):
        try:
            return self.s3.get_object(Bucket=BUCKET, Key=key)["Body"].read()
        except self.s3.exceptions.NoSuchKey:
            return None
        except self.s3.exceptions.ClientError as exc:
            # The role holds s3:ListBucket, so a missing key answers 404 and
            # only a missing key does. A 403 here is a broken policy, and
            # "nothing published yet" turns off the guard below at exactly the
            # moment it is needed.
            if exc.response["Error"]["Code"] in ("NoSuchKey", "404"):
                return None
            raise

    def put(self, key, body, kind=HTML, cache=CACHE):
        self.s3.put_object(Bucket=BUCKET, Key=key, Body=body,
                           ContentType=kind, CacheControl=cache)

    def invalidate(self, paths):
        # The reference must differ every time. Reuse it and CloudFront hands
        # back the first invalidation instead of making a new one, so every
        # night after the first then does nothing at all.
        self.cloudfront.create_invalidation(
            DistributionId=DISTRIBUTION,
            InvalidationBatch={"Paths": {"Quantity": len(paths), "Items": list(paths)},
                               "CallerReference": uuid.uuid4().hex})


store = ThroughBoto() if boto3 else ThroughCli()


def build():
    client = tt.EduPage(EDUPAGE, cache_dir=os.environ.get("CACHE_DIR"), refresh=True)
    schools = tt.collect(client, YEAR, None, False)
    school, klass = tt.pick_initial(schools, INITIAL_SCHOOL or None, INITIAL_CLASS or None)
    page = tt.render_html(schools, EDUPAGE, YEAR, school, klass, LANGUAGE,
                          built=datetime.date.today().isoformat(), goatcounter=GOATCOUNTER,
                          report_path=REPORT_PATH)
    slots = sum(len(c["entries"]) for s in schools for c in s["classes"])
    return page.encode("utf-8"), len(schools), slots


def fetched():
    """Today's answers from the school, as one base64 gzipped tar.

    The daily check runs on a GitHub runner, and the school's server does not
    answer those: a connection to it times out, wherever the runner is. It
    answers this, which is why the nightly build works. So the check asks here
    for the data and then builds the page itself, with its own generator and
    its own renderer, exactly as it would have.

    Only the fetch. Nothing is rendered and nothing is published, so asking
    costs the school one read and the site nothing at all.
    """
    with tempfile.TemporaryDirectory() as into:
        client = tt.EduPage(EDUPAGE, cache_dir=into, refresh=True)
        tt.collect(client, YEAR, None, False)
        packed = io.BytesIO()
        # Sorted and stripped of who wrote them, so two fetches of one week
        # differ only where the week does.
        with tarfile.open(fileobj=packed, mode="w:gz", compresslevel=9) as tar:
            for name in sorted(os.listdir(into)):
                info = tar.gettarinfo(os.path.join(into, name), arcname=name)
                info.mtime, info.uid, info.gid = 0, 0, 0
                info.uname = info.gname = ""
                with open(os.path.join(into, name), "rb") as fh:
                    tar.addfile(info, fh)
    return base64.b64encode(packed.getvalue()).decode("ascii")


def published(key):
    """What is on the site now, or None if nothing is."""
    return store.get(key)


def timetables_in(page):
    """How many timetables a published page carries, or None if it cannot be told.

    Read out of the page's own data blob rather than guessed from the
    markup. The keys are shortened on the way in, and `ttNum` is written `n`.
    So a count of a long name finds nothing, and answers "no schools live"
    without a word.

    Timetables and not entries in the picker: one file can be offered as two
    schools, and each part carries the number it came out of in `tt`. The build
    counts the files it read, and this has to answer the same question or the
    check below compares two different ones.
    """
    found = re.search(rb'<script id="data" type="application/json">(.*?)</script>',
                      page, re.S)
    if not found:
        return None
    try:
        schools = json.loads(found.group(1).decode("utf-8"))["schools"]
        return len({s.get("tt", s["n"]) for s in schools})
    except (ValueError, KeyError, TypeError):
        return None


def same(a, b):
    """Equal but for the build stamp, which moves every day on its own."""
    strip = lambda x: re.sub(rb'"built":\s*"[^"]*"', b'"built":""', x)
    return strip(a) == strip(b)


def upload(text, key):
    store.put(key, text if isinstance(text, bytes) else text.encode("utf-8"))


def leave_note(warnings):
    """Say that a run finished, when, and what it warned of. The daily check
    reads this, since nobody reads the log of the machine that ran."""
    now = datetime.datetime.now(datetime.timezone.utc)
    store.put(f"{PREFIX}/{NOTE}" if PREFIX else NOTE,
              json.dumps({"checked": now.isoformat(timespec="seconds"),
                          "warnings": warnings}, ensure_ascii=False).encode("utf-8"),
              "application/json", "no-cache")


def main(argv=None):
    if (sys.argv[1:] if argv is None else argv) == ["--fetch"]:
        print(fetched())
        return 0

    heard = io.StringIO()
    try:
        with contextlib.redirect_stderr(heard):
            body, schools, slots = build()
    finally:
        sys.stderr.write(heard.getvalue())
    warnings = [line for line in heard.getvalue().splitlines()
                if line.startswith("warning:")]
    key = f"{PREFIX}/index.html" if PREFIX else "index.html"

    current = published(key)
    if current is not None and same(current, body):
        print(f"{key}: unchanged, nothing published")
        leave_note(warnings)
        return 0

    # A timetable that errors upstream is skipped with a warning rather than
    # failing the build, which is right for one class going missing and wrong
    # for a whole school. Refuse to replace a page with a smaller one unless
    # told to. The previous page keeps serving, and the run is visibly red.
    if current is not None and not os.environ.get("PUBLISH_ANYWAY"):
        was = timetables_in(current)
        if was is not None and schools < was:
            raise SystemExit(
                f"refusing to publish: {schools} schools built, {was} are live. "
                f"A timetable probably failed to fetch. Set PUBLISH_ANYWAY=1 to override.")

    upload(body, key)
    # Only this tool's own path. The landing page and the 404 belong to the
    # site, which publishes them itself — a page that lists every tool cannot
    # be written by one of them.
    store.invalidate([f"/{PREFIX}/*" if PREFIX else "/*"])
    print(f"published {key}: {schools} schools, {slots} lesson slots, {len(body)} bytes")
    leave_note(warnings)
    return 0


if __name__ == "__main__":
    sys.exit(main())
