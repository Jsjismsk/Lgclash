"""Build a Finder drag-install window without scripting the user's Finder."""
import subprocess
import sys
from pathlib import Path

from dmgbuild import build_dmg


application, output = map(Path, sys.argv[1:])


def verify_contents(mount, _settings):
    bundle = Path(mount, application.name)
    subprocess.run(
        ["/usr/bin/codesign", "--verify", "--deep", "--strict", "--all-architectures", str(bundle)],
        check=True,
    )
    if Path(mount, "Applications").readlink() != Path("/Applications"):
        raise RuntimeError("Applications link is missing from installer")


build_dmg(
    str(output), "Lgclash Installer",
    settings={
        "format": "UDZO",
        "files": [str(application)],
        "symlinks": {"Applications": "/Applications"},
        "icon": str(application / "Contents/Resources/Lgclash.icns"),
        "background": str(output.with_name("installer.png")),
        "window_rect": ((200, 140), (680, 420)),
        "default_view": "icon-view",
        "icon_locations": {application.name: (182, 193), "Applications": (498, 193)},
        "icon_size": 104,
        "text_size": 14,
        "create_hook": verify_contents,
    },
)
