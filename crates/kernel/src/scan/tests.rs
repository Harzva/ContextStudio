use super::*;
use std::io::Write;
use std::sync::atomic::{AtomicU64, Ordering};

static COUNTER: AtomicU64 = AtomicU64::new(0);
struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        let id = COUNTER.fetch_add(1, Ordering::Relaxed);
        let p = std::env::temp_dir().join(format!("ctx-scan-test-{}-{id}", std::process::id()));
        fs::create_dir(&p).unwrap();
        fs::create_dir(p.join("logs")).unwrap();
        Self(p)
    }
    fn scan(&self, reports: &[&str], verify: &str) -> Value {
        run(json!({"v":1,"cacheDir":self.0.join("cache"),"roots":[self.0.join("logs")],"reports":reports,"verify":verify})).unwrap()
    }
    fn path(&self) -> PathBuf {
        self.0.join("logs/a.jsonl")
    }
    fn append(&self, row: &Value) {
        writeln!(
            fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(self.path())
                .unwrap(),
            "{row}"
        )
        .unwrap();
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
fn claude(text: &str) -> Value {
    json!({"type":"user","sessionId":"abc","cwd":"/project","message":{"role":"user","content":text}})
}
#[test]
fn shared_reports_and_verified_append() {
    let f = Fixture::new();
    f.append(&claude("a real private prompt"));
    f.append(&json!({"type":"user","sessionId":"abc","message":{"role":"user","content":[{"type":"tool_result","content":"private tool output"}]}}));
    f.append(&json!({"type":"user","sessionId":"abc","isSidechain":true,"message":{"role":"user","content":"delegated job"}}));
    let cold = f.scan(&["discovery"], "stat");
    assert_eq!(cold["sessions"][0]["userCount"], 1);
    assert!(cold["sessions"][0].get("inputs").is_none());
    let data = fs::read(f.0.join("cache").join(DIR).join("index.sqlite")).unwrap();
    assert!(!data.windows(13).any(|v| v == b"private prompt"));
    let all = f.scan(&REPORTS, "stat");
    assert_eq!(cold["snapshot"], all["snapshot"]);
    assert_eq!(
        all["sessions"][0]["inputs"][0]["text"],
        "a real private prompt"
    );
    assert_eq!(all["stats"]["filesRead"], 1);
    let warm = f.scan(&["personal"], "stat");
    assert_eq!(warm["stats"]["bytesRead"], 0);
    let validated = f.scan(&["profile"], "digest");
    assert!(validated["stats"]["bytesRead"].as_u64().unwrap() > 0);
    assert_eq!(validated["stats"]["bytesParsed"], 0);
    assert!(validated["sessions"][0].get("inputs").is_none());
    f.append(&claude("another"));
    let changed = f.scan(&["personal"], "stat");
    assert_eq!(changed["stats"]["filesAppended"], 1);
    assert_eq!(
        changed["sessions"][0]["inputs"].as_array().unwrap().len(),
        2
    );
    assert!(
        changed["stats"]["bytesParsed"].as_u64().unwrap()
            < changed["stats"]["bytesRead"].as_u64().unwrap()
    );
    let rewritten = fs::read_to_string(f.path())
        .unwrap()
        .replace("a real private prompt", "a fake private prompt");
    fs::write(f.path(), rewritten).unwrap();
    f.append(&claude("third"));
    let changed = f.scan(&["personal"], "stat");
    assert_eq!(changed["stats"]["filesAppended"], 0);
    assert_eq!(
        changed["sessions"][0]["inputs"][0]["text"],
        "a fake private prompt"
    );
    fs::remove_file(f.path()).unwrap();
    assert!(f.scan(&["personal"], "stat")["sessions"]
        .as_array()
        .unwrap()
        .is_empty());
}

#[test]
fn scope_private_and_partial_tail() {
    let f = Fixture::new();
    let data = claude("accepted").to_string();
    fs::write(f.path(), &data[..data.len() - 1]).unwrap();
    let first = f.scan(&["personal"], "stat");
    assert!(first["sessions"].as_array().unwrap().is_empty());
    write!(
        fs::OpenOptions::new().append(true).open(f.path()).unwrap(),
        "}}"
    )
    .unwrap();
    assert_eq!(f.scan(&["personal"], "stat")["sessions"][0]["userCount"], 1);
    let other = f.0.join("logs2");
    fs::create_dir(&other).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(f.path(), other.join("link.jsonl")).unwrap();
    let scoped =
        run(json!({"v":1,"cacheDir":f.0.join("cache"),"roots":[other],"reports":["personal"]}))
            .unwrap();
    assert_eq!(scoped["stats"]["filesSeen"], 0);
    assert!(scoped["sessions"].as_array().unwrap().is_empty());
}

#[test]
fn codex_transport_duplicates_and_late_delegation() {
    let f = Fixture::new();
    f.append(&json!({"type":"session_meta","payload":{"id":"S","cwd":"/codex"}}));
    f.append(&json!({"type":"turn_context","payload":{"turn_id":"1"}}));
    f.append(&json!({"type":"response_item","payload":{"role":"user","type":"message","content":[{"type":"input_text","text":"human"}]}}));
    f.append(&json!({"type":"event_msg","payload":{"type":"user_message","message":"human"}}));
    f.append(&json!({"type":"event_msg","payload":{"type":"user_message","message":"<subagent_notification>internal</subagent_notification>"}}));
    f.append(&json!({"type":"event_msg","payload":{"type":"user_message","message":"hidden","turn_id":"2"}}));
    f.append(
        &json!({"type":"turn_attribution","payload":{"turn_id":"2","parent_turn_id":"parent"}}),
    );
    f.append(&json!({"type":"response_item","payload":{"type":"function_call"}}));
    let session = &f.scan(&["wrapped"], "digest")["sessions"][0];
    assert_eq!(session["id"], "S");
    assert_eq!(session["cwd"], "/codex");
    assert_eq!(session["userCount"], 1);
    assert_eq!(session["inputs"][0]["text"], "human");
    assert_eq!(session["toolCount"], 1);
    f.append(&json!({"type":"session_meta","payload":{"id":"S","source":{"subagent":"review"}}}));
    assert_eq!(f.scan(&["wrapped"], "stat")["sessions"][0]["userCount"], 0);
}

#[test]
fn reject_cache_inside_authorized_roots_before_creation() {
    let f = Fixture::new();
    let logs = f.0.join("logs");
    let check = |cache: PathBuf| {
        let err = run(json!({"v":1,"roots":[logs],"cacheDir":cache})).unwrap_err();
        assert!(err.contains("outside the selected log roots"), "{err}");
    };
    check(logs.clone());
    check(logs.join("would-create/deep"));
    assert!(!logs.join("would-create").exists());
    assert!(!logs.join(DIR).exists());
    #[cfg(unix)]
    {
        let alias = f.0.join("alias");
        std::os::unix::fs::symlink(&logs, &alias).unwrap();
        check(alias.join("via-symlink"));
        assert!(!logs.join("via-symlink").exists());
    }
}

#[test]
fn incremental_projection_applies_additions_edits_removals_and_resets() {
    let f = Fixture::new();
    let root = f.0.join("logs");
    let scan = |root: &Path, reports: &[&str], since: Option<&str>, verify: &str| {
        let delta = since.map_or(json!({}), |s| json!({"since":s}));
        run(json!({"v":1,"roots":[root],"cacheDir":f.0.join("cache"),"reports":reports,"delta":delta,"verify":verify})).unwrap()
    };
    for i in 0..10 {
        fs::write(
            root.join(format!("{i}.jsonl")),
            format!("{}\n", claude("before")),
        )
        .unwrap();
    }
    let full = scan(&root, &["wrapped"], None, "stat");
    assert_eq!(full["delta"]["mode"], "full");
    assert_eq!(full["sessions"].as_array().unwrap().len(), 10);
    let c1 = full["delta"]["cursor"].as_str().unwrap();
    let unchanged = scan(&root, &["wrapped"], Some(c1), "stat");
    assert_eq!(unchanged["delta"]["mode"], "delta");
    assert_eq!(unchanged["delta"]["cursor"], c1);
    assert!(unchanged["sessions"].as_array().unwrap().is_empty());
    assert_eq!(unchanged["stats"]["bytesRead"], 0);
    let checked = scan(&root, &["wrapped"], Some(c1), "digest");
    assert_eq!(checked["stats"]["bytesParsed"], 0);
    assert!(checked["stats"]["bytesRead"].as_u64().unwrap() > 0);
    for i in 0..5 {
        fs::write(
            root.join(format!("{i}.jsonl")),
            format!("{}\n", claude("edited")),
        )
        .unwrap();
    }
    let changed = scan(&root, &["wrapped"], Some(c1), "stat");
    assert_eq!(changed["delta"]["mode"], "delta");
    assert_eq!(changed["sessions"].as_array().unwrap().len(), 5);
    assert_eq!(changed["stats"]["filesReused"], 5);
    let c2 = changed["delta"]["cursor"].as_str().unwrap();
    assert_ne!(c2, c1);
    // A second reader holding the old snapshot must replace its complete map.
    assert_eq!(
        scan(&root, &["wrapped"], Some(c1), "stat")["delta"]["mode"],
        "full"
    );
    fs::remove_file(root.join("0.jsonl")).unwrap();
    fs::write(root.join("1.jsonl"), "{}\n").unwrap();
    fs::write(root.join("10.jsonl"), format!("{}\n", claude("new"))).unwrap();
    let patched = scan(&root, &["wrapped"], Some(c2), "stat");
    let canonical = root.canonicalize().unwrap();
    assert_eq!(
        patched["delta"]["removed"],
        json!([canonical.join("0.jsonl"), canonical.join("1.jsonl")])
    );
    assert_eq!(patched["sessions"].as_array().unwrap().len(), 1);
    assert_eq!(patched["sessions"][0]["inputs"][0]["text"], "new");
    let other = f.0.join("other");
    fs::create_dir(&other).unwrap();
    let c3 = patched["delta"]["cursor"].as_str().unwrap();
    let swapped = scan(&other, &["wrapped"], Some(c3), "stat");
    assert_eq!(swapped["delta"]["mode"], "full");
    assert!(swapped["sessions"].as_array().unwrap().is_empty());
    let meta = scan(&root, &["discovery"], Some(c3), "stat");
    assert_eq!(meta["delta"]["mode"], "full");
    assert!(meta["sessions"][0].get("inputs").is_none());
    let deep = scan(
        &root,
        &["wrapped"],
        meta["delta"]["cursor"].as_str(),
        "stat",
    );
    assert_eq!(deep["delta"]["mode"], "full");
    assert!(deep["sessions"][0]["inputs"].is_array());
    assert!(f.scan(&["wrapped"], "stat").get("delta").is_none());
}

#[test]
fn unchanged_delta_uses_manifest_without_loading_raw_payload() {
    let f = Fixture::new();
    f.append(&claude("sensitive text does not belong in the manifest"));
    let mut req = json!({"v":1,"roots":[f.0.join("logs")],"cacheDir":f.0.join("cache"),"reports":["personal"],"delta":{}});
    let first = run(req.clone()).unwrap();
    let db = Connection::open(f.0.join("cache").join(DIR).join("index.sqlite")).unwrap();
    let manifest: Vec<u8> = db
        .query_row("SELECT manifest FROM delta_scopes", [], |r| r.get(0))
        .unwrap();
    assert!(!String::from_utf8(manifest)
        .unwrap()
        .contains("sensitive text"));
    // Poison the cached event payload; unchanged patch paths must not read it.
    db.execute("UPDATE entries SET payload=x'ff'", []).unwrap();
    req["delta"] = json!({"since":first["delta"]["cursor"]});
    for verify in ["stat", "digest"] {
        req["verify"] = json!(verify);
        let result = run(req.clone()).unwrap();
        assert_eq!(result["delta"]["mode"], "delta");
        assert!(result["sessions"].as_array().unwrap().is_empty());
    }
}

fn frame(data: &[u8]) -> Vec<u8> {
    zstd::encode_all(data, 1).unwrap()
}

#[test]
fn archive_frame_boundaries_do_not_change_offsets_digest_or_delta() {
    let f = Fixture::new();
    let path = f.path().with_extension("jsonl.zst");
    let first = format!("{}\r\n", claude("继续"));
    let second = claude("再改一版").to_string();
    let input = format!("{first}{second}");
    // Split a UTF-8 code point, the CRLF pair and the final JSON object.
    let split = first.find('继').unwrap() + 1;
    let bytes = input.as_bytes();
    let parts = [0, split, first.len() - 1, first.len() + 5, bytes.len()];
    let compressed: Vec<u8> = parts
        .windows(2)
        .flat_map(|w| frame(&bytes[w[0]..w[1]]))
        .collect();
    fs::write(&path, &compressed).unwrap();

    let mut request = json!({"v":1, "roots":[f.0.join("logs")], "cacheDir":f.0.join("cache"),
        "reports":["wrapped"], "delta":{}, "verify":"digest"});
    let cold = run(request.clone()).unwrap();
    assert_eq!(cold["stats"]["archivesDecoded"], 1);
    assert_eq!(cold["stats"]["bytesRead"], compressed.len());
    assert_eq!(cold["stats"]["bytesParsed"], bytes.len());
    assert_eq!(cold["stats"]["invalidLines"], 0);
    assert_eq!(
        cold["sessions"][0]["inputs"],
        json!([
            {"offset":0,"text":"继续","timestamp":null},
            {"offset":first.len(),"text":"再改一版","timestamp":null}
        ])
    );

    // A single frame with the same logical bytes must reuse both the
    // projection and cursor, updating only the physical stamp and size.
    let repacked = frame(bytes);
    assert_ne!(compressed, repacked);
    fs::write(&path, &repacked).unwrap();
    request["delta"] = json!({"since":cold["delta"]["cursor"]});
    let checked = run(request.clone()).unwrap();
    assert_eq!(checked["snapshot"], cold["snapshot"]);
    assert_eq!(checked["delta"]["cursor"], cold["delta"]["cursor"]);
    assert_eq!(checked["delta"]["mode"], "delta");
    assert_eq!(checked["sessions"], json!([]));
    assert_eq!(checked["stats"]["archivesDecoded"], 1);
    assert_eq!(checked["stats"]["bytesRead"], repacked.len());
    assert_eq!(checked["stats"]["bytesParsed"], 0);
    assert_eq!(checked["stats"]["filesReused"], 1);
    let warm = f.scan(&["wrapped"], "stat");
    assert_eq!(warm["stats"]["bytesRead"], 0);
    assert_eq!(warm["sessions"], cold["sessions"]);

    // The previous logical record had no LF. An added frame completes it,
    // but resuming at a compressed byte position would yield a wrong offset.
    let extra = format!("\n{}\n", claude("第三条"));
    fs::OpenOptions::new()
        .append(true)
        .open(&path)
        .unwrap()
        .write_all(&frame(extra.as_bytes()))
        .unwrap();
    let changed = run(request).unwrap();
    assert_ne!(changed["snapshot"], cold["snapshot"]);
    assert_eq!(changed["stats"]["filesAppended"], 0);
    assert_eq!(changed["stats"]["bytesParsed"], bytes.len() + extra.len());
    assert_eq!(
        changed["sessions"][0]["inputs"][2]["offset"],
        bytes.len() + 1
    );
}

#[test]
fn archive_errors_roll_back_earlier_files_and_keep_the_cursor() {
    let f = Fixture::new();
    f.append(&claude("old"));
    let path = f.0.join("logs/z.jsonl.zst");
    let valid = frame(format!("{}\n", claude("good")).as_bytes());
    fs::write(&path, &valid).unwrap();
    let mut request = json!({"v":1,"roots":[f.0.join("logs")],"cacheDir":f.0.join("cache"),
        "reports":["wrapped"],"delta":{},"verify":"digest"});
    let initial = run(request.clone()).unwrap();
    request["delta"] = json!({"since":initial["delta"]["cursor"]});
    let db = Connection::open(f.0.join("cache").join(DIR).join("index.sqlite")).unwrap();
    let cached = || {
        db.query_row(
            "SELECT digest, payload, cursor, tick FROM entries CROSS JOIN delta_scopes ORDER BY path LIMIT 1",
            [],
            |r| Ok((r.get::<_,Vec<u8>>(0)?, r.get::<_,Vec<u8>>(1)?, r.get::<_,String>(2)?, r.get::<_,i64>(3)?)),
        ).unwrap()
    };
    let baseline = cached();
    f.append(&claude("pending"));
    let mut truncated = valid.clone();
    truncated.pop();
    let mut corrupt = zstd::Encoder::new(Vec::new(), 1).unwrap();
    corrupt.include_checksum(true).unwrap();
    corrupt.write_all(b"{}\n").unwrap();
    let mut corrupt = corrupt.finish().unwrap();
    *corrupt.last_mut().unwrap() ^= 1;
    for broken in [[valid.as_slice(), &truncated].concat(), corrupt, Vec::new()] {
        fs::write(&path, broken).unwrap();
        let error = run(request.clone()).unwrap_err();
        assert!(error.contains("Zstandard archive"), "{error}");
        assert_eq!(cached(), baseline);
    }
    fs::write(&path, valid).unwrap();
    let recovered = run(request).unwrap();
    assert_eq!(recovered["delta"]["mode"], "delta");
    assert_eq!(recovered["sessions"].as_array().unwrap().len(), 1);
    assert_eq!(recovered["sessions"][0]["inputs"][1]["text"], "pending");
    assert_eq!(recovered["stats"]["filesReused"], 1);
}

#[test]
fn archive_batches_are_ordered_and_only_regular_siblings_shadow_archives() {
    let f = Fixture::new();
    let root = f.0.join("logs");
    for name in ["a", "b", "c", "d", "e", "f"] {
        let suffix = if name == "f" {
            "JSONL.ZST"
        } else {
            "jsonl.zst"
        };
        let row = claude(&format!("archived {name}"));
        fs::write(
            root.join(format!("{name}.{suffix}")),
            frame(row.to_string().as_bytes()),
        )
        .unwrap();
    }
    // A valid frame with no logical records is distinct from a zero-byte file.
    fs::write(root.join("empty.jsonl.zst"), frame(&[])).unwrap();
    fs::write(root.join("unrelated.zst"), b"not a JSONL archive").unwrap();
    f.append(&claude("live"));
    #[cfg(unix)]
    {
        use std::os::unix::fs::symlink;
        let external = f.0.join("outside");
        fs::create_dir(&external).unwrap();
        let file = external.join("source.jsonl.zst");
        fs::write(&file, frame(claude("outside").to_string().as_bytes())).unwrap();
        symlink(&file, root.join("alias.jsonl.zst")).unwrap();
        symlink(&file, root.join("b.jsonl")).unwrap();
        symlink(&external, root.join("linked-directory")).unwrap();
    }

    let metadata = f.scan(&["discovery"], "stat");
    assert_eq!(metadata["stats"]["archivesSeen"], 7);
    assert_eq!(metadata["stats"]["shadowedArchives"], 1);
    assert_eq!(metadata["stats"]["filesSeen"], 7);
    assert_eq!(metadata["stats"]["archivesDecoded"], 6);
    assert!(metadata["sessions"]
        .as_array()
        .unwrap()
        .iter()
        .all(|s| s.get("inputs").is_none()));
    let full = f.scan(&["wrapped"], "stat");
    let texts: Vec<_> = full["sessions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["inputs"][0]["text"].as_str().unwrap())
        .collect();
    assert_eq!(
        texts,
        [
            "live",
            "archived b",
            "archived c",
            "archived d",
            "archived e",
            "archived f"
        ]
    );
    assert_eq!(full["snapshot"], metadata["snapshot"]);
    let checked = f.scan(&["wrapped"], "digest");
    assert_eq!(checked["sessions"], full["sessions"]);
    assert_eq!(checked["stats"]["filesReused"], 7);
    assert_eq!(checked["stats"]["archivesDecoded"], 6);
    assert_eq!(checked["stats"]["bytesParsed"], 0);
    fs::remove_file(f.path()).unwrap();
    let rotated = f.scan(&["wrapped"], "stat");
    assert_eq!(rotated["stats"]["shadowedArchives"], 0);
    assert_eq!(rotated["stats"]["archivesDecoded"], 1);
    assert_eq!(rotated["sessions"][0]["inputs"][0]["text"], "archived a");
}

#[test]
fn archive_oversized_image_preserves_the_following_text_block() {
    let f = Fixture::new();
    let before = br#"{"type":"user","sessionId":"s","message":{"role":"user","content":[{"type":"image","source":{"data":""#;
    let after = br#""}},{"type":"text","text":"keep me"}]}}"#;
    let reader = before
        .as_slice()
        .chain(std::io::repeat(b'x').take(MAX_LINE))
        .chain(after.as_slice());
    let encoded = zstd::encode_all(reader, 1).unwrap();
    fs::write(f.path().with_extension("jsonl.zst"), &encoded).unwrap();
    let result = f.scan(&["wrapped"], "stat");
    assert_eq!(result["stats"]["oversizedRecords"], 1);
    assert_eq!(result["stats"]["bytesRead"], encoded.len());
    assert_eq!(
        result["stats"]["bytesParsed"],
        MAX_LINE + (before.len() + after.len()) as u64
    );
    assert_eq!(result["sessions"][0]["inputs"][0]["text"], "keep me");
}

// Simulate a writer between reading a fixed snapshot and validating it. Keep
// the original descriptor open so replacement is distinguishable from growth.
fn verify_after_edit(edit: impl FnOnce(&Path)) -> (ResultBox<()>, u64, Stats) {
    let f = Fixture::new();
    f.append(&claude("first"));
    f.append(&claude("before"));
    let path = f.path().canonicalize().unwrap();
    let (initial, size) = checked_stamp(&path).unwrap();
    let mut file = File::open(&path).unwrap();
    let mut stats = Stats::default();
    let (digest, _) = read_records(&mut file, size, 0, [0; 32], None, false, &mut stats).unwrap();
    stats.bytes_read += size;
    edit(&path);
    let result = verify_plain_snapshot(&path, &mut file, &initial, size, digest, &mut stats);
    (result, size, stats)
}

fn append_turn(path: &Path) {
    let mut writer = fs::OpenOptions::new().append(true).open(path).unwrap();
    writeln!(writer, "{}", claude("appended")).unwrap();
}

#[test]
fn plain_snapshot_only_rereads_the_original_prefix_on_growth() {
    let (unchanged, size, stats) = verify_after_edit(|_| {});
    unchanged.unwrap();
    assert_eq!(stats.bytes_read, size);

    let (appended, size, stats) = verify_after_edit(append_turn);
    appended.unwrap();
    assert_eq!(stats.bytes_read, size * 2);
    assert_eq!(stats.bytes_parsed, 0);
}

#[test]
fn plain_snapshot_rejects_rewritten_prefix_despite_growth_and_rejects_truncation() {
    let (rewritten, _, _) = verify_after_edit(|path| {
        let original = fs::read_to_string(path).unwrap();
        let edited = original.replace("before", "edited");
        assert_ne!(edited, original);
        assert_eq!(edited.len(), original.len());
        fs::write(path, edited).unwrap();
        append_turn(path);
    });
    assert!(rewritten.is_err());

    let (shortened, _, _) = verify_after_edit(|path| {
        fs::OpenOptions::new()
            .write(true)
            .open(path)
            .unwrap()
            .set_len(1)
            .unwrap();
    });
    assert!(shortened.is_err());
}

#[cfg(unix)]
#[test]
fn plain_snapshot_rejects_replacement_and_symlink_even_with_matching_bytes() {
    for link in [false, true] {
        let (result, _, _) = verify_after_edit(|path| {
            append_turn(path);
            let moved = path.with_extension("old");
            fs::rename(path, &moved).unwrap();
            if link {
                std::os::unix::fs::symlink(&moved, path).unwrap();
            } else {
                fs::copy(moved, path).unwrap();
            }
        });
        assert!(result.is_err(), "accepted replacement (symlink={link})");
    }
}
