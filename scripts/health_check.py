import json
import sys
import urllib.error
import urllib.request


def main():
    if len(sys.argv) != 2:
        print(
            "Usage: python3 health_check.py <BASE_URL>",
            file=sys.stderr
        )
        return 1

    base_url = sys.argv[1].rstrip("/")

    paths = [
        "/",
        "/games/dodge/game-config.json",
        "/data/release.json",
    ]

    try:
        for path in paths:
            url = base_url + path

            with urllib.request.urlopen(url, timeout=5) as response:
                if response.status != 200:
                    raise RuntimeError(
                        f"HTTP {response.status}: {url}"
                    )

                content = response.read()

                if path.endswith(".json"):
                    json.loads(content)

                print(f"OK: {url}")

        print("Health Check successful")
        return 0

    except (
        urllib.error.URLError,
        ValueError,
        RuntimeError,
        TimeoutError,
    ) as error:
        print(
            f"Health Check failed: {error}",
            file=sys.stderr
        )
        return 1


if __name__ == "__main__":
    sys.exit(main())