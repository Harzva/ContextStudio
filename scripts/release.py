"""Build, inspect and combine only the expected alpha.16 npm archives. Run from repo root."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import time
import zipfile

CLI = 'contextstudio'
SDK = CLI + '-kernel'
VERSION = '0.2.0-alpha.16'
ABI = '0.1.1'
TARGETS = {
    'darwin-arm64': ('macos-15', 'aarch64-apple-darwin'),
    'darwin-x64': ('macos-15-intel', 'x86_64-apple-darwin'),
    'linux-arm64': ('ubuntu-24.04-arm', 'aarch64-unknown-linux-musl'),
    'linux-x64': ('ubuntu-24.04', 'x86_64-unknown-linux-musl'),
    'win32-x64': ('windows-2022', 'x86_64-pc-windows-msvc'),
}
NATIVES = {SDK + '-' + key: ABI for key in TARGETS}
SHARED = {
    CLI: (Path('packages/cli'), '''
        package.json README.md LICENSE bin/contextstudio.mjs
        web/app.js web/index.html web/style.css web/galaxy-engine.js web/galaxy-view.js
        web/annual-cover.js web/annual-reader.js web/annual-reader.css lib/annual-reader.mjs lib/prompt-trend.mjs lib/source-label.mjs
        lib/annual-prompt.mjs lib/annual-prompt.txt
        lib/xiaomoshu.mjs lib/public-yearbook.mjs lib/pages-film.mjs
        web/prompt-trend.css web/prompt-trend.js web/prompt-trend.html
        lib/annual-usage-reader.mjs lib/annual-usage.mjs lib/report-usage.mjs web/report-usage.css web/report-usage.js
        web/annual-movie.js web/movie-plan.js web/movie-editor.js web/movie-editor.css lib/annual-movie.mjs lib/movie-library.mjs lib/movie-artwork.mjs lib/motion/vendor/lobe-icons.LICENSE
        lib/motion/vendor/kimi-code.LICENSE lib/motion/vendor/bot-studio.LICENSE
        lib/vendor/context-wrapped/local/movie-vocabulary.mjs lib/motion/chapters.js
        lib/motion/stroll.mp3 lib/motion/stroll.json lib/motion/night.mp3 lib/motion/night.json
        lib/motion/SOURCES.md lib/motion/cues.json lib/motion/encode.js lib/motion/meter.json lib/motion/music.mp3 lib/motion/player.html lib/motion/player.js lib/motion/scenes.js lib/motion/sound.js lib/motion/ui.mp3
        lib/motion/vendor/mp4-muxer.LICENSE lib/motion/vendor/mp4-muxer.js lib/motion/vendor/webm-muxer.LICENSE lib/motion/vendor/webm-muxer.js
        lib/annual-sources.mjs lib/local-annual.mjs lib/workbench-annual.mjs lib/antigravity-annual.mjs
        lib/annual-devices.mjs lib/device-book.mjs lib/device-files.mjs
        lib/vendor/context-wrapped/local/collectors/classifier.js lib/vendor/context-wrapped/local/collectors/redactor.js
        lib/vendor/context-wrapped/local/collectors/sources/filter.js lib/vendor/context-wrapped/local/collectors/sources/jsonl-agents.js
        lib/vendor/context-wrapped/local/collectors/sources/sqlite-agents.js lib/vendor/context-wrapped/local/collectors/sources/bot-studio.js
        lib/annual-report.mjs lib/belief-conflicts.mjs lib/botstudio.mjs lib/command-ranking.mjs
        lib/context-protocol.mjs lib/context-store.mjs lib/embeddings.mjs lib/galaxy-data.mjs
        lib/local-projection.mjs lib/mcp.mjs lib/mental-models.mjs lib/observation-consolidator.mjs
        lib/project-uri.mjs lib/promotion-candidate.mjs lib/reader-contract.mjs lib/secret-redactor.mjs
        lib/server.mjs lib/spider-batch.mjs lib/streaming-cursor.mjs lib/sqlite.mjs lib/studio.mjs lib/wrapped-bridge.mjs
        lib/vendor/context-wrapped/LICENSE lib/vendor/context-wrapped/SOURCE.txt
        lib/vendor/context-wrapped/local/index.html lib/vendor/context-wrapped/local/share.js
        lib/vendor/context-wrapped/docs/badges.js lib/vendor/context-wrapped/docs/chapters.js
        lib/vendor/context-wrapped/docs/exhibit.js lib/vendor/context-wrapped/docs/language-race.js
        lib/vendor/context-wrapped/docs/persona.js lib/vendor/context-wrapped/docs/player.js
        lib/vendor/context-wrapped/docs/pricing.js lib/vendor/context-wrapped/docs/reader.js
        lib/vendor/context-wrapped/docs/score.js lib/vendor/context-wrapped/docs/story.js
        lib/vendor/context-wrapped/docs/style.css lib/vendor/context-wrapped/docs/themes.js
        lib/vendor/context-wrapped/docs/toybox-extra-scenes.js lib/vendor/context-wrapped/docs/toybox-mascot.js
        lib/vendor/context-wrapped/docs/toybox-scenes.js lib/vendor/context-wrapped/docs/viewer.js
        lib/vendor/context-wrapped/docs/xray.js'''.split()),
    SDK: (Path('crates/kernel'), '''
        package.json README.md LICENSE THIRD_PARTY_NOTICES.txt bin/contextstudio-kernel.cjs
        lib/index.cjs lib/index.mjs lib/resolve.cjs adapters/botstudio.cjs'''.split()),
}
SUMS = 'SHA256SUMS.alpha.16'
LOCK = Path('crates/kernel/Cargo.lock')
NOTICES = 'THIRD_PARTY_NOTICES.txt'
NPM = 'npm.cmd' if os.name == 'nt' else 'npm'


def check(ok, message):
    if not ok:
        raise ValueError(message)


def output(*cmd):
    return subprocess.check_output(cmd, text=True).strip()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def names(kind):
    check(kind in [*TARGETS, 'shared', 'candidate'], 'Unexpected target')
    native = list(TARGETS) if kind == 'candidate' else [] if kind == 'shared' else [kind]
    return [CLI, SDK] + [SDK + '-' + key for key in native]


def filename(name):
    return name + '-' + (VERSION if name == CLI else ABI) + '.tgz'


def exact(directory, expected):
    files = list(directory.iterdir())
    check(not directory.is_symlink() and sorted(p.name for p in files) == sorted(expected)
          and all(p.is_file() and not p.is_symlink() for p in files),
          f'Unexpected, missing or unsafe files in {directory}')


def inspect_package(directory, name):
    file = directory / filename(name)
    check(file.is_file() and not file.is_symlink() and 0 < file.stat().st_size < 32_000_000, file)
    raw = file.read_bytes()
    info = dict(file=file.name, sha256=sha(raw), size=len(raw),
                integrity='sha512-' + base64.b64encode(hashlib.sha512(raw).digest()).decode())
    if name in SHARED:
        root, allowed = SHARED[name]
    else:
        platform, arch = name[len(SDK)+1:].split('-')
        exe = 'bin/' + SDK + ('.exe' if platform == 'win32' else '')
        root, allowed = SHARED[SDK][0], ['LICENSE', NOTICES, 'package.json', exe]
    content = {}
    with tarfile.open(file, 'r:gz') as archive:
        for entry in archive:
            key = entry.name[len('package/'):]
            check(entry.isreg() and entry.name == 'package/' + key and key in allowed
                  and key not in content and 0 < entry.size < 24_000_000, f'Invalid member of {file}')
            if name in SHARED or platform != 'win32':
                check(entry.mode == (0o755 if key.startswith('bin/') else 0o644), f'Mode {file}/{key}')
            content[key] = archive.extractfile(entry).read()
    check(sorted(content) == sorted(allowed), f'Missing files in {file}')
    for key, data in content.items():
        if name in SHARED or key in ('LICENSE', NOTICES):
            check(data == (root / key).read_bytes(), f'Source mismatch in {file}/{key}')
    check(content['LICENSE'] == Path('LICENSE').read_bytes(), 'License mismatch')
    meta = json.loads(content['package.json'])
    check(meta['name'] == name and meta['version'] == (VERSION if name == CLI else ABI)
          and meta['license'] == 'MIT', f'Identity mismatch in {file}')
    check(meta.get('dependencies', {}) == ({SDK: ABI} if name == CLI else {})
          and meta.get('optionalDependencies', {}) == (NATIVES if name == SDK else {})
          and not set(meta).intersection(['scripts', 'peerDependencies', 'devDependencies',
                                         'bundleDependencies', 'bundledDependencies']),
          f'Dependency mismatch in {file}')
    if name == SDK:
        notices = content[NOTICES].decode().splitlines()
        deps = re.findall(r'\[\[package\]\]\s+name = "([^"]+)"\s+version = "([^"]+)"\s+source = ', LOCK.read_text())
        check(len(deps) == 44 and all(f'{n} {v}' in notices for n, v in deps)
              and 'SQLite amalgamation' in notices
              and 'Zstandard 1.6.0' in notices
              and 'BSD 2-Clause License' in notices and 'BSD 3-Clause License' in notices,
              'Review lockfile and third-party notices')
    if name in NATIVES:
        binary = content[exe]
        info['kernelSha256'] = sha(binary)
        sdk = json.loads((root / 'package.json').read_bytes())
        expected = dict(name=name, version=ABI, description=sdk['description'] + f' ({platform}/{arch})',
                        license='MIT', os=[platform], cpu=[arch], files=['bin', 'LICENSE', NOTICES],
                        kernelSha256=info['kernelSha256'])
        check(meta == expected, f'Invalid platform metadata or executable digest in {file}')
    return info


def context():
    commit = output('git', 'rev-parse', 'HEAD')
    check(os.getenv('GITHUB_SHA', commit) == commit, 'Unexpected checkout')
    return dict(commit=commit, run=os.getenv('GITHUB_RUN_ID', 'local'), lockSha256=sha(LOCK.read_bytes()))


def build_flags(kind):
    flags = ['--remap-path-prefix=' + str(Path.home()) + '=/builder',
             '--remap-path-prefix=' + str(Path.cwd()) + '=/src']
    if kind == 'win32-x64':
        flags.extend(['-C', 'target-feature=+crt-static', '-C', 'link-arg=/Brepro'])
    return flags


def build(kind, folder):
    target = TARGETS[kind][1]
    env = dict(os.environ, CARGO_ENCODED_RUSTFLAGS='\x1f'.join(build_flags(kind)))
    for action in [['test'], ['build', '--release']]:
        subprocess.run(['cargo', *action, '--locked', '--target', target],
                       cwd='crates/kernel', env=env, check=True)
    exe = SDK + ('.exe' if kind == 'win32-x64' else '')
    binary = Path(os.environ.get('CARGO_TARGET_DIR', 'crates/kernel/target')) / target / 'release' / exe
    # Sign the executable here, before pack reads and hashes it, when signing is provisioned.
    subprocess.run(['node', 'crates/kernel/scripts/pack.mjs', '--native-only',
                    '--binary', binary, '--out', folder], check=True)


def environment(kind):
    env = dict(runner=os.getenv('ImageOS', sys.platform), image=os.getenv('ImageVersion'),
               node=output('node', '-v'), npm=output(NPM, '-v'), attempt=os.getenv('GITHUB_RUN_ATTEMPT'))
    if kind in TARGETS:
        check(output('node', '-p', 'process.platform+"-"+process.arch') == kind, 'Wrong build host')
        env.update(target=TARGETS[kind][1], rustc=output('rustc', '-vV'), cargo=output('cargo', '-V'),
                   profile='release --locked', flags=[s.replace(str(Path.cwd()), '$WORKSPACE')
                   .replace(str(Path.home()), '$HOME') for s in build_flags(kind)])
        if kind.startswith('darwin'):
            env.update(compiler=output('clang', '--version').splitlines()[0], sdk=output('xcrun', '--show-sdk-version'))
        if kind.startswith('linux'):
            env.update(compiler=output('musl-gcc', '--version').splitlines()[0],
                       musl=output('dpkg-query', '-W', 'musl-dev'))
    return env


def sums(packages):
    return ''.join(p['sha256'] + '  ' + p['file'] + '\n' for p in packages.values()).encode()


def write(directory, kind, builds):
    packages = {n: inspect_package(directory, n) for n in names(kind)}
    exact(directory, [p['file'] for p in packages.values()])
    manifest = dict(**context(), kind=kind, builds=builds, packages=packages)
    (directory / 'manifest.json').write_bytes((json.dumps(manifest, indent=2) + '\n').encode())
    (directory / SUMS).write_bytes(sums(packages))
    verify(directory, kind)


def verify(directory, kind):
    exact(directory, [filename(n) for n in names(kind)] + [SUMS, 'manifest.json'])
    manifest = json.loads((directory / 'manifest.json').read_bytes())
    packages = {n: inspect_package(directory, n) for n in names(kind)}
    builds = manifest['builds']
    expected = ['shared'] + (list(TARGETS) if kind == 'candidate' else [] if kind == 'shared' else [kind])
    check(sorted(builds) == sorted(expected) and all(builds[k]['target'] == TARGETS[k][1]
          for k in builds if k != 'shared'), 'Build record mismatch')
    check(manifest == dict(**context(), kind=kind, builds=builds, packages=packages)
          and (directory / SUMS).read_bytes() == sums(packages), f'Archive mismatch for {kind}')
    print(f"Verified {kind} ({len(packages)} tarballs) {sha((directory / SUMS).read_bytes())}")
    return manifest


def stage(kind, source, dest):
    check(kind == 'shared' or kind in TARGETS, 'Invalid stage')
    builds = {}
    if kind != 'shared':
        shared = verify(Path('shared'), 'shared')
        builds.update(shared['builds'])
    dest.mkdir()
    for name in names(kind):
        directory = Path('shared') if kind != 'shared' and name in SHARED else source
        inspect_package(directory, name)
        shutil.copyfile(directory / filename(name), dest / filename(name))
    write(dest, kind, {**builds, kind: environment(kind)})


def combine(source, dest):
    canonical = verify(Path('shared'), 'shared')
    builds = canonical['builds']
    check(sorted(p.name for p in source.iterdir()) == sorted('npm-' + k for k in TARGETS),
          'Expected five different platform downloads')
    dest.mkdir()
    for name in SHARED:
        shutil.copyfile(Path('shared') / filename(name), dest / filename(name))
    for kind in TARGETS:
        directory = source / ('npm-' + kind)
        manifest = verify(directory, kind)
        check(manifest['builds']['shared'] == builds['shared'] and all(
              manifest['packages'][n] == canonical['packages'][n] for n in SHARED),
              f'Divergent shared packages for {kind}')
        builds[kind] = manifest['builds'][kind]
        native = filename(SDK + '-' + kind)
        shutil.copyfile(directory / native, dest / native)
    write(dest, 'candidate', builds)


def mac_quickstart(directory, destination):
    """Build the Mac ZIP from this revision and the verified release only."""
    manifest = verify(directory, 'candidate')
    templates = Path('scripts/macos')
    guide = (templates / 'guide.txt').read_text(encoding='utf-8').format(
        version=VERSION, run_id=manifest['run'])
    members = {
        '启动.command': ((templates / '启动.command').read_bytes(), 0o755),
        'launcher.mjs': ((templates / 'launcher.mjs').read_bytes(), 0o644),
        '使用说明.txt': (guide.encode(), 0o644),
    }
    for package in [CLI, SDK, SDK + '-darwin-arm64']:
        # inspect_package has already checked the exact member allowlist and modes.
        with tarfile.open(directory / filename(package), 'r:gz') as tar:
            for entry in tar:
                path = 'node_modules/' + package + '/' + entry.name[len('package/'):]
                check(path not in members and entry.isreg(), f'Invalid member {path}')
                members[path] = (tar.extractfile(entry).read(), entry.mode & 0o755)

    stamp = time.gmtime(int(output('git', 'show', '-s', '--format=%ct', 'HEAD')))[:6]
    with zipfile.ZipFile(destination, 'x') as archive:
        for name, (data, mode) in sorted(members.items()):
            info = zipfile.ZipInfo('ContextStudio/' + name, stamp)
            info.create_system = 3
            info.external_attr = (0o100000 | mode) << 16
            archive.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=8)
    with zipfile.ZipFile(destination) as archive:
        check(len(archive.infolist()) == len(members), 'Unexpected Mac package contents')
        for name, (data, mode) in members.items():
            info = archive.getinfo('ContextStudio/' + name)
            check(archive.read(info) == data and info.external_attr >> 16 == (0o100000 | mode),
                  f'Incorrect file or permissions in Mac bundle: {name}')
    print(f'Verified Apple silicon quick start ({len(members)} files)')


def dry_run(directory):
    for name in names('candidate'):
        info = inspect_package(directory, name)
        packed = json.loads(output(NPM, 'publish', str((directory / filename(name)).resolve()),
                            '--dry-run', '--offline', '--ignore-scripts', '--access=public', '--tag=next', '--json'))
        check(packed['integrity'] == info['integrity'], 'npm integrity mismatch')
        print('Dry run OK', info['file'], info['integrity'])


if __name__ == '__main__':
    cmd, *args = sys.argv[1:]
    if cmd == 'matrix':
        print(json.dumps({'include': [dict(id=k, runner=v[0], target=v[1]) for k, v in TARGETS.items()]}))
    elif cmd == 'build':
        build(args[0], Path(args[1]))
    elif cmd == 'stage':
        stage(args[0], Path(args[1]), Path(args[2]))
    elif cmd == 'combine':
        combine(*map(Path, args))
    elif cmd == 'verify':
        verify(Path(args[0]), args[1] if len(args) > 1 else 'candidate')
    elif cmd == 'mac':
        mac_quickstart(*map(Path, args))
    elif cmd == 'dry-run':
        dry_run(Path(args[0]))
    else:
        raise SystemExit('Expected matrix, build, stage, combine, verify, mac or dry-run')
