mod delta;
mod events;
mod records;

use events::Session;
use rusqlite::{params, Connection, OptionalExtension, Transaction, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
use std::error::Error;
use std::fs::{self, File, Metadata};
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

type ResultBox<T> = Result<T, Box<dyn Error>>;
// Cache and snapshot namespace. Bump on schema, parser, or projection changes
// that make persisted event state incompatible with a new binary.
const DIR: &str = "contextstudio-index-v1";
const MAX_LINE: u64 = 32 * 1024 * 1024;
const REPORTS: [&str; 5] = ["discovery", "wrapped", "personal", "profile", "roles"];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Request {
    v: u64,
    roots: Vec<PathBuf>,
    cache_dir: PathBuf,
    #[serde(default = "default_reports")]
    reports: BTreeSet<String>,
    #[serde(default)]
    verify: Verify,
    delta: Option<delta::Request>,
}
fn default_reports() -> BTreeSet<String> {
    ["discovery".to_owned()].into()
}
#[derive(Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Verify {
    #[default]
    Stat,
    Digest,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Stats {
    files_seen: usize,
    files_read: usize,
    files_reused: usize,
    files_appended: usize,
    bytes_read: u64,
    bytes_parsed: u64,
    invalid_lines: u64,
    // Physical traffic is counted by bytes_read; parsed sizes and input
    // positions are always logical (uncompressed) JSONL bytes.
    archives_seen: usize,
    archives_decoded: usize,
    oversized_records: u64,
    shadowed_archives: usize,
}

fn canonical_dir(root: &Path) -> ResultBox<PathBuf> {
    if !root.is_absolute() || !root.is_dir() {
        return Err(format!("expected absolute directory: {}", root.display()).into());
    }
    Ok(root.canonicalize()?)
}

fn archive(path: &Path) -> bool {
    path.extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("zst"))
        && path
            .file_stem()
            .and_then(|s| Path::new(s).extension())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("jsonl"))
}

fn collect(
    roots: &BTreeSet<PathBuf>,
    cache: &Path,
    stats: &mut Stats,
) -> ResultBox<BTreeSet<PathBuf>> {
    let mut found = BTreeSet::new();
    let mut visited = BTreeSet::new();
    let mut pending: Vec<_> = roots.iter().cloned().collect();
    while let Some(dir) = pending.pop() {
        if dir.starts_with(cache) || !visited.insert(dir.clone()) {
            continue;
        }
        if dir.canonicalize()? != dir || !fs::symlink_metadata(&dir)?.is_dir() {
            return Err("source directory changed during traversal".into());
        }
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let path = entry.path();
            let typ = entry.file_type()?;
            if typ.is_dir() {
                pending.push(path);
            } else if typ.is_file()
                && (archive(&path)
                    || path
                        .extension()
                        .is_some_and(|e| e.eq_ignore_ascii_case("jsonl")))
            {
                found.insert(path);
            }
        }
    }
    // During rotation the active file and its compressed sibling can coexist.
    // Never follow a symlink in deciding which source to index.
    let mut shadowed = Vec::new();
    for path in found.iter().filter(|p| archive(p)) {
        stats.archives_seen += 1;
        if found.contains(&path.with_extension("")) {
            shadowed.push(path.clone());
        }
    }
    stats.shadowed_archives = shadowed.len();
    for path in shadowed {
        found.remove(&path);
    }
    Ok(found)
}

// Resolve link ancestors before creating anything. Reject parent traversal in
// an uncreated path, since create_dir_all could otherwise create a directory
// that the final normalized path does not refer to.
fn cache_location(base: &Path, roots: &BTreeSet<PathBuf>) -> ResultBox<PathBuf> {
    if !base.is_absolute()
        || base
            .components()
            .any(|c| c == std::path::Component::ParentDir)
    {
        return Err("cacheDir must be an absolute directory without parent traversals".into());
    }
    let mut existing = base;
    loop {
        match fs::symlink_metadata(existing) {
            Ok(_) => break,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                existing = existing
                    .parent()
                    .ok_or("cacheDir has no existing ancestor")?;
            }
            Err(e) => return Err(e.into()),
        }
    }
    let base = canonical_dir(existing)?.join(base.strip_prefix(existing)?);
    if roots
        .iter()
        .any(|r| base.starts_with(r) || r.starts_with(base.join(DIR)))
    {
        return Err("cacheDir must be outside the selected log roots".into());
    }
    Ok(base)
}

fn database(base: &Path) -> ResultBox<(PathBuf, Connection)> {
    if !base.is_absolute() {
        return Err("cacheDir must be absolute".into());
    }
    fs::create_dir_all(base)?;
    let dir = base.canonicalize()?.join(DIR);
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    match builder.create(&dir) {
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => (),
        other => other?,
    }
    let meta = fs::symlink_metadata(&dir)?;
    if !meta.is_dir() {
        return Err("index directory must not be a symlink".into());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if meta.permissions().mode() & 0o077 != 0 {
            return Err("index directory must have private permissions (0700)".into());
        }
    }
    for name in [
        "index.sqlite",
        "index.sqlite-journal",
        "index.sqlite-wal",
        "index.sqlite-shm",
    ] {
        match fs::symlink_metadata(dir.join(name)) {
            Ok(m) if !m.is_file() => return Err("invalid link or file in private cache".into()),
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.into()),
            _ => (),
        }
    }
    let db = Connection::open(dir.join("index.sqlite"))?;
    db.busy_timeout(Duration::from_secs(60))?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS entries (
        path TEXT PRIMARY KEY, stamp TEXT NOT NULL, size INTEGER NOT NULL, depth INTEGER NOT NULL,
        closed INTEGER NOT NULL, digest BLOB NOT NULL, payload BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS delta_scopes(
        scope TEXT PRIMARY KEY, cursor TEXT NOT NULL, tick INTEGER NOT NULL, manifest BLOB NOT NULL
    )",
    )?;
    Ok((dir, db))
}

fn stamp(meta: &Metadata) -> ResultBox<String> {
    let mtime = meta.modified()?.duration_since(UNIX_EPOCH).map_or_else(
        |e| format!("-{}", e.duration().as_nanos()),
        |d| d.as_nanos().to_string(),
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        Ok(format!(
            "{}:{}:{}:{}:{}:{}",
            meta.dev(),
            meta.ino(),
            meta.len(),
            mtime,
            meta.ctime(),
            meta.ctime_nsec()
        ))
    }
    #[cfg(not(unix))]
    {
        Ok(format!("{}:{}", meta.len(), mtime))
    }
}

#[derive(Default)]
struct Row {
    stamp: String,
    size: u64,
    full: bool,
    closed: bool,
    digest: [u8; 32],
}

// The chained digest covers complete logical records, including skipped
// fields. Uncompressed files support resuming from a verified LF boundary.
fn read_records(
    file: &mut File,
    size: u64,
    start: u64,
    digest: [u8; 32],
    session: Option<&mut Session>,
    full: bool,
    stats: &mut Stats,
) -> ResultBox<([u8; 32], bool)> {
    file.seek(SeekFrom::Start(start))?;
    let reader = BufReader::with_capacity(128 * 1024, file.take(size - start));
    let parsing = session.is_some();
    let (digest, closed, read, large) = records::read(reader, start, digest, session, full)?;
    if read != size - start {
        return Err("source shortened during scan".into());
    }
    if parsing {
        stats.oversized_records += large;
    }
    Ok((digest, closed))
}

struct Decoded {
    stamp: String,
    size: u64,
    data: Session,
    digest: [u8; 32],
    closed: bool,
    logical: u64,
    large: u64,
}

// A zstd frame boundary is not a record boundary. Decode the complete stream,
// including concatenated frames, validating the final frame before committing.
// An archive is never extended from a compressed byte offset or written out.
fn decode_archive(path: &Path, full: bool) -> ResultBox<Decoded> {
    let (current, size) = checked_stamp(path)?;
    let file = File::open(path)?;
    if stamp(&file.metadata()?)? != current {
        return Err("archive changed before scan; retry".into());
    }
    if size == 0 {
        return Err("empty Zstandard archive".into());
    }
    let mut data = Session::from_path(path);
    let mut decoder = zstd::Decoder::new((&file).take(size))?;
    decoder.window_log_max(27)?;
    let reader = BufReader::with_capacity(128 * 1024, decoder);
    let (digest, closed, logical, large) = records::read(reader, 0, [0; 32], Some(&mut data), full)
        .map_err(|e| format!("invalid Zstandard archive: {e}"))?;
    if stamp(&file.metadata()?)? != current || checked_stamp(path)?.0 != current {
        return Err("archive changed during scan; retry".into());
    }
    data.remove_delegated();
    Ok(Decoded {
        stamp: current,
        size,
        data,
        digest,
        closed,
        logical,
        large,
    })
}

fn checked_stamp(path: &Path) -> ResultBox<(String, u64)> {
    let meta = fs::symlink_metadata(path)?;
    if !meta.is_file() || path.canonicalize()? != path {
        return Err("source changed to a link or non-file".into());
    }
    Ok((stamp(&meta)?, meta.len()))
}

// A running client can append to its own log while we are parsing it.
// Keep the original stamp and size so the next delta sees the suffix.
// Accept growth only after hashing the bounded prefix again. Rewrites,
// truncation, link changes and replacement still abort the transaction.
fn verify_plain_snapshot(
    path: &Path,
    file: &mut File,
    initial_stamp: &str,
    size: u64,
    digest: [u8; 32],
    stats: &mut Stats,
) -> ResultBox<()> {
    let stable = |handle: &File| -> ResultBox<_> {
        let meta = handle.metadata()?;
        let now = stamp(&meta)?;
        if checked_stamp(path)?.0 != now {
            return Err("source changed during scan; retry".into());
        }
        Ok((now, meta.len()))
    };
    let (now, current_size) = stable(file)?;
    if now == initial_stamp {
        return Ok(());
    }
    if current_size > size {
        let (prefix, _) = read_records(file, size, 0, [0; 32], None, false, stats)?;
        stats.bytes_read += size;
        if prefix == digest && stable(file)?.0 == now {
            return Ok(());
        }
    }
    Err("source changed during scan; retry".into())
}

fn scan_file(
    tx: &Transaction<'_>,
    path: &Path,
    full: bool,
    verify: &Verify,
    stats: &mut Stats,
    previous: Option<&delta::Entry>,
    decoded: Option<Decoded>,
) -> ResultBox<(Option<Session>, [u8; 32])> {
    let name = path.to_str().ok_or("non-UTF-8 JSONL path")?;
    let (current_stamp, size) = checked_stamp(path)?;
    let old: Option<Row> = tx
        .query_row(
            "SELECT stamp,size,depth,closed,digest FROM entries WHERE path=?1",
            [name],
            |r| {
                Ok(Row {
                    stamp: r.get(0)?,
                    size: r.get(1)?,
                    full: r.get(2)?,
                    closed: r.get(3)?,
                    digest: r.get(4)?,
                })
            },
        )
        .optional()?;
    let payload = || -> ResultBox<Session> {
        let blob: Vec<u8> =
            tx.query_row("SELECT payload FROM entries WHERE path=?1", [name], |r| {
                r.get(0)
            })?;
        Ok(serde_json::from_slice(&blob)?)
    };
    // An external consumer already holds this exact projection when its
    // scoped manifest and the current content digest match.
    let cached_payload = |digest: [u8; 32]| -> ResultBox<_> {
        let session = if previous.is_some_and(|e| e.digest == digest) {
            None
        } else {
            Some(payload()?)
        };
        Ok((session, digest))
    };
    let suitable = old.as_ref().filter(|r| r.full || !full);
    if let Some(cached) = suitable.filter(|r| *verify == Verify::Stat && r.stamp == current_stamp) {
        stats.files_reused += 1;
        return cached_payload(cached.digest);
    }

    if archive(path) {
        let decoded = match decoded {
            Some(d) => d,
            None => decode_archive(path, full)?,
        };
        if decoded.stamp != current_stamp || decoded.size != size {
            return Err("archive changed before commit; retry".into());
        }
        stats.archives_decoded += 1;
        stats.bytes_read += size;
        stats.oversized_records += decoded.large;
        let digest = decoded.digest;
        if suitable.is_some_and(|row| row.digest == digest) {
            tx.execute(
                "UPDATE entries SET stamp=?1,size=?2 WHERE path=?3",
                params![current_stamp, size, name],
            )?;
            stats.files_reused += 1;
            return cached_payload(digest);
        }
        stats.files_read += 1;
        stats.bytes_parsed += decoded.logical;
        tx.execute("INSERT OR REPLACE INTO entries(path,stamp,size,depth,closed,digest,payload) VALUES (?1,?2,?3,?4,?5,?6,?7)",
            params![name,current_stamp,size,full,decoded.closed,&digest[..],serde_json::to_vec(&decoded.data)?])?;
        return Ok((Some(decoded.data), digest));
    }

    let mut file = File::open(path)?;
    if stamp(&file.metadata()?)? != current_stamp {
        return Err("source changed before reading; retry".into());
    }
    let mut start = 0;
    let mut digest = [0; 32];
    let mut data = None;
    let mut read_full = full;
    if let Some(cached) = suitable.filter(|r| r.size <= size && (r.size == size || r.closed)) {
        let (prefix, _) = read_records(&mut file, cached.size, 0, [0; 32], None, false, stats)?;
        stats.bytes_read += cached.size;
        if prefix == cached.digest {
            if cached.size == size {
                verify_plain_snapshot(path, &mut file, &current_stamp, size, prefix, stats)?;
                tx.execute(
                    "UPDATE entries SET stamp=?1 WHERE path=?2",
                    params![current_stamp, name],
                )?;
                stats.files_reused += 1;
                return cached_payload(prefix);
            }
            stats.files_appended += 1;
            start = cached.size;
            digest = prefix;
            // Do not collect new raw text for a metadata-only request. If
            // previously retained full text exists, downgrade before extending.
            if cached.full && !full {
                let mut cached_data = payload()?;
                cached_data.discard_text();
                data = Some(cached_data);
            } else {
                data = Some(payload()?);
                read_full = cached.full;
            }
        }
    }
    let mut data = data.unwrap_or_else(|| Session::from_path(path));
    let (digest, closed) = read_records(
        &mut file,
        size,
        start,
        digest,
        Some(&mut data),
        read_full,
        stats,
    )?;
    verify_plain_snapshot(path, &mut file, &current_stamp, size, digest, stats)?;
    data.remove_delegated();
    stats.files_read += 1;
    stats.bytes_read += size - start;
    stats.bytes_parsed += size - start;
    tx.execute("INSERT OR REPLACE INTO entries(path,stamp,size,depth,closed,digest,payload) VALUES (?1,?2,?3,?4,?5,?6,?7)",
        params![name,current_stamp,size,read_full,closed,&digest[..],serde_json::to_vec(&data)?])?;
    Ok((Some(data), digest))
}

fn execute(req: Request) -> ResultBox<Value> {
    if req.v != 1
        || req.roots.is_empty()
        || req.reports.is_empty()
        || !req.reports.iter().all(|r| REPORTS.contains(&r.as_str()))
    {
        return Err("expected v:1, nonempty roots, and reports chosen from discovery,wrapped,personal,profile,roles".into());
    }
    let roots = req
        .roots
        .iter()
        .map(|p| canonical_dir(p))
        .collect::<ResultBox<BTreeSet<_>>>()?;
    let base = cache_location(&req.cache_dir, &roots)?;
    let (cache, mut db) = database(&base)?;
    if roots.iter().any(|p| p.starts_with(&cache)) {
        return Err("source root cannot be the private index".into());
    }
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let mut stats = Stats::default();
    let paths = collect(&roots, &cache, &mut stats)?;
    let full = req.reports.contains("wrapped") || req.reports.contains("personal");
    stats.files_seen = paths.len();
    let mut changes = req
        .delta
        .as_ref()
        .map(|request| delta::ChangeSet::open(&tx, &roots, &req.reports, request))
        .transpose()?;
    let mut sessions = Vec::new();
    let mut snapshot = Sha256::new();
    snapshot.update(DIR.as_bytes());
    snapshot.update([0]);
    for r in &roots {
        snapshot.update(r.to_str().ok_or("non-UTF-8 source root")?.as_bytes());
        snapshot.update([0]);
    }
    snapshot.update([0]);
    // Bound simultaneous decoder work and preserve deterministic manifest order.
    // Only the main thread accesses the SQLite transaction.
    let parallelism = std::thread::available_parallelism().map_or(1, |n| n.get().min(4));
    let ordered: Vec<_> = paths.iter().collect();
    for group in ordered.chunks(parallelism) {
        let mut pending = Vec::new();
        if group.len() > 1 {
            for &p in group.iter().filter(|p| archive(p)) {
                let (stamp, _) = checked_stamp(p)?;
                let name = p.to_str().ok_or("non-UTF-8 JSONL path")?;
                if req.verify != Verify::Stat || !tx.query_row(
                    "SELECT EXISTS(SELECT 1 FROM entries WHERE path=?1 AND stamp=?2 AND depth>=?3)",
                    params![name,stamp,full], |r| r.get::<_,bool>(0))? {
                    pending.push(p);
                }
            }
        }
        let mut ready = std::collections::BTreeMap::new();
        if pending.len() > 1 {
            std::thread::scope(|scope| -> ResultBox<()> {
                let jobs: Vec<_> = pending
                    .into_iter()
                    .map(|p| {
                        (
                            p,
                            scope.spawn(move || decode_archive(p, full).map_err(|e| e.to_string())),
                        )
                    })
                    .collect();
                for (p, job) in jobs {
                    let d = job.join().map_err(|_| "archive worker failed")??;
                    ready.insert(p, d);
                }
                Ok(())
            })?;
        }
        for &path in group {
            let name = path.to_str().ok_or("non-UTF-8 JSONL path")?;
            let prior = changes.as_ref().and_then(|c| c.previous(name));
            let (session, digest) = scan_file(
                &tx,
                path,
                full,
                &req.verify,
                &mut stats,
                prior,
                ready.remove(path),
            )?;
            let entry = if let Some(previous) = prior.filter(|e| e.digest == digest) {
                previous.clone()
            } else {
                let session = session.ok_or("internal error: missing changed session")?;
                let item = session.project(name, full);
                let recognized = item.is_some();
                sessions.extend(item);
                delta::Entry {
                    digest,
                    recognized,
                    invalid: session.invalid,
                }
            };
            stats.invalid_lines += entry.invalid;
            if let Some(changes) = &mut changes {
                changes.record(name, entry);
            }
            snapshot.update(name.as_bytes());
            snapshot.update([0]);
            snapshot.update(digest);
        }
    }
    // Evict missing files within the successfully enumerated roots only.
    let mut query = tx.prepare("SELECT path FROM entries")?;
    let mut stale = Vec::new();
    for name in query.query_map([], |row| row.get::<_, String>(0))? {
        let name = name?;
        let path = Path::new(&name);
        if roots.iter().any(|r| path.starts_with(r)) && !paths.contains(path) {
            stale.push(name);
        }
    }
    drop(query);
    for name in stale {
        tx.execute("DELETE FROM entries WHERE path=?1", [name])?;
    }
    let snapshot = format!("{:x}", snapshot.finalize());
    let mut result =
        json!({"v":1,"snapshot":snapshot,"reports":req.reports,"sessions":sessions,"stats":stats});
    if let Some(changes) = changes {
        result["delta"] = changes.finish(&tx, &snapshot)?;
    }
    tx.commit()?;
    Ok(result)
}

pub fn run(value: Value) -> Result<Value, String> {
    let req = serde_json::from_value(value).map_err(|e| format!("invalid scan request: {e}"))?;
    execute(req).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests;
