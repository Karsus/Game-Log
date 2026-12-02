#!/usr/bin/env python3
"""Keep three Game-Log release images on this TrueNAS host. Default to a preview."""

import argparse
import json
import subprocess

REPOSITORY = "ghcr.io/karsus/game-log"
RELEASE_LABEL = "io.github.karsus.game-log.release=true"
RETAIN = 3


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


def images_to_remove(images, in_use):
    # Keep images used by stopped containers too, including a pinned older version.
    protected = {image["Id"] for image in images
                 if image["Id"] in in_use or REPOSITORY + ":stable" in (image.get("RepoTags") or [])}
    for image in sorted(images, key=lambda item: item["Created"], reverse=True):
        if len(protected) >= RETAIN:
            break
        protected.add(image["Id"])
    return [image for image in images if image["Id"] not in protected]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="remove eligible images")
    args = parser.parse_args()
    ids = docker("image", "ls", "--no-trunc", "--quiet", "--filter", "label=" + RELEASE_LABEL)
    if not ids:
        return
    images = json.loads(docker("image", "inspect", *dict.fromkeys(ids.splitlines())))
    candidates = []
    for image in images:
        tags = image.get("RepoTags") or []
        if any(tag != "<none>:<none>" and not tag.startswith(REPOSITORY + ":") for tag in tags):
            continue
        candidates.append(image)

    containers = docker("container", "ls", "--all", "--quiet")
    in_use = set()
    if containers:
        in_use.update(docker("container", "inspect", "--format", "{{.Image}}",
                             *containers.splitlines()).splitlines())
    for image in images_to_remove(candidates, in_use):
        print(("Removing" if args.apply else "Would remove"), image["Id"], image["Created"], flush=True)
        if args.apply:
            # Delete by immutable ID. Docker refuses if a container acquired it or
            # multiple tags still reference it. Never force-delete or prune globally.
            docker("image", "rm", image["Id"])


if __name__ == "__main__":
    main()
